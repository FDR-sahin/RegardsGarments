import { NextRequest, NextResponse } from 'next/server';
import { answerFromErpDatabase } from '@/lib/erp-assistant';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const message = typeof body?.message === 'string' ? body.message : '';
    const lastContext = body?.context && typeof body.context === 'object' ? body.context : null;
    const history = Array.isArray(body?.history) ? body.history : undefined;

    if (!message.trim()) {
      return NextResponse.json(
        { error: 'Message is required.' },
        { status: 400 }
      );
    }

    const result = await answerFromErpDatabase(message, lastContext, history);
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('ERP Chat API Error:', error);
    return NextResponse.json(
      { error: (error as Error).message || 'Failed to query ERP database.' },
      { status: 500 }
    );
  }
}
