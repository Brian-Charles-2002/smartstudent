import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DomainError } from '@/lib/auth/guards';

export const DOCUMENT_CATEGORIES = [
  'STUDENT_RECORD',
  'LESSON_NOTE',
  'ASSIGNMENT_FILE',
  'FEE_RECEIPT',
  'POLICY',
  'OTHER',
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_VISIBILITIES = [
  'ADMIN_ONLY',
  'TEACHERS',
  'CLASS',
  'STUDENT_PRIVATE',
] as const;

export type DocumentVisibility = (typeof DOCUMENT_VISIBILITIES)[number];

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set<string>([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const MIME_TO_DEFAULT_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/csv': '.csv',
  'text/plain': '.txt',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const SAFE_STORAGE_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/;

/**
 * Resolves the root folder on disk used for private uploaded school documents.
 */
export function getStorageRootDir(overrideRoot?: string): string {
  const configured = overrideRoot?.trim() || process.env.STORAGE_ROOT?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'storage', 'uploads');
}

/**
 * Strips path segments, control characters, and unsafe symbols from an uploaded filename.
 */
export function sanitizeFilename(raw: string): string {
  const withoutNulls = raw.replace(/\0/g, '');
  const baseName = withoutNulls.split(/[\\/]/).pop() ?? '';
  const cleaned = baseName
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }
  return cleaned.slice(0, 160);
}

/**
 * Validates a flat storage key and resolves an absolute path strictly inside `rootDir`.
 */
export function resolveSafeStoragePath(storageKey: string, rootDir?: string): string {
  const trimmed = storageKey.trim();
  if (
    !trimmed ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    !SAFE_STORAGE_KEY_RE.test(trimmed)
  ) {
    throw new DomainError(400, 'INVALID_STORAGE_KEY', 'Invalid document storage key');
  }

  const resolvedRoot = getStorageRootDir(rootDir);
  const candidate = path.resolve(resolvedRoot, trimmed);
  const relative = path.relative(resolvedRoot, candidate);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new DomainError(400, 'INVALID_STORAGE_KEY', 'Invalid document storage path');
  }

  return candidate;
}

export interface SavePrivateDocumentInput {
  buffer: Buffer;
  originalFilename: string;
  mimeType: string;
  rootDir?: string;
}

export interface SavedPrivateDocumentResult {
  storageKey: string;
  sanitizedFilename: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Validates size & MIME type, generates a collision-free UUID storage key, and stores bytes outside webroot.
 */
export async function savePrivateDocument(
  input: SavePrivateDocumentInput
): Promise<SavedPrivateDocumentResult> {
  const normalizedMime = input.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(normalizedMime)) {
    throw new DomainError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      `File type "${normalizedMime || 'unknown'}" is not allowed for school document uploads`
    );
  }

  if (!Buffer.isBuffer(input.buffer) || input.buffer.byteLength === 0) {
    throw new DomainError(400, 'EMPTY_FILE', 'Uploaded file cannot be empty');
  }

  if (input.buffer.byteLength > MAX_DOCUMENT_BYTES) {
    throw new DomainError(
      400,
      'FILE_TOO_LARGE',
      `Uploaded file exceeds the ${Math.floor(MAX_DOCUMENT_BYTES / (1024 * 1024))} MB maximum size`
    );
  }

  const sanitizedFilename = sanitizeFilename(input.originalFilename);
  const rawExt = path.extname(sanitizedFilename).toLowerCase();
  const safeExt = /^[a-z0-9.]{2,10}$/.test(rawExt)
    ? rawExt
    : (MIME_TO_DEFAULT_EXT[normalizedMime] ?? '.bin');

  const storageKey = `${randomUUID()}${safeExt}`;
  const resolvedRoot = getStorageRootDir(input.rootDir);
  await fs.mkdir(resolvedRoot, { recursive: true });

  const destPath = resolveSafeStoragePath(storageKey, resolvedRoot);
  await fs.writeFile(destPath, input.buffer, { flag: 'wx' });

  return {
    storageKey,
    sanitizedFilename,
    mimeType: normalizedMime,
    sizeBytes: input.buffer.byteLength,
  };
}

/**
 * Reads a stored private document Buffer safely from disk.
 */
export async function readPrivateDocument(
  storageKey: string,
  rootDir?: string
): Promise<Buffer> {
  const targetPath = resolveSafeStoragePath(storageKey, rootDir);
  try {
    return await fs.readFile(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      throw new DomainError(404, 'FILE_NOT_FOUND', 'Stored document file was not found on disk');
    }
    throw err;
  }
}

/**
 * Deletes a stored private document file if it exists (ignores missing files cleanly).
 */
export async function deletePrivateDocument(
  storageKey: string,
  rootDir?: string
): Promise<void> {
  const targetPath = resolveSafeStoragePath(storageKey, rootDir);
  try {
    await fs.unlink(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }
}
