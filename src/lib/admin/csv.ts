import { z } from 'zod';
import { GRADE_LEVELS, type GradeLevel, type ScholarType } from '@/lib/analytics/zimsecGrading';

export const STUDENT_IMPORT_REQUIRED_HEADERS = [
  'name',
  'email',
  'studentNumber',
  'gradeLevel',
  'scholarType',
  'boardingHouse',
  'guardianName',
  'guardianEmail',
  'guardianPhone',
  'emergencyContact',
] as const;

export const STUDENT_IMPORT_OPTIONAL_HEADERS = ['password'] as const;
export const MAX_STUDENT_IMPORT_ROWS = 500;

const FORMULA_INJECTION_RE = /^[ \f\v\n\u00A0]*[=+\-@\t\r]/;
const EMAIL_SCHEMA = z.string().email();
const GRADE_LEVEL_SET = new Set<string>(GRADE_LEVELS);

export interface CsvValidationError {
  row: number;
  field?: string;
  message: string;
}

export interface ValidatedStudentImportRow {
  rowNumber: number;
  name: string;
  email: string;
  studentNumber: string;
  gradeLevel: GradeLevel;
  scholarType: ScholarType;
  boardingHouse: string | null;
  guardianName: string | null;
  guardianEmail: string | null;
  guardianPhone: string | null;
  emergencyContact: string | null;
  password: string | null;
}

export interface StudentImportPreviewRow {
  rowNumber: number;
  name: string;
  email: string;
  studentNumber: string;
  gradeLevel: GradeLevel;
  scholarType: ScholarType;
  boardingHouse: string | null;
  guardianName: string | null;
  guardianEmail: string | null;
  guardianPhone: string | null;
  emergencyContact: string | null;
  hasCustomPassword: boolean;
}

export interface StudentImportValidationResult {
  validCount: number;
  errors: CsvValidationError[];
  previewRows: StudentImportPreviewRow[];
  validRows: ValidatedStudentImportRow[];
}

/**
 * Parses RFC-4180 CSV text into a 2D array of string cells.
 * Supports UTF-8 BOM stripping, CRLF/LF line endings, quoted commas/newlines, and escaped `""` quotes.
 */
