/** A clipboard item stored by the in-memory test clipboard. */
export interface ClipboardMockItem {
  readonly types: string[];
  getType(type: string): Promise<Blob>;
}

export interface ClipboardMock {
  readonly clipboard: Clipboard;
  install(): void;
  restore(): void;
  setText(text: string): void;
  getText(): string;
  setItems(items: readonly ClipboardMockItem[]): void;
  getItems(): ClipboardMockItem[];
}

/** Create an in-memory Clipboard API mock for app and unit tests. */
export const createClipboardMock = (): ClipboardMock => {
  let text = '';
  let items: ClipboardMockItem[] = [];
  let installed = false;
  let previousClipboard: PropertyDescriptor | undefined;
  let previousClipboardItem: PropertyDescriptor | undefined;

  class MockClipboardItem implements ClipboardMockItem {
    readonly types: string[];
    constructor(private readonly formats: Record<string, Blob | Promise<Blob>>) {
      this.types = Object.keys(formats);
    }
    async getType(type: string): Promise<Blob> {
      const value = this.formats[type];
      if (!value) throw new DOMException('Clipboard format not found', 'NotFoundError');
      return value;
    }
  }

  const clipboard = {
    async readText() {
      return text;
    },
    async writeText(value: string) {
      text = value;
      items = [new MockClipboardItem({ 'text/plain': new Blob([value], { type: 'text/plain' }) })];
    },
    async read() {
      return items;
    },
    async write(next: ClipboardItem[]) {
      items = next as unknown as ClipboardMockItem[];
      const firstText = items[0]?.types.includes('text/plain')
        ? await items[0].getType('text/plain')
        : undefined;
      text = firstText ? await firstText.text() : '';
    },
  } as unknown as Clipboard;

  return {
    clipboard,
    install() {
      if (installed) return;
      if (typeof navigator === 'undefined')
        throw new Error('ferry/testing requires a browser-like navigator');
      previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      previousClipboardItem = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
      Object.defineProperty(globalThis, 'ClipboardItem', {
        configurable: true,
        value: MockClipboardItem,
      });
      installed = true;
    },
    restore() {
      if (!installed || typeof navigator === 'undefined') return;
      if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
      if (previousClipboardItem)
        Object.defineProperty(globalThis, 'ClipboardItem', previousClipboardItem);
      else Reflect.deleteProperty(globalThis, 'ClipboardItem');
      installed = false;
    },
    setText(value: string) {
      text = value;
      items = [new MockClipboardItem({ 'text/plain': new Blob([value], { type: 'text/plain' }) })];
    },
    getText() {
      return text;
    },
    setItems(next: readonly ClipboardMockItem[]) {
      items = [...next];
      text = '';
    },
    getItems() {
      return [...items];
    },
  };
};
