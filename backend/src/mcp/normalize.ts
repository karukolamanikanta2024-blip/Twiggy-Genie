/**
 * AI clients are inconsistent about argument names: some send `dishId`, some
 * `dish_id`, some call the price ceiling `budget`. This makes the common
 * variants work without loosening any validation behind it.
 */
const camelToSnake = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const SEARCH_KEY_ALIASES: Record<string, string> = {
  budget: 'max_price',
  max_budget: 'max_price',
  price_limit: 'max_price',
  max_eta: 'max_eta_minutes',
  eta: 'max_eta_minutes',
  max_delivery_time: 'max_eta_minutes',
  max_delivery_minutes: 'max_eta_minutes',
  rating: 'min_rating',
};

export function normalizeArguments(tool: string, args: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(args)) {
    if (value === null || value === undefined) continue;
    let key = camelToSnake(rawKey);
    if (tool === 'search_restaurants') key = SEARCH_KEY_ALIASES[key] ?? key;
    if (!(key in result) || key === rawKey) result[key] = value;
  }
  return result;
}

/** Rewrites the arguments of every tools/call message in a JSON-RPC body (single or batch). */
export function normalizeRpcBody(body: unknown): unknown {
  const fix = (message: unknown): unknown => {
    if (typeof message !== 'object' || message === null) return message;
    const m = message as { method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    if (m.method !== 'tools/call' || !m.params || typeof m.params.name !== 'string') return message;
    const args = m.params.arguments;
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return message;
    return {
      ...m,
      params: { ...m.params, arguments: normalizeArguments(m.params.name, args as Record<string, unknown>) },
    };
  };
  return Array.isArray(body) ? body.map(fix) : fix(body);
}
