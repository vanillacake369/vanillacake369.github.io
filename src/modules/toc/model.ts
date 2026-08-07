export type TocVariant = 'side';

export const TOC_COMPACT_BREAKPOINT_PX = 1024;

export interface TocHeading {
  depth: number;
  slug: string;
  text: string;
}

export interface TocViewModel {
  readonly headings: readonly TocHeading[];
  readonly variant: TocVariant;
  readonly listId: string;
}

export interface TocRenderRegion {
  readonly variant: TocVariant;
  readonly wrapperClass: string;
  readonly ariaLabel: string;
  readonly hiddenOnCompact: boolean;
  readonly chrome: TocRegionChromePolicy;
}

export interface TocRegionChromePolicy {
  readonly containerLine: boolean;
  readonly surfaceFill: boolean;
  readonly elevation: boolean;
  readonly edgeCue: boolean;
}

export interface PostTocLayoutPolicy {
  readonly compactBreakpointPx: number;
  readonly sideRail: TocRenderRegion;
  readonly regions: readonly TocRenderRegion[];
}

export interface TocRailPolicy {
  readonly rootSelector: string;
  readonly tocSelector: string;
  readonly visibleClass: string;
  readonly dimmingClass: string;
  readonly desktopPosition: 'fixed';
}

export interface Slugged<T> {
  readonly slug?: string;
  readonly value: T;
}

export interface PageScrollSnapshot {
  readonly viewportHeight: number;
  readonly scrollY: number;
  readonly scrollHeight: number;
  readonly threshold?: number;
}

export interface TocRailState {
  readonly visible: boolean;
  readonly dimming: boolean;
  readonly hovering: boolean;
  readonly focused: boolean;
}

export type TocRailEvent =
  | 'hover-enter'
  | 'hover-leave'
  | 'focus-in'
  | 'focus-out'
  | 'scroll'
  | 'hide-timeout'
  | 'compact';

export const TOC_HEADING_SELECTOR = '.post-body :is(h1, h2, h3, h4, h5, h6)[id]';

const INCLUDED_DEPTHS = Object.freeze([1, 2, 3, 4, 5, 6]);
const GENERATED_HEADING_SLUGS = Object.freeze(['footnote-label']);
const EMPTY_RAIL_STATE: TocRailState = Object.freeze({
  visible: false,
  dimming: false,
  hovering: false,
  focused: false,
});
const SIDE_RENDER_REGION: TocRenderRegion = Object.freeze({
  variant: 'side',
  wrapperClass: 'toc-sidebar',
  ariaLabel: 'Floating table of contents',
  hiddenOnCompact: true,
  chrome: Object.freeze({
    containerLine: false,
    surfaceFill: false,
    elevation: false,
    edgeCue: false,
  }),
});
const POST_TOC_LAYOUT_POLICY: PostTocLayoutPolicy = Object.freeze({
  compactBreakpointPx: TOC_COMPACT_BREAKPOINT_PX,
  sideRail: SIDE_RENDER_REGION,
  regions: Object.freeze([SIDE_RENDER_REGION]),
});
const TOC_RAIL_POLICY: TocRailPolicy = Object.freeze({
  rootSelector: '.toc-sidebar',
  tocSelector: '.toc',
  visibleClass: 'visible',
  dimmingClass: 'dimming',
  desktopPosition: 'fixed',
});

export function createPostTocLayoutPolicy(): PostTocLayoutPolicy {
  return POST_TOC_LAYOUT_POLICY;
}

export function createTocRailPolicy(): TocRailPolicy {
  return TOC_RAIL_POLICY;
}

export function isTocHeading(heading: TocHeading): boolean {
  return INCLUDED_DEPTHS.includes(heading.depth) && !GENERATED_HEADING_SLUGS.includes(heading.slug);
}

export function createTocViewModel(headings: readonly TocHeading[], variant: TocVariant = 'side'): TocViewModel {
  const filtered = headings.filter(isTocHeading).map((heading) => Object.freeze({ ...heading }));

  return Object.freeze({
    headings: Object.freeze(filtered),
    variant,
    listId: `toc-list-${variant}`,
  });
}

export function groupBySlug<T>(items: readonly Slugged<T>[]): ReadonlyMap<string, readonly T[]> {
  const grouped = new Map<string, readonly T[]>();

  for (const item of items) {
    if (!item.slug) {
      continue;
    }

    grouped.set(item.slug, Object.freeze([...(grouped.get(item.slug) ?? []), item.value]));
  }

  return grouped;
}

export function selectActiveHeadingId(entries: readonly Pick<IntersectionObserverEntry, 'isIntersecting' | 'target'>[]): string | null {
  const visible = entries.find((entry) => entry.isIntersecting);
  return visible?.target.id || null;
}

export function isAtDocumentEnd(snapshot: PageScrollSnapshot): boolean {
  const threshold = snapshot.threshold ?? 10;
  return snapshot.viewportHeight + snapshot.scrollY >= snapshot.scrollHeight - threshold;
}

export function createTocRailState(): TocRailState {
  return EMPTY_RAIL_STATE;
}

export function nextTocRailState(state: TocRailState, event: TocRailEvent): TocRailState {
  switch (event) {
    case 'hover-enter':
      return Object.freeze({ ...state, visible: true, dimming: false, hovering: true });
    case 'hover-leave':
      return Object.freeze({ ...state, hovering: false });
    case 'focus-in':
      return Object.freeze({ ...state, visible: true, dimming: false, focused: true });
    case 'focus-out':
      return Object.freeze({ ...state, focused: false });
    case 'scroll':
      return Object.freeze({ ...state, visible: true, dimming: true });
    case 'hide-timeout':
      return Object.freeze({
        ...state,
        visible: state.hovering || state.focused,
        dimming: false,
      });
    case 'compact':
      return EMPTY_RAIL_STATE;
  }
}
