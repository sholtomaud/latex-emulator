import type { Page } from '@playwright/test';
import { openView } from './views.ts';

const MCP = 'http://127.0.0.1:23119/latex-emulator/mcp';

export interface PluginCall {
  method: string;
  params: Record<string, unknown>;
}

/**
 * The Zotero plugin, mocked: it pairs, and `answer` gives each other
 * call's structured content (or an Error, for a tool that failed).
 */
export async function fakeZotero(
  page: Page,
  answer: (call: PluginCall) => unknown
): Promise<PluginCall[]> {
  const calls: PluginCall[] = [];
  await page.route(MCP, async (route) => {
    const req = route.request();
    const { id, method, params = {} } = req.postDataJSON();
    calls.push({ method, params });
    const said = () => {
      const a = answer({ method, params });
      return a instanceof Error
        ? { isError: true, content: [{ type: 'text', text: a.message }] }
        : { content: [], structuredContent: a };
    };
    const result =
      method === 'pair/request'
        ? { token: 'T'.repeat(43), scopes: ['read', 'write-notes'] }
        : method === 'initialize'
          ? {
              serverInfo: { name: 'latex-emulator-zotero', version: '0.6.0' },
              _meta: { 'latex-emulator/zotero-version': '10.0.8' },
            }
          : said();
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': req.headers().origin ?? '*' },
      contentType: 'application/json',
      body: JSON.stringify({ jsonrpc: '2.0', id, result }),
    });
  });
  return calls;
}

export async function connectZotero(page: Page) {
  await openView(page, 'References');
  const panel = page.getByRole('region', { name: 'Zotero plugin' });
  if (!(await panel.isVisible()))
    await page.getByText('Zotero plugin', { exact: true }).click();
  await panel.getByRole('button', { name: 'Connect' }).click();
  await panel.getByText('Connected to Zotero').waitFor();
}
