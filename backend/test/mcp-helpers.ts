import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect } from 'vitest';
import { app, type TestUser } from './helpers';

let server: http.Server;
export let baseUrl = '';

export async function startServer() {
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopServer() {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

const open: Client[] = [];

/** A real MCP client connected to /mcp with the user's bearer token. */
export async function connect(user: Pick<TestUser, 'token'>): Promise<Client> {
  const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${user.token}` } },
  });
  await client.connect(transport);
  open.push(client);
  return client;
}

export async function closeClients() {
  await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
}

export type ToolResult = Awaited<ReturnType<Client['callTool']>>;

export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return client.callTool({ name, arguments: args });
}

/** Result of a call that must succeed, as structured data. */
export async function ok(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await call(client, name, args);
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  expect(result.structuredContent).toBeTruthy();
  return result.structuredContent;
}

/** Result of a call that must be refused: returns the error code (or the message if it is not ours). */
export async function refused(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ code: string; message: string; details?: any }> {
  const result = await call(client, name, args);
  expect(result.isError, `${name} should have been refused but returned ${JSON.stringify(result.content)}`).toBe(true);
  const text = (result.content as Array<{ type: string; text: string }>)[0]!.text;
  try {
    return JSON.parse(text).error;
  } catch {
    return { code: 'PROTOCOL_ERROR', message: text };
  }
}

export async function rpc(token: string | null, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: JSON.stringify(body),
  });
}
