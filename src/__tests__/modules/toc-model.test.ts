import { describe, expect, it } from 'vitest';
import {
  TOC_COMPACT_BREAKPOINT_PX,
  createTocViewModel,
  createPostTocLayoutPolicy,
  createTocRailPolicy,
  createTocRailState,
  groupBySlug,
  isAtDocumentEnd,
  nextTocRailState,
  selectActiveHeadingId,
} from '../../modules/toc/model';

describe('toc domain model', () => {
  it('centralizes article TOC render policy for the scroll rail only', () => {
    const policy = createPostTocLayoutPolicy();

    expect(policy.compactBreakpointPx).toBe(TOC_COMPACT_BREAKPOINT_PX);
    expect('articleTop' in policy).toBe(false);
    expect(policy.sideRail.variant).toBe('side');
    expect(policy.sideRail.wrapperClass).toBe('toc-sidebar');
    expect(policy.sideRail.ariaLabel).toBe('Floating table of contents');
    expect(policy.sideRail.chrome).toEqual({
      containerLine: false,
      surfaceFill: false,
      elevation: false,
      edgeCue: false,
    });
    expect(policy.regions).toEqual([policy.sideRail]);
    expect(Object.isFrozen(policy.regions)).toBe(true);
    expect(Object.isFrozen(policy.sideRail.chrome)).toBe(true);
  });

  it('creates an immutable render view model from readable article headings', () => {
    const model = createTocViewModel([
      { depth: 1, slug: 'title', text: 'Title' },
      { depth: 5, slug: 'detail', text: 'Detail' },
      { depth: 6, slug: 'deep-detail', text: 'Deep Detail' },
      { depth: 2, slug: 'footnote-label', text: 'Footnotes' },
      { depth: 2, slug: 'body', text: 'Body' },
    ]);

    expect(model.headings.map((heading) => heading.slug)).toEqual(['title', 'detail', 'deep-detail', 'body']);
    expect(model.variant).toBe('side');
    expect(model.listId).toBe('toc-list-side');
    expect(Object.isFrozen(model)).toBe(true);
    expect(Object.isFrozen(model.headings)).toBe(true);
  });

  it('groups duplicate slugs without mutating input items', () => {
    const first = { id: 1 };
    const second = { id: 2 };
    const grouped = groupBySlug([
      { slug: 'a', value: first },
      { value: { id: 0 } },
      { slug: 'a', value: second },
    ]);

    expect(grouped.get('a')).toEqual([first, second]);
    expect(Object.isFrozen(grouped.get('a'))).toBe(true);
  });

  it('selects the first visible heading and models bottom-of-page detection', () => {
    const target = document.createElement('h2');
    target.id = 'body';

    expect(selectActiveHeadingId([{ isIntersecting: true, target }])).toBe('body');
    expect(isAtDocumentEnd({ viewportHeight: 900, scrollY: 1091, scrollHeight: 2000 })).toBe(true);
    expect(isAtDocumentEnd({ viewportHeight: 900, scrollY: 1080, scrollHeight: 2000 })).toBe(false);
  });

  it('models right-rail transitions without mutating previous state', () => {
    const railPolicy = createTocRailPolicy();
    const initial = createTocRailState();
    const hovering = nextTocRailState(initial, 'hover-enter');
    const left = nextTocRailState(hovering, 'hover-leave');
    const hidden = nextTocRailState(left, 'hide-timeout');

    expect(railPolicy.rootSelector).toBe('.toc-sidebar');
    expect(railPolicy.visibleClass).toBe('visible');
    expect(railPolicy.dimmingClass).toBe('dimming');
    expect(initial).toEqual({ visible: false, dimming: false, hovering: false, focused: false });
    expect(hovering).toEqual({ visible: true, dimming: false, hovering: true, focused: false });
    expect(hidden.visible).toBe(false);
    expect(Object.isFrozen(hovering)).toBe(true);
  });
});
