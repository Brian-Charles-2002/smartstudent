import { NextResponse } from 'next/server';
import { handleApiError, requireSession } from '@/lib/auth/guards';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const user = await requireSession(req);
    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
