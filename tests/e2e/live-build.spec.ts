import { expect, test, type Page } from '@playwright/test';

test.skip(process.env.CODEX_DESIGN_LIVE === '1', 'Live build flows use the deterministic streaming provider fixture.');

async function openFixtureProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByLabel('Create a project', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Your projects' })).toBeHidden();
  await expect(page.getByRole('region', { name: 'Design canvas' })).toContainText('Page 1');

  const providerMenu = page.locator('.provider-menu > summary');
  await providerMenu.click();
  const panel = page.getByRole('region', { name: 'AI connection' });
  await page.getByLabel('Provider connection').selectOption('codex');
  await page.getByLabel('Authentication source').selectOption('openai-api-key');
  await page.getByLabel('Connection name').fill('Live build fixture');
  await page.getByLabel('Credential').fill('live-build-e2e-credential');
  await page.getByRole('button', { name: 'Add connection' }).click();
  await expect(panel.locator('.provider-panel__message[role="status"]')).toContainText('Verify it to check current access');
  await page.getByText('Custom model ID', { exact: true }).click();
  await page.getByLabel('Model', { exact: true }).fill('gpt-6.1-sol');
  await page.getByLabel('Model effort').selectOption('low');
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(panel.locator('.provider-panel__status')).toHaveText('Verified');
  await providerMenu.click();
}

async function generate(page: Page, prompt: string) {
  await page.getByLabel('Describe a design or edit').fill(prompt);
  await page.getByRole('button', { name: 'Generate design' }).click();
}

const operationCount = async (page: Page) => {
  const label = (await page.locator('.live-build__label').first().textContent()) ?? '';
  return Number(/(\d+) operations?/.exec(label)?.[1] ?? 0);
};

test('a streaming provider shows layers appearing in the live overlay before the run commits', async ({ page }) => {
  await openFixtureProject(page, 'Live build stream');
  await generate(page, '__fixture_stream__ Build a simple puppy shop page');

  const overlay = page.getByTestId('live-overlay');
  await expect(overlay).toBeVisible({ timeout: 10_000 });
  await expect(overlay.locator('.live-build__label')).toContainText('Live draft · not validated');
  // The committed canvas is replaced, not shown beside the draft, and the run has not committed yet.
  await expect(page.locator('.page-artboard')).toHaveCount(0);
  await expect(page.getByText('Design saved at revision 1')).toHaveCount(0);

  const first = await operationCount(page);
  expect(first).toBeGreaterThan(0);
  await expect.poll(() => operationCount(page), { timeout: 8_000 }).toBeGreaterThan(first);
  await expect(page.getByTestId('live-toggle')).toHaveText('Hide live view');

  // At commit the overlay gives way to the real canvas showing the committed layers.
  await expect(overlay).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText('Design saved at revision 1')).toBeVisible({ timeout: 15_000 });
  const texts = page.locator('.canvas-node[data-node-kind="text"]');
  await expect(texts).toHaveCount(8);
  await expect(texts.filter({ hasText: 'A happier walk starts here' })).toHaveCount(1);
  await expect(page.getByTestId('live-toggle')).toHaveCount(0);
});

test('hiding the live view shows the normal canvas without affecting the run, and the choice is remembered', async ({ page }) => {
  await openFixtureProject(page, 'Live build hide');
  await generate(page, '__fixture_stream__ Build a simple puppy shop page');

  await expect(page.getByTestId('live-overlay')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('live-toggle').click();
  await expect(page.getByTestId('live-overlay')).toBeHidden();
  await expect(page.getByTestId('live-toggle')).toHaveText('Show live view');
  await expect(page.locator('.page-artboard')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pudly.liveView.hidden'))).toBe('1');

  await expect(page.getByText('Design saved at revision 1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.canvas-node[data-node-kind="text"]')).toHaveCount(8);
  await expect(page.getByTestId('live-overlay')).toHaveCount(0);

  // Restore the preference so other specs in this browser profile are unaffected.
  await page.evaluate(() => localStorage.removeItem('pudly.liveView.hidden'));
});

test('a provider without streaming states that live view is unavailable', async ({ page }) => {
  await openFixtureProject(page, 'Live build unavailable');
  await generate(page, '__fixture_slow__ Create a small fixture label');

  await expect(page.getByTestId('live-unavailable')).toHaveText('Live view is unavailable for this provider.', { timeout: 10_000 });
  await expect(page.getByTestId('live-overlay')).toHaveCount(0);
  await expect(page.getByTestId('live-toggle')).toHaveCount(0);
  await expect(page.locator('.page-artboard')).toBeVisible();
  await expect(page.getByText('Design saved at revision 1')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('live-unavailable')).toHaveCount(0);
});
