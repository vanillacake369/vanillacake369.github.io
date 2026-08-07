import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initTocRail } from '../../components/toc-rail';

function mockTocStyle(style: Partial<CSSStyleDeclaration>) {
  return vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    display: 'block',
    position: 'fixed',
    ...style,
  } as CSSStyleDeclaration);
}

describe('initTocRail', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<aside class="toc-sidebar"><nav class="toc"><a href="#a">A</a></nav></aside>';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('reveals the right-side TOC on desktop hover and hides after leave delay', () => {
    mockTocStyle({ position: 'fixed' });
    const cleanup = initTocRail();
    const toc = document.querySelector<HTMLElement>('.toc-sidebar')!;

    toc.dispatchEvent(new MouseEvent('mouseenter'));
    expect(toc.classList.contains('visible')).toBe(true);
    expect(toc.classList.contains('dimming')).toBe(false);

    toc.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(1399);
    expect(toc.classList.contains('visible')).toBe(true);

    vi.advanceTimersByTime(1);
    expect(toc.classList.contains('visible')).toBe(false);
    expect(toc.classList.contains('dimming')).toBe(false);

    cleanup();
  });

  it('shows a temporary dimming rail while scrolling on desktop', () => {
    mockTocStyle({ position: 'fixed' });
    const cleanup = initTocRail();
    const toc = document.querySelector<HTMLElement>('.toc-sidebar')!;

    window.dispatchEvent(new Event('scroll'));
    expect(toc.classList.contains('visible')).toBe(true);
    expect(toc.classList.contains('dimming')).toBe(true);

    vi.advanceTimersByTime(1400);
    expect(toc.classList.contains('visible')).toBe(false);
    expect(toc.classList.contains('dimming')).toBe(false);

    cleanup();
  });

  it('does not force reveal behavior when compact CSS hides the rail', () => {
    mockTocStyle({ display: 'none', position: 'fixed' });
    const cleanup = initTocRail();
    const toc = document.querySelector<HTMLElement>('.toc-sidebar')!;

    window.dispatchEvent(new Event('scroll'));
    toc.dispatchEvent(new MouseEvent('mouseenter'));

    expect(toc.classList.contains('visible')).toBe(false);
    expect(toc.classList.contains('dimming')).toBe(false);

    cleanup();
  });

  it('is idempotent per document and detaches listeners on cleanup', () => {
    mockTocStyle({ position: 'fixed' });
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const cleanup = initTocRail();
    const secondCleanup = initTocRail();
    const toc = document.querySelector<HTMLElement>('.toc-sidebar')!;

    expect(secondCleanup).toBe(cleanup);
    expect(addSpy).toHaveBeenCalledTimes(1);

    cleanup();
    window.dispatchEvent(new Event('scroll'));
    cleanup();

    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(toc.classList.contains('visible')).toBe(false);
  });
});
