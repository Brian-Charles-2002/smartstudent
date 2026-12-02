import { NextResponse } from 'next/server';
import {
  buildOperationalCsvExport,
  type CsvExportType,
} from '@/lib/admin/transcripts';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const url = new URL(req.url);
    const type = (url.searchParams.get('type') ?? '').trim() as CsvExportType;
    const termId = url.searchParams.get('termId') ?? undefined;

    const result = await buildOperationalCsvExport(type, termId);

    await writeAuditLog({
      actorId: admin.id,
      action: 'DATA_EXPORTED',
      entityType: 'Term',
      entityId: result.termId,
      metadata: {
        exportType: type,
        filename: result.filename,
        rowCount: result.rowCount,
      },
    });

    return new NextResponse(result.csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${result.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
