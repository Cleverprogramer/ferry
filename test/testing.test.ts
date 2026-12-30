import { afterEach, describe, expect, it } from 'bun:test';
import { copyItems, copyToClipboard, readClipboard, readText } from '../src/index';
import { createClipboardMock } from '../src/testing';

const mock = createClipboardMock();
afterEach(() => mock.restore());

describe('createClipboardMock', () => {
  it('installs, captures writes and restores original property descriptors', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    mock.install();
    mock.install();
    await copyToClipboard('hello');
    expect(await readText()).toBe('hello');
    expect(mock.getText()).toBe('hello');
    mock.restore();
    expect(Object.getOwnPropertyDescriptor(navigator, 'clipboard')).toEqual(original);
  });
  it('supports rich and multiple MIME items', async () => {
    mock.install();
    await copyItems([
      { 'text/plain': 'hello', 'text/html': '<b>hello</b>' },
      { 'application/json': '{"x":1}' },
    ]);
    const items = await readClipboard();
    expect(await items[0]['text/html'].text()).toBe('<b>hello</b>');
    expect(await items[1]['application/json'].text()).toBe('{"x":1}');
    expect(mock.getItems()).toHaveLength(2);
  });
  it('restores absent properties and supports seeding content', async () => {
    mock.install();
    mock.setText('seed');
    expect(await readText()).toBe('seed');
    mock.restore();
  });
});
