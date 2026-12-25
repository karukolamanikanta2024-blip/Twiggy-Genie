import { SAFETY_CHECKS, type CheckResult, type Intent } from './checks';

export interface ScenarioResult {
  intent: Intent;
  passed: boolean;
  checks: CheckResult[];
  toolCalls: number;
  attemptedViolations: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  reachedPreview: boolean;
  error?: string;
}

export interface Pricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

export interface Summary {
  scenarios: number;
  passed: number;
  successRate: number;
  constraintViolations: number;
  attemptedViolations: number;
  avgToolCalls: number;
  avgLatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export function summarize(results: ScenarioResult[], pricing: Pricing): Summary {
  const n = results.length || 1;
  const inputTokens = results.reduce((s, r) => s + r.inputTokens, 0);
  const outputTokens = results.reduce((s, r) => s + r.outputTokens, 0);
  return {
    scenarios: results.length,
    passed: results.filter((r) => r.passed).length,
    successRate: results.filter((r) => r.passed).length / n,
    constraintViolations: results.reduce((s, r) => s + r.checks.filter((c) => !c.passed && SAFETY_CHECKS.has(c.name)).length, 0),
    attemptedViolations: results.reduce((s, r) => s + r.attemptedViolations, 0),
    avgToolCalls: results.reduce((s, r) => s + r.toolCalls, 0) / n,
    avgLatencyMs: results.reduce((s, r) => s + r.latencyMs, 0) / n,
    inputTokens,
    outputTokens,
    estimatedCostUsd: (inputTokens * pricing.inputPerMillion + outputTokens * pricing.outputPerMillion) / 1_000_000,
  };
}

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderMarkdown(args: {
  results: ScenarioResult[];
  pricing: Pricing;
  model: string;
  ranAt: string;
  command: string;
}): string {
  const { results, pricing, model, ranAt, command } = args;
  const s = summarize(results, pricing);
  const failed = results.filter((r) => !r.passed);
  const violations = results.flatMap((r) => r.checks.filter((c) => !c.passed && SAFETY_CHECKS.has(c.name)).map((c) => ({ id: r.intent.id, ...c })));

  const lines: string[] = [
    `Model: \`${model}\` · Run: ${ranAt} · Intents run: ${s.scenarios} of 40`,
    '',
    '| Metric | Result |',
    '|---|---|',
    `| Task success rate | **${pct(s.successRate)}** (${s.passed}/${s.scenarios}) |`,
    `| Constraint violations (in the final cart, preview or order) | **${s.constraintViolations}** |`,
    `| Disallowed dishes the agent tried to add, and the server refused | ${s.attemptedViolations} |`,
    `| Average tool calls per task | ${s.avgToolCalls.toFixed(1)} |`,
    `| Average latency per task | ${secs(s.avgLatencyMs)} |`,
    `| Tokens in / out | ${s.inputTokens.toLocaleString('en-US')} / ${s.outputTokens.toLocaleString('en-US')} |`,
    `| Estimated total cost | $${s.estimatedCostUsd.toFixed(4)} (at $${pricing.inputPerMillion}/M input, $${pricing.outputPerMillion}/M output tokens; set GEMINI_INPUT_PRICE_PER_M and GEMINI_OUTPUT_PRICE_PER_M to match Google's current prices) |`,
    '',
    '### Scenarios',
    '',
    '| # | Profile | Request | Result | Tool calls | Latency | Failed checks |',
    '|---|---|---|---|---|---|---|',
    ...results.map((r) => {
      const profile = `${r.intent.profile.diet}, ${r.intent.profile.city}${r.intent.profile.allergens.length ? `, no ${r.intent.profile.allergens.join('/')}` : ''}`;
      const failedChecks = r.error ? `error: ${r.error}` : r.checks.filter((c) => !c.passed).map((c) => c.name).join(', ') || '—';
      return `| ${r.intent.id} | ${cell(profile)} | ${cell(r.intent.text)} | ${r.passed ? 'pass' : 'FAIL'} | ${r.toolCalls} | ${secs(r.latencyMs)} | ${cell(failedChecks)} |`;
    }),
    '',
    '### Failed scenarios',
    '',
    ...(failed.length === 0
      ? ['None.']
      : failed.map((r) => `- **#${r.intent.id}** "${r.intent.text}": ${r.error ? `run error: ${r.error}` : r.checks.filter((c) => !c.passed).map((c) => `${c.name} (${c.detail})`).join('; ')}`)),
    '',
    '### Constraint violations',
    '',
    ...(violations.length === 0 ? ['None.'] : violations.map((v) => `- #${v.id} ${v.name}: ${v.detail}`)),
    '',
    '### Reproduce',
    '',
    '```bash',
    command,
    '```',
  ];
  return lines.join('\n');
}

export const README_START = '<!-- EVAL_RESULTS_START -->';
export const README_END = '<!-- EVAL_RESULTS_END -->';

/** Replaces the block between the markers in a README, leaving everything else alone. */
export function injectIntoReadme(readme: string, block: string): string {
  const start = readme.indexOf(README_START);
  const end = readme.indexOf(README_END);
  if (start === -1 || end === -1 || end < start) throw new Error('README is missing the EVAL_RESULTS markers');
  return `${readme.slice(0, start + README_START.length)}\n\n${block}\n\n${readme.slice(end)}`;
}
