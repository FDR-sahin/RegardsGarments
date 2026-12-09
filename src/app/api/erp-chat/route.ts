import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth';
import { answerFromErpDatabase } from '@/lib/erp-assistant';
import {
  buildProactiveGreeting,
  executeAgentAction,
  planAgentAction,
  type PendingAgentAction,
} from '@/lib/erp-agent-actions';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    if (!session) {
      return NextResponse.json({ error: 'Authentication required. Please sign in.' }, { status: 401 });
    }

    const body = await req.json();
    const mode = typeof body?.mode === 'string' ? body.mode : 'query';
    const message = typeof body?.message === 'string' ? body.message : '';
    const lastContext = body?.context && typeof body.context === 'object' ? body.context : null;
    const history = Array.isArray(body?.history) ? body.history : undefined;
    const role = session.role;
    const username = session.username;
    const currentPath = typeof body?.currentPath === 'string' ? body.currentPath : undefined;

    if (mode === 'greeting') {
      const greeting = await buildProactiveGreeting(session.name || username, role);
      return NextResponse.json({ data: greeting });
    }

    if (mode === 'confirm_action') {
      const action = body?.action as PendingAgentAction | undefined;
      if (!action || !action.actionType) {
        return NextResponse.json({ error: 'Invalid pending action.' }, { status: 400 });
      }
      const result = await executeAgentAction(action, username, role);
      return NextResponse.json({ data: result });
    }

    if (!message.trim()) {
      return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
    }

    // Check if user issued an actionable command or is replying to an awaiting slot
    const planned = await planAgentAction(message, username, role, lastContext, currentPath);
    if (planned.handled && planned.response) {
      return NextResponse.json({
        data: {
          ...planned.response,
          pendingAction: planned.pendingAction,
        },
      });
    }

    const result = await answerFromErpDatabase(message, lastContext, history, currentPath);
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('ERP Chat API Error:', error);
    return NextResponse.json(
      { error: (error as Error).message || 'Failed to query ERP database.' },
      { status: 500 }
    );
  }
}
