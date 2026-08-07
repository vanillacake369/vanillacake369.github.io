import type { SeriesPost } from '../taxonomy/model';

export interface SeriesRef {
  readonly id: string;
  readonly order: number;
}

export interface SeriesBoxItem {
  readonly slug: string;
  readonly href: string;
  readonly title: string;
  readonly description: string;
  readonly orderLabel: string;
  readonly current: boolean;
}

export interface SeriesRailCell {
  readonly current: boolean;
}

export interface SeriesProgress {
  readonly current: number;
  readonly total: number;
  readonly label: string;
}

export interface SeriesBoxViewModel {
  readonly title: string;
  readonly progress: SeriesProgress;
  readonly archiveHref: string | null;
  readonly items: readonly SeriesBoxItem[];
  readonly railCells: readonly SeriesRailCell[];
}

export interface SeriesBoxInput {
  readonly currentSlug: string;
  readonly series?: SeriesRef;
  readonly seriesPosts: readonly SeriesPost[];
  readonly seriesSlug?: string;
}

function toOrderLabel(order: number): string {
  return String(order).padStart(2, '0');
}

export function createSeriesBoxViewModel(input: SeriesBoxInput): SeriesBoxViewModel | null {
  const { currentSlug, series, seriesPosts, seriesSlug = '' } = input;

  if (!series || seriesPosts.length === 0) {
    return null;
  }

  const items = seriesPosts.map((post) => Object.freeze({
    slug: post.slug,
    href: `/posts/${post.slug}`,
    title: post.title,
    description: post.description,
    orderLabel: toOrderLabel(post.order),
    current: post.slug === currentSlug,
  }));
  const railCells = items.map((item) => Object.freeze({ current: item.current }));
  const progress = Object.freeze({
    current: series.order,
    total: seriesPosts.length,
    label: `${series.order}/${seriesPosts.length}`,
  });

  return Object.freeze({
    title: series.id,
    progress,
    archiveHref: seriesSlug ? `/series#${seriesSlug}` : null,
    items: Object.freeze(items),
    railCells: Object.freeze(railCells),
  });
}
