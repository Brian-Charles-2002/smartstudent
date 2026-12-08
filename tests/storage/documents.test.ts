import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DomainError } from '@/lib/auth/guards';
import {
  deletePrivateDocument,
  MAX_DOCUMENT_BYTES,
  readPrivateDocument,
  resolveSafeStoragePath,
  sanitizeFilename,
  savePrivateDocument,
} from '@/lib/storage/documents';

describe('Private VPS Document Storage', () => {
  let tempRoot: string;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'edupulse-docs-test-'));
  });

  afterAll(async () => {
    if (tempRoot) {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('saves, reads, and deletes an allowed PDF document outside webroot', async () => {
    const content = Buffer.from('%PDF-1.4\n%EduPulse ZIMSEC Syllabus Note\n');
    const saved = await savePrivateDocument({
      buffer: content,
      originalFilename: 'C:\\fakepath\\Form 4 Maths Term 3.pdf',
      mimeType: 'application/pdf',
      rootDir: tempRoot,
    });

    expect(saved.sanitizedFilename).toBe('Form 4 Maths Term 3.pdf');
    expect(saved.storageKey).toMatch(/^[a-f0-9-]+\.pdf$/);
    expect(saved.mimeType).toBe('application/pdf');
    expect(saved.sizeBytes).toBe(content.byteLength);

    const readBack = await readPrivateDocument(saved.storageKey, tempRoot);
    expect(readBack.equals(content)).toBe(true);

    await deletePrivateDocument(saved.storageKey, tempRoot);
    await expect(readPrivateDocument(saved.storageKey, tempRoot)).rejects.toMatchObject({
      status: 404,
      code: 'FILE_NOT_FOUND',
    });

    // Deleting an already-absent file should succeed idempotently
    await expect(deletePrivateDocument(saved.storageKey, tempRoot)).resolves.toBeUndefined();
  });

  it('rejects path traversal and directory separators in storage keys', () => {
    const badKeys = ['', '../etc/passwd', '..\\secret.pdf', 'nested/file.pdf', 'a/b/c.txt', '..'];
    for (const key of badKeys) {
      expect(() => resolveSafeStoragePath(key, tempRoot)).toThrowError(DomainError);
    }

    const safe = resolveSafeStoragePath('doc-123.pdf', tempRoot);
    expect(path.dirname(safe)).toBe(path.resolve(tempRoot));
  });

  it('rejects disallowed MIME types, empty files, and oversized payloads', async () => {
    await expect(
      savePrivateDocument({
        buffer: Buffer.from('<script>alert(1)</script>'),
        originalFilename: 'xss.html',
        mimeType: 'text/html',
        rootDir: tempRoot,
      })
    ).rejects.toMatchObject({ status: 400, code: 'UNSUPPORTED_FILE_TYPE' });

    await expect(
      savePrivateDocument({
        buffer: Buffer.alloc(0),
        originalFilename: 'empty.pdf',
        mimeType: 'application/pdf',
        rootDir: tempRoot,
      })
    ).rejects.toMatchObject({ status: 400, code: 'EMPTY_FILE' });

    await expect(
      savePrivateDocument({
        buffer: Buffer.alloc(MAX_DOCUMENT_BYTES + 1),
        originalFilename: 'huge.pdf',
        mimeType: 'application/pdf',
        rootDir: tempRoot,
      })
    ).rejects.toMatchObject({ status: 400, code: 'FILE_TOO_LARGE' });
  });

  it('sanitizes dangerous characters and directory segments in original filenames', () => {
    expect(sanitizeFilename('../../secret/Birth:Cert*.pdf\0')).toBe('BirthCert.pdf');
    expect(sanitizeFilename('...')).toBe('...');
    expect(sanitizeFilename('..')).toBe('document');
    expect(sanitizeFilename('')).toBe('document');
  });
});
