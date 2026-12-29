import pkg from '@playwright/test';
const { test, expect } = pkg;

test('a user gesture can copy text and report the strategy', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4173',
    });
  }
  await page.goto('/');
  await page.evaluate(() => {
    const ferry = (window as unknown as { Ferry: typeof import('../src/index') }).Ferry;
    const button = document.createElement('button');
    button.id = 'cross-copy';
    button.textContent = 'Copy test';
    button.onclick = async () => {
      try {
        const result = await ferry.copyWithResult('cross browser', { timeout: 5000 });
        button.dataset.result = result.strategy;
      } catch (error) {
        button.dataset.result = `error: ${(error as Error).message}`;
      }
    };
    document.body.appendChild(button);
  });
  const button = page.locator('#cross-copy');
  await button.click();
  await expect(button).toHaveAttribute('data-result', /^(async-text|fallback)$/);
});

test('paste events expose text, HTML and files', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const ferry = (window as unknown as { Ferry: typeof import('../src/index') }).Ferry;
    const data = new DataTransfer();
    data.setData('text/plain', 'hello');
    data.setData('text/html', '<b>hello</b>');
    data.items.add(new File(['file'], 'example.txt', { type: 'text/plain' }));
    const event = new ClipboardEvent('paste', { clipboardData: data });
    // Firefox may omit clipboardData from synthetic ClipboardEvents.
    if (event.clipboardData !== data)
      Object.defineProperty(event, 'clipboardData', { value: data });
    const parsed = ferry.parsePaste(event);
    return { text: parsed.text, html: parsed.html, files: parsed.files.map((file) => file.name) };
  });
  expect(result).toEqual({ text: 'hello', html: '<b>hello</b>', files: ['example.txt'] });
});

test('grouped reads and deadlines work with a controlled clipboard', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const ferry = (window as unknown as { Ferry: typeof import('../src/index') }).Ferry;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: async () => [
          {
            types: ['text/plain', 'text/html'],
            getType: async (type: string) =>
              new Blob([type === 'text/plain' ? 'hello' : '<b>hello</b>'], { type }),
          },
        ],
      },
    });
    const items = await ferry.readClipboard({ timeout: 2000 });
    const controller = new AbortController();
    controller.abort();
    let code = '';
    try {
      await ferry.readClipboard({ signal: controller.signal });
    } catch (error) {
      code = (error as { code: string }).code;
    }
    return { types: Object.keys(items[0]), text: await items[0]['text/plain'].text(), code };
  });
  expect(result).toEqual({ types: ['text/plain', 'text/html'], text: 'hello', code: 'ABORTED' });
});
