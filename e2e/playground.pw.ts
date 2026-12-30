import pkg from '@playwright/test';
const { test, expect } = pkg;

test.beforeEach(async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'http://127.0.0.1:4173',
  });
  await page.goto('/');
  await expect(page.locator('#supported')).toContainText('clipboard supported');
});

test('playground loads the ferry global', async ({ page }) => {
  await expect(page.locator('h1')).toContainText('ferry');
  await expect(page.locator('#supported')).toContainText('supported');
});

test('copyToClipboard plain text round-trips through the real clipboard', async ({ page }) => {
  await page.locator('button[data-act="copyPlain"]').click();
  await expect(page.locator('#outPlain')).toContainText('copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe('hello from ferry! 🚢');
  await expect(page.locator('#outPlain')).toContainText('copied');
});

test('rich copy writes both text/html and text/plain slots', async ({ page }) => {
  await page.locator('button[data-act="copyRich"]').click();
  await expect(page.locator('#outRich')).toContainText('copied');
  const result = await page.evaluate(async () => {
    const item = (await navigator.clipboard.read())[0];
    return {
      html: await item.getType('text/html').then((b) => b.text()),
      text: await item.getType('text/plain').then((b) => b.text()),
    };
  });
  expect(result.html).toContain('<b>bold!</b>');
  expect(result.text).toContain('bold!');
  await expect(page.locator('#outRich')).toContainText('copied');
});

test('distinct-slot copy puts clean text in the plain slot', async ({ page }) => {
  await page.locator('button[data-act="copySlots"]').click();
  await expect(page.locator('#outRich')).toContainText('distinct slots');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).not.toContain('<b>');
  expect(text).toContain('bold!');
});

test('copyJson copies pretty JSON', async ({ page }) => {
  await page.locator('button[data-act="copyJson"]').click();
  await expect(page.locator('#outJson')).toContainText('copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('"library"');
  expect(text).toContain('"deps"');
  await expect(page.locator('#outJson')).toContainText('copied');
});

test('isSupported reports true in a real browser', async ({ page }) => {
  await page.locator('button[data-act="supported"]').click();
  await expect(page.locator('#outJson')).toContainText('Ferry.isSupported() → true');
});

test('clear() wipes the clipboard', async ({ page }) => {
  await page.evaluate(() => navigator.clipboard.writeText('temporary'));
  await page.locator('button[data-act="clear"]').click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe('');
  await expect(page.locator('#outJson')).toContainText('cleared');
});

test.describe('capabilities panel', () => {
  test.beforeEach(async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4173',
    });
    await page.goto('/');
  });

  test('lists concrete capability flags', async ({ page }) => {
    const out = page.locator('#caps-out');
    await expect(out).toContainText('asyncWrite');
    await expect(out).toContainText('asyncItems');
    await expect(out).toContainText('permissionsApi');
  });

  test('shows a live clipboard permission state', async ({ page }) => {
    await expect(page.locator('#caps-out')).toContainText('clipboard-write');
  });
});

test('readHtml surfaces the rich slot copied earlier', async ({ page }) => {
  // seed the clipboard through the rich copy button, then read it back
  await page.locator('button[data-act="copyRich"]').click();
  await expect(page.locator('#outRich')).toContainText('copied');
  await page.locator('button[data-act="readHtml"]').click();
  await expect(page.locator('#outRead')).toContainText('html slot');
});

test('clipboard inspector lists types and safely previews text', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'http://127.0.0.1:4173',
  });
  await page.goto('/');
  await page.evaluate(() => navigator.clipboard.writeText('<img src=x onerror=alert(1)>'));
  await page.locator('button[data-act="inspectClipboard"]').click();
  const output = page.locator('#inspector-out');
  await expect(output).toContainText('text/plain: <img src=x onerror=alert(1)>');
  await expect(output.locator('img')).toHaveCount(0);
});

test('compatibility lab reports operation support and runs local probes', async ({ page }) => {
  const summary = page.locator('#compat-summary');
  await expect(summary).toContainText('secure context');
  await expect(page.locator('#compat-text-support')).toContainText('write:');
  await expect(page.locator('#compat-rich-permission')).toContainText('read:');

  for (const operation of ['text', 'rich']) {
    await page.locator(`[data-lab-act="${operation}"]`).click();
    await expect(page.locator(`#compat-${operation}-result`)).toHaveAttribute(
      'data-status',
      'passed',
    );
    await expect(page.locator(`#compat-${operation}-result`)).toContainText('readback matched');
  }

  for (const operation of ['image', 'custom']) {
    await page.locator(`[data-lab-act="${operation}"]`).click();
    await expect(page.locator(`#compat-${operation}-result`)).toHaveAttribute(
      'data-status',
      /^(passed|failed)$/,
    );
  }
});
