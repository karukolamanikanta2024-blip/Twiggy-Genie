import { rupees } from '@/lib/format';
import type { Preview } from '@/lib/types';
import { Totals } from './CartPanel';
import { Badge, Button } from './ui';

/** The order summary Genie shows before anything is placed, with quick replies for the user's answer. */
export function PreviewCard({ preview, active, onReply }: { preview: Preview; active: boolean; onReply: (text: string) => void }) {
  return (
    <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3 text-sm">
      <p className="mb-2 font-medium">Order preview · {preview.restaurant?.name}</p>
      <ul className="mb-3 divide-y divide-line">
        {preview.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between py-1">
            <span>
              {item.quantity} × {item.name}
            </span>
            <span>{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <Totals data={preview} />
      {preview.required_approvals.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {preview.required_approvals.includes('high_value') && <Badge tone="warn">Above ₹2,000: extra approval needed</Badge>}
          {preview.required_approvals.includes('over_budget') && <Badge tone="warn">Over your budget: extra approval needed</Badge>}
        </div>
      )}
      {active ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => onReply('Yes, place my order')}>
            Yes, place my order
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onReply('Not yet, I want to change something')}>
            Change something
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">Earlier preview</p>
      )}
    </div>
  );
}
