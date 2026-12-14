import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import { GET as overviewGET } from '@/app/api/admin/overview/route';
import { GET as templatesGET, POST as templatesPOST } from '@/app/api/admin/fees/templates/route';
import { GET as invoicesGET, POST as invoicesPOST } from '@/app/api/admin/fees/invoices/route';
import { POST as paymentPOST } from '@/app/api/admin/fees/invoices/[invoiceId]/payments/route';
import { GET as studentFeesGET } from '@/app/api/student/fees/route';
import {
  computeInvoiceStatus,
  computeTermFeeSummary,
  generateUniqueInvoiceNumber,
} from '@/lib/admin/fees';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Dual-Currency Fees & Levies API + Overview Financial KPIs', () => {
  let testStartTime: Date;
  const createdTemplateIds: string[] = [];
  const createdInvoiceIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdTermIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    if (createdPaymentIds.length > 0) {
      await prisma.invoicePayment.deleteMany({
        where: { id: { in: createdPaymentIds } },
      });
    }
    if (createdInvoiceIds.length > 0) {
      await prisma.invoicePayment.deleteMany({
        where: { invoiceId: { in: createdInvoiceIds } },
      });
      await prisma.studentInvoice.deleteMany({
        where: { id: { in: createdInvoiceIds } },
      });
    }
    if (createdTemplateIds.length > 0) {
      await prisma.invoicePayment.deleteMany({
        where: { invoice: { feeTemplateId: { in: createdTemplateIds } } },
      });
      await prisma.studentInvoice.deleteMany({
        where: { feeTemplateId: { in: createdTemplateIds } },
      });
      await prisma.feeTemplate.deleteMany({
        where: { id: { in: createdTemplateIds } },
      });
    }
    if (createdTermIds.length > 0) {
      await prisma.term.deleteMany({
        where: { id: { in: createdTermIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
    if (createdUserIds.length > 0) {
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  it('enforces strict RBAC (401/403) across admin fee endpoints and student fees endpoint', async () => {
    const teacherCookie = await authCookie('mr.moyo@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');
    const adminCookie = await authCookie('admin@edupulse.local');

    expect((await templatesGET(new Request('http://localhost/api/admin/fees/templates'))).status).toBe(401);
    expect(
      (
        await templatesGET(
          new Request('http://localhost/api/admin/fees/templates', {
            headers: { cookie: teacherCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await templatesPOST(
          new Request('http://localhost/api/admin/fees/templates', {
            method: 'POST',
            headers: { cookie: studentCookie, 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
        )
      ).status
    ).toBe(403);

    expect((await invoicesGET(new Request('http://localhost/api/admin/fees/invoices'))).status).toBe(401);
    expect(
      (
        await invoicesGET(
          new Request('http://localhost/api/admin/fees/invoices', {
            headers: { cookie: studentCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await invoicesPOST(
          new Request('http://localhost/api/admin/fees/invoices', {
            method: 'POST',
            headers: { cookie: teacherCookie, 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await paymentPOST(
          new Request('http://localhost/api/admin/fees/invoices/nonexistent/payments', {
            method: 'POST',
            headers: { cookie: studentCookie, 'content-type': 'application/json' },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ invoiceId: 'nonexistent' }) }
        )
      ).status
    ).toBe(403);

    expect((await studentFeesGET(new Request('http://localhost/api/student/fees'))).status).toBe(401);
    expect(
      (
        await studentFeesGET(
          new Request('http://localhost/api/student/fees', {
            headers: { cookie: teacherCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await studentFeesGET(
          new Request('http://localhost/api/student/fees', {
            headers: { cookie: adminCookie },
          })
        )
      ).status
    ).toBe(403);
  });

  it('computes invoice status dynamically and generates non-colliding invoice numbers', async () => {
    const now = new Date('2026-10-15T12:00:00.000Z');
    const pastDue = new Date('2026-10-01T00:00:00.000Z');
    const futureDue = new Date('2026-11-01T00:00:00.000Z');

    expect(computeInvoiceStatus(10000, 10000, pastDue, now)).toBe('PAID');
    expect(computeInvoiceStatus(10000, 0, pastDue, now)).toBe('OVERDUE');
    expect(computeInvoiceStatus(10000, 4000, pastDue, now)).toBe('OVERDUE');
    expect(computeInvoiceStatus(10000, 4000, futureDue, now)).toBe('PARTIAL');
    expect(computeInvoiceStatus(10000, 0, futureDue, now)).toBe('UNPAID');

    const nextInv = await generateUniqueInvoiceNumber(prisma, 2026);
    expect(nextInv).toMatch(/^INV-2026-\d{4,}$/);
    const existing = await prisma.studentInvoice.findUnique({
      where: { invoiceNumber: nextInv },
    });
    expect(existing).toBeNull();
  });

  it('lists and creates FeeTemplates with validation and audit logging', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });

    const listRes = await templatesGET(
      new Request('http://localhost/api/admin/fees/templates', {
        headers: { cookie: adminCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.templates.length).toBeGreaterThanOrEqual(4);

    // Reject amountCents <= 0
    const badAmountRes = await templatesPOST(
      new Request('http://localhost/api/admin/fees/templates', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          termId: activeTerm.id,
          title: 'Invalid Zero Levy',
          feeCategory: 'SPORTS',
          currency: 'USD',
          amountCents: 0,
          dueDate: new Date(Date.now() + 7 * 86400_000).toISOString(),
        }),
      })
    );
    expect(badAmountRes.status).toBe(400);

    // Reject division / gradeLevel mismatch (PRIMARY + FORM_2)
    const mismatchRes = await templatesPOST(
      new Request('http://localhost/api/admin/fees/templates', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          termId: activeTerm.id,
          title: 'Mismatched Division Grade',
          feeCategory: 'EXAM',
          currency: 'ZWG',
          amountCents: 45000,
          dueDate: new Date(Date.now() + 7 * 86400_000).toISOString(),
          division: 'PRIMARY',
          gradeLevel: 'FORM_2',
          scholarType: 'ALL',
        }),
      })
    );
    expect(mismatchRes.status).toBe(400);

    const uniqueTitle = `Term 3 ZIMSEC Practical Levy ${Date.now()}`;
    const createRes = await templatesPOST(
      new Request('http://localhost/api/admin/fees/templates', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          termId: activeTerm.id,
          title: uniqueTitle,
          feeCategory: 'EXAM',
          currency: 'ZWG',
          amountCents: 65000,
          dueDate: new Date(Date.now() + 14 * 86400_000).toISOString(),
          division: 'SECONDARY',
          gradeLevel: 'FORM_4',
          scholarType: 'DAY',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    createdTemplateIds.push(created.template.id);
    expect(created.template.currency).toBe('ZWG');
    expect(created.template.amountCents).toBe(65000);
    expect(created.template.scholarType).toBe('DAY');

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'FEE_TEMPLATE_CREATED', entityId: created.template.id },
    });
    expect(audit).not.toBeNull();
  });

  it('bulk-generates invoices from a FeeTemplate respecting division, gradeLevel, scholarType, profile-less rules, and idempotency', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const pwHash = await bcrypt.hash('TempPass123!', 10);
    const suffix = Date.now();

    // Create 1 profile-less active student, 1 graduated student, 1 active FORM_4 BOARDING student, 1 active FORM_4 DAY student
    const profileLessStudent = await prisma.user.create({
      data: {
        email: `profileless.${suffix}@edupulse.local`,
        name: 'Profileless Student',
        passwordHash: pwHash,
        role: 'STUDENT',
        isActive: true,
      },
    });
    createdUserIds.push(profileLessStudent.id);

    const graduatedStudent = await prisma.user.create({
      data: {
        email: `graduated.${suffix}@edupulse.local`,
        name: 'Graduated Student',
        passwordHash: pwHash,
        role: 'STUDENT',
        isActive: true,
        studentProfile: {
          create: {
            studentNumber: `ZIM-GRAD-${suffix}`,
            gradeLevel: 'FORM_4',
            scholarType: 'DAY',
            academicStatus: 'GRADUATED',
          },
        },
      },
    });
    createdUserIds.push(graduatedStudent.id);

    const activeForm4Boarding = await prisma.user.create({
      data: {
        email: `f4board.${suffix}@edupulse.local`,
        name: 'Form 4 Boarder',
        passwordHash: pwHash,
        role: 'STUDENT',
        isActive: true,
        studentProfile: {
          create: {
            studentNumber: `ZIM-F4B-${suffix}`,
            gradeLevel: 'FORM_4',
            scholarType: 'BOARDING',
            boardingHouse: 'Nyanga House',
            academicStatus: 'ACTIVE',
          },
        },
      },
    });
    createdUserIds.push(activeForm4Boarding.id);

    const activeForm4Day = await prisma.user.create({
      data: {
        email: `f4day.${suffix}@edupulse.local`,
        name: 'Form 4 Day Scholar',
        passwordHash: pwHash,
        role: 'STUDENT',
        isActive: true,
        studentProfile: {
          create: {
            studentNumber: `ZIM-F4D-${suffix}`,
            gradeLevel: 'FORM_4',
            scholarType: 'DAY',
            academicStatus: 'ACTIVE',
          },
        },
      },
    });
    createdUserIds.push(activeForm4Day.id);

    // 1. Targeted template: FORM_4 + DAY -> should include activeForm4Day (and seeded active FORM_4 DAY students),
    //    exclude profileLessStudent, graduatedStudent, and activeForm4Boarding
    const targetedTplRes = await templatesPOST(
      new Request('http://localhost/api/admin/fees/templates', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          termId: activeTerm.id,
          title: `Form 4 Day Science Lab ${suffix}`,
          feeCategory: 'EXAM',
          currency: 'USD',
          amountCents: 4500,
          dueDate: new Date(Date.now() + 10 * 86400_000).toISOString(),
          division: 'SECONDARY',
          gradeLevel: 'FORM_4',
          scholarType: 'DAY',
        }),
      })
    );
    expect(targetedTplRes.status).toBe(201);
    const { template: targetedTpl } = await targetedTplRes.json();
    createdTemplateIds.push(targetedTpl.id);

    const bulkRes1 = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ feeTemplateId: targetedTpl.id }),
      })
    );
    expect(bulkRes1.status).toBe(201);
    const bulkBody1 = await bulkRes1.json();
    for (const inv of bulkBody1.invoices) {
      createdInvoiceIds.push(inv.id);
    }

    const invoicedStudentIds1 = new Set(bulkBody1.invoices.map((i: { studentId: string }) => i.studentId));
    expect(invoicedStudentIds1.has(activeForm4Day.id)).toBe(true);
    expect(invoicedStudentIds1.has(activeForm4Boarding.id)).toBe(false);
    expect(invoicedStudentIds1.has(graduatedStudent.id)).toBe(false);
    expect(invoicedStudentIds1.has(profileLessStudent.id)).toBe(false);
    expect(bulkBody1.createdCount).toBe(bulkBody1.invoices.length);
    expect(bulkBody1.skippedCount).toBe(0);

    // Re-run bulk generation -> skips already-invoiced (studentId, feeTemplateId) pairs cleanly
    const bulkRes2 = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ feeTemplateId: targetedTpl.id }),
      })
    );
    expect(bulkRes2.status).toBe(201);
    const bulkBody2 = await bulkRes2.json();
    expect(bulkBody2.createdCount).toBe(0);
    expect(bulkBody2.skippedCount).toBe(bulkBody1.createdCount);

    // 2. School-wide template (division=null, gradeLevel=null, scholarType='ALL') -> DOES include profileLessStudent, still excludes graduatedStudent
    const schoolWideTplRes = await templatesPOST(
      new Request('http://localhost/api/admin/fees/templates', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          termId: activeTerm.id,
          title: `School Sports Gala ${suffix}`,
          feeCategory: 'SPORTS',
          currency: 'ZWG',
          amountCents: 25000,
          dueDate: new Date(Date.now() + 10 * 86400_000).toISOString(),
          division: null,
          gradeLevel: null,
          scholarType: 'ALL',
        }),
      })
    );
    expect(schoolWideTplRes.status).toBe(201);
    const { template: schoolWideTpl } = await schoolWideTplRes.json();
    createdTemplateIds.push(schoolWideTpl.id);

    const bulkRes3 = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ feeTemplateId: schoolWideTpl.id }),
      })
    );
    expect(bulkRes3.status).toBe(201);
    const bulkBody3 = await bulkRes3.json();
    for (const inv of bulkBody3.invoices) {
      createdInvoiceIds.push(inv.id);
    }
    const invoicedStudentIds3 = new Set(bulkBody3.invoices.map((i: { studentId: string }) => i.studentId));
    expect(invoicedStudentIds3.has(profileLessStudent.id)).toBe(true);
    expect(invoicedStudentIds3.has(graduatedStudent.id)).toBe(false);

    const genAudit = await prisma.auditLog.findFirst({
      where: { action: 'INVOICES_GENERATED', entityId: schoolWideTpl.id },
    });
    expect(genAudit).not.toBeNull();
  });

  it('supports ad-hoc single invoice creation, rejects non-active students (409), lists across all terms, and computes dynamic OVERDUE', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const student1 = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });
    const pwHash = await bcrypt.hash('TempPass123!', 10);
    const suffix = Date.now();

    const withdrawnStudent = await prisma.user.create({
      data: {
        email: `withdrawn.${suffix}@edupulse.local`,
        name: 'Withdrawn Student',
        passwordHash: pwHash,
        role: 'STUDENT',
        isActive: true,
        studentProfile: {
          create: {
            studentNumber: `ZIM-WD-${suffix}`,
            gradeLevel: 'GRADE_5',
            scholarType: 'DAY',
            academicStatus: 'WITHDRAWN',
          },
        },
      },
    });
    createdUserIds.push(withdrawnStudent.id);

    // 409 STUDENT_NOT_ACTIVE for WITHDRAWN student
    const withdrawnRes = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          studentId: withdrawnStudent.id,
          termId: activeTerm.id,
          title: 'Uniform Replacement',
          feeCategory: 'UNIFORM',
          currency: 'USD',
          amountCents: 3500,
          dueDate: new Date(Date.now() + 7 * 86400_000).toISOString(),
        }),
      })
    );
    expect(withdrawnRes.status).toBe(409);
    expect((await withdrawnRes.json()).code).toBe('STUDENT_NOT_ACTIVE');

    // Create a non-active past/future term + past-due invoice to verify cross-term GET + dynamic OVERDUE
    const otherTerm = await prisma.term.create({
      data: {
        name: `Term 1 ${2030 + (suffix % 100)}`,
        academicYear: 2030 + (suffix % 100),
        termNumber: 1,
        startDate: new Date('2030-01-10T00:00:00.000Z'),
        endDate: new Date('2030-04-10T00:00:00.000Z'),
        isActive: false,
      },
    });
    createdTermIds.push(otherTerm.id);

    const pastDueDate = new Date(Date.now() - 3 * 86400_000);
    const adhocRes = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          studentId: student1.id,
          termId: otherTerm.id,
          title: `Other Term Bus Levy ${suffix}`,
          feeCategory: 'TRANSPORT',
          currency: 'USD',
          amountCents: 8000,
          dueDate: pastDueDate.toISOString(),
        }),
      })
    );
    expect(adhocRes.status).toBe(201);
    const { invoice: adhocInv } = await adhocRes.json();
    createdInvoiceIds.push(adhocInv.id);
    expect(adhocInv.status).toBe('OVERDUE');
    expect(adhocInv.remainingCents).toBe(8000);

    // Force DB persisted status to UNPAID to prove GET dynamically recomputes OVERDUE
    await prisma.studentInvoice.update({
      where: { id: adhocInv.id },
      data: { status: 'UNPAID' },
    });

    const allInvoicesRes = await invoicesGET(
      new Request(`http://localhost/api/admin/fees/invoices?studentId=${student1.id}&status=OVERDUE`, {
        headers: { cookie: adminCookie },
      })
    );
    expect(allInvoicesRes.status).toBe(200);
    const allInvoicesBody = await allInvoicesRes.json();
    const found = allInvoicesBody.invoices.find((i: { id: string }) => i.id === adhocInv.id);
    expect(found).toBeDefined();
    expect(found.status).toBe('OVERDUE');
    expect(found.paidCents).toBe(0);
    expect(found.remainingCents).toBe(8000);

    // Filtering by status=OVERDUE must not zero out summary.usd.collectedCents for the student's/term's paid USD invoices
    const overdueOnlyTermRes = await invoicesGET(
      new Request(
        `http://localhost/api/admin/fees/invoices?termId=${activeTerm.id}&status=OVERDUE`,
        { headers: { cookie: adminCookie } }
      )
    );
    expect(overdueOnlyTermRes.status).toBe(200);
    const overdueOnlyTermBody = await overdueOnlyTermRes.json();
    expect(overdueOnlyTermBody.invoices.every((i: { status: string }) => i.status === 'OVERDUE')).toBe(
      true
    );
    expect(overdueOnlyTermBody.summary.usd.collectedCents).toBeGreaterThan(0);

    const createdAudit = await prisma.auditLog.findFirst({
      where: { action: 'INVOICE_CREATED', entityId: adhocInv.id },
    });
    expect(createdAudit).not.toBeNull();
  });

  it('records transactional payments with currency mismatch (400), overpayment (409), and status progression', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const student3 = await prisma.user.findUniqueOrThrow({ where: { email: 'student3@edupulse.local' } });
    const suffix = Date.now();

    const invRes = await invoicesPOST(
      new Request('http://localhost/api/admin/fees/invoices', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          studentId: student3.id,
          termId: activeTerm.id,
          title: `Adhoc Exam Fee ${suffix}`,
          feeCategory: 'EXAM',
          currency: 'USD',
          amountCents: 10000,
          dueDate: new Date(Date.now() + 14 * 86400_000).toISOString(),
        }),
      })
    );
    expect(invRes.status).toBe(201);
    const { invoice } = await invRes.json();
    createdInvoiceIds.push(invoice.id);

    // 400 CURRENCY_MISMATCH
    const mismatchPay = await paymentPOST(
      new Request(`http://localhost/api/admin/fees/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          currency: 'ZWG',
          amountCents: 5000,
          method: 'ZIPIT',
        }),
      }),
      { params: Promise.resolve({ invoiceId: invoice.id }) }
    );
    expect(mismatchPay.status).toBe(400);
    expect((await mismatchPay.json()).code).toBe('CURRENCY_MISMATCH');

    // 400 amountCents <= 0
    const zeroPay = await paymentPOST(
      new Request(`http://localhost/api/admin/fees/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          amountCents: 0,
          method: 'CASH',
        }),
      }),
      { params: Promise.resolve({ invoiceId: invoice.id }) }
    );
    expect(zeroPay.status).toBe(400);

    // Partial payment (4000 cents) -> PARTIAL
    const partialPay = await paymentPOST(
      new Request(`http://localhost/api/admin/fees/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          amountCents: 4000,
          method: 'ECOCASH',
          reference: `ECO-${suffix}-1`,
          note: 'First installment',
        }),
      }),
      { params: Promise.resolve({ invoiceId: invoice.id }) }
    );
    expect(partialPay.status).toBe(201);
    const partialBody = await partialPay.json();
    createdPaymentIds.push(partialBody.payment.id);
    expect(partialBody.invoice.status).toBe('PARTIAL');
    expect(partialBody.invoice.paidCents).toBe(4000);
    expect(partialBody.invoice.remainingCents).toBe(6000);

    // 409 PAYMENT_EXCEEDS_BALANCE (7000 > 6000 remaining)
    const exceedPay = await paymentPOST(
      new Request(`http://localhost/api/admin/fees/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          amountCents: 7000,
          method: 'BANK_TRANSFER',
        }),
      }),
      { params: Promise.resolve({ invoiceId: invoice.id }) }
    );
    expect(exceedPay.status).toBe(409);
    expect((await exceedPay.json()).code).toBe('PAYMENT_EXCEEDS_BALANCE');

    // Final payment (6000 cents) -> PAID
    const finalPay = await paymentPOST(
      new Request(`http://localhost/api/admin/fees/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          amountCents: 6000,
          method: 'BURSARY',
          reference: `BUR-${suffix}-2`,
        }),
      }),
      { params: Promise.resolve({ invoiceId: invoice.id }) }
    );
    expect(finalPay.status).toBe(201);
    const finalBody = await finalPay.json();
    createdPaymentIds.push(finalBody.payment.id);
    expect(finalBody.invoice.status).toBe('PAID');
    expect(finalBody.invoice.paidCents).toBe(10000);
    expect(finalBody.invoice.remainingCents).toBe(0);

    const persisted = await prisma.studentInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(persisted.status).toBe('PAID');

    const payAudit = await prisma.auditLog.findFirst({
      where: { action: 'INVOICE_PAYMENT_RECORDED', entityId: finalBody.payment.id },
    });
    expect(payAudit).not.toBeNull();
  });

  it('returns only logged-in student invoices with separate USD & ZWG totals on GET /api/student/fees', async () => {
    const student1 = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });
    const student1Cookie = await authCookie('student1@edupulse.local');

    const res = await studentFeesGET(
      new Request('http://localhost/api/student/fees', {
        headers: { cookie: student1Cookie },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoices.length).toBeGreaterThanOrEqual(2);
    expect(body.invoices.every((inv: { studentId: string }) => inv.studentId === student1.id)).toBe(true);
    expect(body.summary.usd.currency).toBe('USD');
    expect(body.summary.zwg.currency).toBe('ZWG');
    expect(body.summary.usd.billedCents).toBeGreaterThan(0);
    expect(body.summary.zwg.billedCents).toBeGreaterThan(0);
  });

  it('adds pendingApprovalsCount, usdCollection, and zwgCollection scoped strictly to the active term on GET /api/admin/overview', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });

    const expectedSummary = await computeTermFeeSummary(prisma, activeTerm.id);
    const expectedPendingApprovals = await prisma.approvalRequest.count({
      where: { status: 'PENDING' },
    });

    const res = await overviewGET(
      new Request('http://localhost/api/admin/overview', {
        headers: { cookie: adminCookie },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    // Existing fields preserved
    expect(data.kpis.activeCourseCount).toBe(12);
    expect(data.activeTerm).toMatchObject({ name: 'Term 3 2026', isActive: true });
    expect(data.userCounts.byRole.STUDENT).toBeGreaterThanOrEqual(16);

    // New financial + approvals KPIs
    expect(data.pendingApprovalsCount).toBe(expectedPendingApprovals);
    expect(data.usdCollection).toEqual(expectedSummary.usd);
    expect(data.zwgCollection).toEqual(expectedSummary.zwg);
    expect(data.usdCollection.currency).toBe('USD');
    expect(data.zwgCollection.currency).toBe('ZWG');
    expect(data.usdCollection.billedCents).toBeGreaterThan(0);
    expect(data.zwgCollection.billedCents).toBeGreaterThan(0);
  });
});
