import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initTocInteractions } from '../../components/toc-interactions';

type ObserverCallback = IntersectionObserverCallback;

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];

  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
  private readonly callback: ObserverCallback;

  constructor(callback: ObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instances.push(this);
  }

  trigger(target: Element): void {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

function setupTocDom(): void {
  document.body.innerHTML = `
    <aside class="toc-sidebar">
      <nav class="toc toc-side" data-toc-variant="side">
        <ol id="toc-list-side" class="toc-list">
          <li><a class="toc-link" href="#intro" data-slug="intro">Intro</a></li>
          <li><a class="toc-link" href="#body" data-slug="body">Body</a></li>
        </ol>
      </nav>
    </aside>
    <article class="post-body">
      <h1 id="title">Title</h1>
      <h2 id="intro">Intro</h2>
      <h2 id="body">Body</h2>
      <h6 id="appendix">Appendix</h6>
    </article>
  `;
}

describe('initTocInteractions', () => {
  beforeEach(() => {
    setupTocDom();
    MockIntersectionObserver.instances = [];
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('uses an RAII-style instance pool so repeated init returns the same cleanup', () => {
    const cleanup = initTocInteractions();
    const secondCleanup = initTocInteractions();

    expect(secondCleanup).toBe(cleanup);
    expect(MockIntersectionObserver.instances).toHaveLength(1);

    cleanup();
  });

  it('tracks article headings and marks side TOC links active', () => {
    const cleanup = initTocInteractions();
    const bodyHeading = document.getElementById('body')!;

    MockIntersectionObserver.instances[0].trigger(bodyHeading);

    const activeLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.toc-link.active'));
    const observedIds = MockIntersectionObserver.instances[0].observe.mock.calls.map(([element]) => element.id);

    expect(observedIds).toEqual(['title', 'intro', 'body', 'appendix']);
    expect(activeLinks.map((link) => link.dataset.slug)).toEqual(['body']);

    cleanup();
  });

  it('cleanup is safe to call twice and allows later reacquire', () => {
    const cleanup = initTocInteractions();
    cleanup();
    cleanup();

    const nextCleanup = initTocInteractions();

    expect(nextCleanup).not.toBe(cleanup);
    expect(MockIntersectionObserver.instances).toHaveLength(2);

    nextCleanup();
  });
});
