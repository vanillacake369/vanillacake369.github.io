export type Disposable = () => void;
export type DisposableFactory = () => Disposable | null;

interface DisposableEntry {
  readonly cleanup: Disposable;
}

const noop: Disposable = () => {};
const documentDisposables = new WeakMap<Document, Map<string, DisposableEntry>>();

export function acquireDocumentDisposable(doc: Document, key: string, factory: DisposableFactory): Disposable {
  const entries = documentDisposables.get(doc) ?? new Map<string, DisposableEntry>();
  const existing = entries.get(key);

  if (existing) {
    return existing.cleanup;
  }

  const dispose = factory();
  if (!dispose) {
    return noop;
  }

  let disposed = false;
  const cleanup = (): void => {
    if (disposed) {
      return;
    }

    disposed = true;
    dispose();
    entries.delete(key);

    if (entries.size === 0) {
      documentDisposables.delete(doc);
    }
  };

  entries.set(key, { cleanup });
  documentDisposables.set(doc, entries);
  return cleanup;
}
