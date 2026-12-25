import { CheckCircle2, ChevronDown, Loader2, XCircle } from 'lucide-react';

export interface TraceStep {
  id: string;
  name: string;
  description: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  summary?: string;
  data?: unknown;
}

const argText = (args: Record<string, unknown>) =>
  Object.entries(args)
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(' · ');

/** A readable record of every tool Genie used for one reply. Arguments and results only, never credentials. */
export function ToolTrace({ steps }: { steps: TraceStep[] }) {
  if (steps.length === 0) return null;
  const running = steps.some((s) => s.status === 'running');
  return (
    <details className="group rounded-lg border border-line bg-stone-50 text-xs" open={running}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-stone-600">
        <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
        {running ? 'Working…' : `Used ${steps.length} tool${steps.length === 1 ? '' : 's'}`}
      </summary>
      <ol className="space-y-2 border-t border-line px-2.5 py-2">
        {steps.map((step) => (
          <li key={step.id} className="flex gap-2">
            <span className="mt-0.5">
              {step.status === 'running' && <Loader2 className="h-3.5 w-3.5 animate-spin text-stone-500" aria-label="Running" />}
              {step.status === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 text-green-600" aria-label="Succeeded" />}
              {step.status === 'error' && <XCircle className="h-3.5 w-3.5 text-red-600" aria-label="Refused or failed" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">
                <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">{step.name}</code> {step.description}
              </p>
              {Object.keys(step.args).length > 0 && <p className="truncate text-muted">{argText(step.args)}</p>}
              {step.summary && <p className={step.status === 'error' ? 'text-red-700' : 'text-stone-700'}>{step.summary}</p>}
              {step.data !== undefined && (
                <details className="mt-0.5">
                  <summary className="cursor-pointer text-muted">Raw result</summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-white p-2 text-[11px]">{JSON.stringify(step.data, null, 2)}</pre>
                </details>
              )}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}
