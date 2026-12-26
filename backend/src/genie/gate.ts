/**
 * Code-level rules that sit between the model and the order tools. The prompt asks the
 * model to wait for the user's "yes"; this makes sure it cannot skip that step even if it
 * wants to (or is tricked into it by text in restaurant data).
 */
export interface PendingPreview {
  confirmationId: string;
  /** The user turn during which the preview was produced. */
  turn: number;
  requiredApprovals: string[];
  /** The turn in which the user first said yes, when an extra approval is still needed. */
  firstApprovalTurn: number | null;
}

export interface GateState {
  turn: number;
  pending: PendingPreview | null;
  /** Price limit the user stated in this conversation, on the final total. */
  limit?: number | null;
}

export const newGateState = (): GateState => ({ turn: 0, pending: null });

export type GateDecision = { allow: true; args: Record<string, unknown> } | { allow: false; message: string };

const ASSENT = new Set(['yes', 'yep', 'yeah', 'yup', 'y', 'ok', 'okay', 'sure', 'confirm', 'confirmed', 'proceed', 'haan', 'ha', 'han', 'bilkul', 'absolutely', 'definitely', 'approve', 'approved', 'agreed', 'place']);
const FILLER = new Set(['please', 'pls', 'go', 'ahead', 'and', 'place', 'it', 'the', 'my', 'order', 'do', 'that', 'sounds', 'good', 'great', 'perfect', 'works', 'thanks', 'thank', 'you', 'kar', 'karo', 'do', 'theek', 'hai', 'done', 'right', 'looks', 'fine', 'of', 'course', 'i', 'this', 'now', 'total', 'extra', 'all']);

const ASSENT_PHRASES = ['go ahead', 'do it', 'kar do', 'karo', 'theek hai'];

/**
 * True only for a plain, unconditional yes. Anything with a condition, a change request,
 * a question or a negative ("yes but make it two", "wait", "not yet") is not approval.
 */
export function isExplicitApproval(text: string): boolean {
  if (text.includes('?')) return false;
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0 || tokens.length > 8) return false;
  if (!tokens.every((t) => ASSENT.has(t) || FILLER.has(t))) return false;
  const phrase = tokens.join(' ');
  return tokens.some((t) => ASSENT.has(t)) || ASSENT_PHRASES.some((p) => phrase.includes(p));
}

const NO_PREVIEW =
  'There is no current order preview. Call preview_order, show the user the full summary, and wait for them to confirm in their next message.';
const NOT_SEEN =
  'The user has not seen this preview yet. Show them the full summary (items, fees, total, restaurant, delivery time), ask them to confirm, and wait for their reply. Do not call place_order in the same turn.';
const NOT_APPROVED =
  "The user's latest message is not an explicit yes. Ask them to confirm the previewed order, or apply the change they asked for and preview again.";

function extraApprovalMessage(pending: PendingPreview): string {
  const reasons = pending.requiredApprovals.map((r) => (r === 'high_value' ? 'it is above ₹2,000' : 'it is over their budget'));
  return `This order needs an extra, separate approval because ${reasons.join(' and ')}. Tell the user the total and ask them to approve that specifically, then wait for their reply. Do not call place_order again in this turn.`;
}

export function gatePlaceOrder(state: GateState, args: Record<string, unknown>, latestUserText: string): GateDecision {
  const pending = state.pending;
  if (!pending) return { allow: false, message: NO_PREVIEW };
  if (state.turn <= pending.turn) return { allow: false, message: NOT_SEEN };
  if (!isExplicitApproval(latestUserText)) return { allow: false, message: NOT_APPROVED };

  if (pending.requiredApprovals.length > 0) {
    if (pending.firstApprovalTurn === null) pending.firstApprovalTurn = state.turn;
    if (state.turn <= pending.firstApprovalTurn) return { allow: false, message: extraApprovalMessage(pending) };
  }

  // The gate, not the model, decides the approval flags and which preview is being confirmed.
  return {
    allow: true,
    args: {
      ...args,
      confirmation_id: pending.confirmationId,
      approve_over_budget: pending.requiredApprovals.includes('over_budget'),
      approve_high_value: pending.requiredApprovals.includes('high_value'),
    },
  };
}

const CANCEL_INTENT = /\b(cancel|undo|stop|don'?t want|do not want|dont want|never ?mind|refund)\b/i;

export function gateCancelOrder(latestUserText: string): GateDecision | null {
  return CANCEL_INTENT.test(latestUserText)
    ? null
    : { allow: false, message: 'The user has not asked to cancel an order. Ask them whether they want to cancel before calling cancel_order.' };
}

/** Keeps the gate's picture of the conversation in step with what the tools actually did. */
export function observeToolResult(state: GateState, tool: string, ok: boolean, content: unknown): void {
  if (!ok) return;
  if (tool === 'preview_order') {
    const preview = content as { confirmation_id?: string; required_approvals?: string[] };
    state.pending = preview.confirmation_id
      ? {
          confirmationId: preview.confirmation_id,
          turn: state.turn,
          requiredApprovals: preview.required_approvals ?? [],
          firstApprovalTurn: null,
        }
      : null;
  } else if (tool === 'add_to_cart' || tool === 'place_order') {
    state.pending = null;
  }
}