export function parseCsvText(raw: string): string[][] {
  const input = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  if (input.length === 0) {
    return [];
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"' && currentCell.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` at index 0
 * or after leading whitespace) with a leading single quote before applying RFC-4180 quoting.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let text = String(value);
  if (FORMULA_INJECTION_RE.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

/**
 * Serializes headers and data rows into an RFC-4180 CSV string with formula-injection neutralization.
 */
export function serializeCsvRows(headers: string[], rows: unknown[][]): string {
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return lines.join('\r\n');
}

function emptyToNull(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Validates a student bulk-import CSV string against schema rules, duplicate sets, and the 500-row cap.
 */
export function validateStudentImportCsv(
  csvText: string,
  existingEmails: Set<string>,
  existingNumbers: Set<string>
): StudentImportValidationResult {
  const parsedRows = parseCsvText(csvText);
  if (parsedRows.length === 0) {
    return {
      validCount: 0,
      errors: [{ row: 1, message: 'CSV is empty; header row and at least one student row are required' }],
      previewRows: [],
      validRows: [],
    };
  }

  const rawHeaders = parsedRows[0].map((h) => h.trim());
  const headerIndex = new Map<string, number>();
  const errors: CsvValidationError[] = [];
  const allowedHeaders = new Set<string>([
    ...STUDENT_IMPORT_REQUIRED_HEADERS,
    ...STUDENT_IMPORT_OPTIONAL_HEADERS,
  ]);

  rawHeaders.forEach((header, idx) => {
    if (!header) {
      errors.push({ row: 1, message: `Column ${idx + 1} has an empty header name` });
      return;
    }
    if (headerIndex.has(header)) {
      errors.push({ row: 1, field: header, message: `Duplicate header column "${header}"` });
      return;
    }
    if (!allowedHeaders.has(header)) {
      errors.push({ row: 1, field: header, message: `Unsupported header column "${header}"` });
      return;
    }
    headerIndex.set(header, idx);
  });

  for (const requiredHeader of STUDENT_IMPORT_REQUIRED_HEADERS) {
    if (!headerIndex.has(requiredHeader)) {
      errors.push({
        row: 1,
        field: requiredHeader,
        message: `Missing required header column "${requiredHeader}"`,
      });
    }
  }

  if (errors.length > 0) {
    return { validCount: 0, errors, previewRows: [], validRows: [] };
  }

  const nonEmptyDataRows: Array<{ rowNumber: number; cells: string[] }> = [];
  for (let i = 1; i < parsedRows.length; i += 1) {
    const cells = parsedRows[i];
    if (cells.every((cell) => cell.trim() === '')) {
      continue;
    }
    nonEmptyDataRows.push({ rowNumber: i + 1, cells });
  }

  if (nonEmptyDataRows.length === 0) {
    return {
      validCount: 0,
      errors: [{ row: 1, message: 'CSV contains no student data rows' }],
      previewRows: [],
      validRows: [],
    };
  }

  if (nonEmptyDataRows.length > MAX_STUDENT_IMPORT_ROWS) {
    return {
      validCount: 0,
      errors: [
        {
          row: 1,
          message: `CSV has ${nonEmptyDataRows.length} data rows, which exceeds the maximum of ${MAX_STUDENT_IMPORT_ROWS} rows per import`,
        },
      ],
      previewRows: [],
      validRows: [],
    };
  }

  const normalizedExistingEmails = new Set(
    Array.from(existingEmails, (email) => email.trim().toLowerCase())
  );
  const normalizedExistingNumbers = new Set(
    Array.from(existingNumbers, (num) => num.trim())
  );
  const seenEmails = new Set<string>();
  const seenNumbers = new Set<string>();

  const validRows: ValidatedStudentImportRow[] = [];
  const previewRows: StudentImportPreviewRow[] = [];

  const getCell = (cells: string[], field: string): string => {
    const idx = headerIndex.get(field);
    return idx === undefined ? '' : (cells[idx] ?? '').trim();
  };

  for (const { rowNumber, cells } of nonEmptyDataRows) {
    const rowErrors: CsvValidationError[] = [];

    if (cells.length > rawHeaders.length) {
      rowErrors.push({
        row: rowNumber,
        message: `Row has ${cells.length} columns, expected at most ${rawHeaders.length}`,
      });
    }

    const name = getCell(cells, 'name');
    if (!name) {
      rowErrors.push({ row: rowNumber, field: 'name', message: 'Name is required' });
    } else if (name.length > 120) {
      rowErrors.push({ row: rowNumber, field: 'name', message: 'Name must be 120 characters or fewer' });
    }

    const emailRaw = getCell(cells, 'email');
    const email = emailRaw.toLowerCase();
    if (!email) {
      rowErrors.push({ row: rowNumber, field: 'email', message: 'Email is required' });
    } else if (!EMAIL_SCHEMA.safeParse(email).success) {
      rowErrors.push({ row: rowNumber, field: 'email', message: `Invalid email "${emailRaw}"` });
    } else if (normalizedExistingEmails.has(email)) {
      rowErrors.push({
        row: rowNumber,
        field: 'email',
        message: `Email "${email}" already exists in the system`,
      });
    } else if (seenEmails.has(email)) {
      rowErrors.push({
        row: rowNumber,
        field: 'email',
        message: `Duplicate email "${email}" in CSV`,
      });
    }

    const studentNumber = getCell(cells, 'studentNumber');
    if (!studentNumber) {
      rowErrors.push({
        row: rowNumber,
        field: 'studentNumber',
        message: 'studentNumber is required',
      });
    } else if (studentNumber.length > 64) {
      rowErrors.push({
        row: rowNumber,
        field: 'studentNumber',
        message: 'studentNumber must be 64 characters or fewer',
      });
    } else if (normalizedExistingNumbers.has(studentNumber)) {
      rowErrors.push({
        row: rowNumber,
        field: 'studentNumber',
        message: `studentNumber "${studentNumber}" already exists in the system`,
      });
    } else if (seenNumbers.has(studentNumber)) {
      rowErrors.push({
        row: rowNumber,
        field: 'studentNumber',
        message: `Duplicate studentNumber "${studentNumber}" in CSV`,
      });
    }

    const gradeLevelRaw = getCell(cells, 'gradeLevel');
    if (!GRADE_LEVEL_SET.has(gradeLevelRaw)) {
      rowErrors.push({
        row: rowNumber,
        field: 'gradeLevel',
        message: `Invalid gradeLevel "${gradeLevelRaw}"; expected GRADE_1..GRADE_7 or FORM_1..FORM_6`,
      });
    }

    const scholarTypeRaw = getCell(cells, 'scholarType') || 'DAY';
    if (scholarTypeRaw !== 'DAY' && scholarTypeRaw !== 'BOARDING') {
      rowErrors.push({
        row: rowNumber,
        field: 'scholarType',
        message: `Invalid scholarType "${scholarTypeRaw}"; expected DAY or BOARDING`,
      });
    }

    const guardianEmail = emptyToNull(getCell(cells, 'guardianEmail'))?.toLowerCase() ?? null;
    if (guardianEmail && !EMAIL_SCHEMA.safeParse(guardianEmail).success) {
      rowErrors.push({
        row: rowNumber,
        field: 'guardianEmail',
        message: `Invalid guardianEmail "${guardianEmail}"`,
      });
    }

    const passwordRaw = headerIndex.has('password') ? getCell(cells, 'password') : '';
    if (passwordRaw && (passwordRaw.length < 6 || passwordRaw.length > 128)) {
      rowErrors.push({
        row: rowNumber,
        field: 'password',
        message: 'Optional password must be between 6 and 128 characters when provided',
      });
    }

    if (email) seenEmails.add(email);
    if (studentNumber) seenNumbers.add(studentNumber);

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    const validRow: ValidatedStudentImportRow = {
      rowNumber,
      name,
      email,
      studentNumber,
      gradeLevel: gradeLevelRaw as GradeLevel,
      scholarType: scholarTypeRaw as ScholarType,
      boardingHouse: emptyToNull(getCell(cells, 'boardingHouse')),
      guardianName: emptyToNull(getCell(cells, 'guardianName')),
      guardianEmail,
      guardianPhone: emptyToNull(getCell(cells, 'guardianPhone')),
      emergencyContact: emptyToNull(getCell(cells, 'emergencyContact')),
      password: passwordRaw || null,
    };

    validRows.push(validRow);
    previewRows.push({
      rowNumber: validRow.rowNumber,
      name: validRow.name,
      email: validRow.email,
      studentNumber: validRow.studentNumber,
      gradeLevel: validRow.gradeLevel,
      scholarType: validRow.scholarType,
      boardingHouse: validRow.boardingHouse,
      guardianName: validRow.guardianName,
      guardianEmail: validRow.guardianEmail,
      guardianPhone: validRow.guardianPhone,
      emergencyContact: validRow.emergencyContact,
      hasCustomPassword: validRow.password !== null,
    });
  }

  return {
    validCount: validRows.length,
    errors,
    previewRows,
    validRows,
  };
}
