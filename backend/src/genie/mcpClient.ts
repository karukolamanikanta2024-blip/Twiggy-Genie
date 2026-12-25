import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ToolDeclaration } from './types';

export interface ToolOutcome {
  ok: boolean;
  content: unknown;
}

/** What the agent needs from an MCP connection. */
export interface ToolSource {
  tools(): Promise<ToolDeclaration[]>;
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
  close(): Promise<void>;
}

/**
 * Genie talks to the Twiggy MCP server over HTTP with the user's own bearer token, exactly like
 * an external assistant would. There is no other path from the agent to the order system.
 */
export class McpToolSource implements ToolSource {
  private constructor(private readonly client: Client) {}

  static async connect(url: string, token: string): Promise<McpToolSource> {
    const client = new Client({ name: 'twiggy-genie', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
    );
    return new McpToolSource(client);
  }

  async tools(): Promise<ToolDeclaration[]> {
    const { tools } = await this.client.listTools();
    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description ?? '',
      parameters: tool.inputSchema as Record<string, unknown>,
    }));
  }

  async call(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
    const result = await this.client.callTool({ name, arguments: args });
    const text = (result.content as Array<{ type: string; text?: string }> | undefined)?.find((c) => c.type === 'text')?.text ?? '';
    if (result.isError) {
      try {
        return { ok: false, content: JSON.parse(text) };
      } catch {
        return { ok: false, content: { error: { code: 'TOOL_ERROR', message: text || 'Tool failed' } } };
      }
    }
    if (result.structuredContent) return { ok: true, content: result.structuredContent };
    try {
      return { ok: true, content: JSON.parse(text) };
    } catch {
      return { ok: true, content: { text } };
    }
  }

  async close(): Promise<void> {
    await this.client.close().catch(() => undefined);
  }
}
