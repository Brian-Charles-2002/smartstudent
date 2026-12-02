import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/admin/helpers';
import { getAIProvider } from '@/lib/ai/provider';
import { AnnouncementDraftSchema } from '@/lib/ai/schemas';
import { draftAnnouncementSchema } from '@/lib/announcements';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';

const ANNOUNCEMENT_DRAFT_SYSTEM_PROMPT = [
  'You are a Zimbabwean primary and secondary school communications coordinator drafting clear, authentic school announcements for an administrator to review.',
  'Use natural Zimbabwean school terminology (Grade 1-7, Form 1-6, ZIMSEC, Term 1/2/3, scholars, parents/guardians, USD/ZWG levies) where relevant without inventing unverified dates, venues, or amounts.',
  'Return valid JSON matching this exact structure: {"title": string, "body": string, "suggestedPriority": "NORMAL" | "IMPORTANT" | "URGENT"}.',
].join(' ');

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = draftAnnouncementSchema.parse(rawBody);

    const provider = getAIProvider();

    const promptContext = {
      topic: parsed.topic,
      audience: parsed.audience,
      requestedPriority: parsed.priority ?? null,
      tone: parsed.tone ?? 'clear, respectful, and authoritative',
    };

    const userPrompt = `Draft a concise school announcement notice for the following request:\n${JSON.stringify(
      promptContext,
      null,
      2
    )}`;

    const draft = await provider.generateStructuredJSON({
      systemPrompt: ANNOUNCEMENT_DRAFT_SYSTEM_PROMPT,
      userPrompt,
      schema: AnnouncementDraftSchema,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'AI_ANNOUNCEMENT_DRAFTED',
      entityType: 'Announcement',
      entityId: admin.id,
      metadata: {
        topic: parsed.topic,
        audience: parsed.audience,
        requestedPriority: parsed.priority ?? null,
        tone: parsed.tone ?? null,
        suggestedPriority: draft.suggestedPriority,
        provider: provider.providerName,
        model: provider.modelName,
      },
    });

    return NextResponse.json({
      draft,
      provider: provider.providerName,
      model: provider.modelName,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
