import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const panel = (page: Page) =>
  page.getByRole('complementary', { name: 'Assistant' });

/** The assistant's settings, which open over its chat (#220). */
export async function assistantSettings(page: Page) {
  const settings = panel(page).getByRole('dialog', {
    name: 'Assistant settings',
  });
  if (!(await settings.isVisible()))
    await panel(page)
      .getByRole('button', { name: /^Assistant settings/ })
      .click();
  await expect(settings).toBeVisible();
  return settings;
}

/** Let the assistant, whose pane is open, read the open document. */
export async function letAssistantRead(page: Page) {
  const settings = await assistantSettings(page);
  await settings
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
}
