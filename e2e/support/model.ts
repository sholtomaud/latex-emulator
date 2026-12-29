import type { Page } from '@playwright/test';
import { openView } from './views.ts';

/** A request to the model, as the local server gets it. */
export interface Asked {
  /** The system prompt first. */
  messages: { role: string; content: string }[];
}

/**
 * A mocked local model (llama.cpp) that answers with what `reply` returns,
 * as JSON. Gives the list of what it is asked, filled as the test runs.
 */
export async function mockModel(
  page: Page,
  reply: (asked: Asked) => unknown
): Promise<Asked[]> {
  const asked: Asked[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON() as Asked;
    asked.push(body);
    const content = JSON.stringify(reply(body));
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  return asked;
}

/** Choose the local model, and let it read the open document. */
export async function letModelRead(page: Page) {
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  const assistant = page.getByRole('complementary', { name: 'Assistant' });
  if (!(await assistant.isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  await assistant
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
}

/** Switch every model check off but this one, in the Comments view. */
export async function checkOnly(page: Page, name: string) {
  const list = page.locator('quality-panel .check-choice');
  await list.locator('summary').click();
  for (const box of await list.getByRole('checkbox').all()) await box.uncheck();
  await list.getByRole('checkbox', { name }).check();
}
