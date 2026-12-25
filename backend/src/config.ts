import 'dotenv/config';

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://twiggy:twiggy@127.0.0.1:5432/twiggy',
  port: intFromEnv('PORT', 4000),
  bcryptCost: intFromEnv('BCRYPT_COST', 10),
  tokenTtlHours: intFromEnv('TOKEN_TTL_HOURS', 168),
  /** Restaurants farther than this from the delivery point cannot be ordered from. */
  maxDeliveryKm: intFromEnv('MAX_DELIVERY_KM', 50),
  /** Order simulator speed: real seconds that pass per simulated minute. */
  simSecondsPerMinute: intFromEnv('SIM_SECONDS_PER_MINUTE', 3),
  confirmationTtlSeconds: intFromEnv('CONFIRMATION_TTL_SECONDS', 300),
  /** Secret. Only ever read on the server; never sent to the browser. */
  geminiApiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-flash-latest',
  /** Where Genie reaches the MCP server. Defaults to this same process. */
  mcpUrl: process.env.MCP_URL || '',
  /** Comma-separated browser origins allowed to call the API directly (CORS). */
  webOrigins: (process.env.WEB_ORIGIN ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  /** How often an open order-status stream checks for a new status. */
  orderStreamIntervalMs: intFromEnv('ORDER_STREAM_INTERVAL_MS', 2000),
  genieMaxSteps: intFromEnv('GENIE_MAX_STEPS', 8),
  genieMessagesPerMinute: intFromEnv('GENIE_MESSAGES_PER_MINUTE', 20),
};

/** The six cities in the Twiggy dataset. */
export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export type City = (typeof CITIES)[number];
