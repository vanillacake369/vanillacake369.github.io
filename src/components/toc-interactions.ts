import {
  groupBySlug,
  isAtDocumentEnd,
  selectActiveHeadingId,
  TOC_HEADING_SELECTOR,
} from '../modules/toc/model';
import { acquireDocumentDisposable } from '../modules/runtime/raii';

type Cleanup = () => void;

function noop(): void {}

function getTocRoots(doc: Document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>('.toc'));
}

function getTocLinks(doc: Document): HTMLAnchorElement[] {
  return Array.from(doc.querySelectorAll<HTMLAnchorElement>('.toc-link'));
}

function getHeadings(doc: Document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(TOC_HEADING_SELECTOR));
}

function scrollLinkIntoTocView(link: HTMLAnchorElement): void {
  const tocContainer = link.closest<HTMLElement>('.toc-sidebar') ?? link.closest<HTMLElement>('.toc');
  if (!tocContainer) {
    return;
  }

  const containerRect = tocContainer.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  const isVisible = linkRect.top >= containerRect.top && linkRect.bottom <= containerRect.bottom;

  if (isVisible) {
    return;
  }

  tocContainer.scrollTop += linkRect.top - containerRect.top - containerRect.height / 2;
}

function createActiveWriter(links: readonly HTMLAnchorElement[]): (slug: string | null) => void {
  let activeSlug = '';
  const linksBySlug = groupBySlug(links.map((link) => ({ slug: link.dataset.slug, value: link })));

  return (slug: string | null): void => {
    if (!slug || slug === activeSlug) {
      return;
    }

    activeSlug = slug;
    links.forEach((link) => link.classList.remove('active'));

    for (const link of linksBySlug.get(slug) ?? []) {
      link.classList.add('active');
      scrollLinkIntoTocView(link);
    }
  };
}

function createScrollChannel(win: Window, callback: () => void): Cleanup {
  let frameId: number | null = null;

  const flush = (): void => {
    frameId = null;
    callback();
  };

  const enqueue = (): void => {
    if (frameId !== null) {
      return;
    }

    frameId = win.requestAnimationFrame(flush);
  };

  win.addEventListener('scroll', enqueue, { passive: true });

  return () => {
    if (frameId !== null) {
      win.cancelAnimationFrame(frameId);
    }

    win.removeEventListener('scroll', enqueue);
  };
}

function initActiveHeadingTracking(doc: Document, win: Window): Cleanup {
  const links = getTocLinks(doc);
  if (links.length === 0) {
    return noop;
  }

  const headings = getHeadings(doc);
  if (headings.length === 0) {
    return noop;
  }

  const Observer = win.IntersectionObserver;
  if (!Observer) {
    return noop;
  }

  const setActive = createActiveWriter(links);
  const observer = new Observer(
    (entries) => {
      setActive(selectActiveHeadingId(entries));
    },
    {
      rootMargin: '0px 0px -60% 0px',
      threshold: 0,
    },
  );

  const cleanupScroll = createScrollChannel(win, () => {
    const lastHeading = headings.at(-1);
    if (!lastHeading) {
      return;
    }

    if (!isAtDocumentEnd({
      viewportHeight: win.innerHeight,
      scrollY: win.scrollY,
      scrollHeight: doc.documentElement.scrollHeight,
    })) {
      return;
    }

    setActive(lastHeading.id);
  });

  headings.forEach((heading) => observer.observe(heading));

  return () => {
    observer.disconnect();
    cleanupScroll();
  };
}

export function initTocInteractions(doc: Document = document): Cleanup {
  return acquireDocumentDisposable(doc, 'toc-interactions', () => {
    const win = doc.defaultView;
    if (!win) {
      return null;
    }

    const tocRoots = getTocRoots(doc);
    if (tocRoots.length === 0) {
      return null;
    }

    const cleanups = [initActiveHeadingTracking(doc, win)];

    return () => {
      cleanups.forEach((dispose) => dispose());
    };
  });
}
