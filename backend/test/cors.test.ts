import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { genieUrl, startGenieServer, stopGenieServer } from './genie-helpers';

const ORIGIN = 'https://twiggy-web.example.com';
const original = [...config.webOrigins];

beforeAll(async () => {
  config.webOrigins.splice(0, config.webOrigins.length, ORIGIN);
  await startGenieServer();
});
afterAll(async () => {
  config.webOrigins.splice(0, config.webOrigins.length, ...original);
  await stopGenieServer();
});

describe('CORS for a separately hosted website', () => {
  it('answers the browser preflight for an allowed origin', async () => {
    const res = await fetch(`${genieUrl}/api/genie/chat`, {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(res.headers.get('vary')).toContain('Origin');
  });

  it('adds the header to normal responses for an allowed origin', async () => {
    const res = await fetch(`${genieUrl}/health`, { headers: { Origin: ORIGIN } });
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('gives no access to any other origin', async () => {
    const res = await fetch(`${genieUrl}/health`, { headers: { Origin: 'https://evil.example.com' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${genieUrl}/api/me`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example.com' } });
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('sends no CORS headers when no origin is configured', async () => {
    config.webOrigins.splice(0, config.webOrigins.length);
    const res = await fetch(`${genieUrl}/health`, { headers: { Origin: ORIGIN } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    config.webOrigins.push(ORIGIN);
  });
});
