import { describe, expect, it } from 'vitest';
import { createSeriesBoxViewModel } from '../../modules/series/model';
import type { SeriesPost } from '../../modules/taxonomy/model';

const posts: SeriesPost[] = [
  {
    slug: 'part-1',
    title: 'Part 1',
    description: 'Intro',
    date: new Date('2026-01-01'),
    tags: ['database'],
    order: 1,
  },
  {
    slug: 'part-2',
    title: 'Part 2',
    description: 'Deep dive',
    date: new Date('2026-01-02'),
    tags: ['database'],
    order: 2,
  },
];

describe('series box view model', () => {
  it('creates immutable presentation values for the current article series', () => {
    const model = createSeriesBoxViewModel({
      currentSlug: 'part-2',
      series: { id: 'GIS & PostGIS', order: 2 },
      seriesPosts: posts,
      seriesSlug: 'gis-postgis',
    });

    expect(model).not.toBeNull();
    expect(model?.title).toBe('GIS & PostGIS');
    expect(model?.progress).toEqual({ current: 2, total: 2, label: '2/2' });
    expect(model?.archiveHref).toBe('/series#gis-postgis');
    expect(model?.items.map((item) => [item.slug, item.href, item.current])).toEqual([
      ['part-1', '/posts/part-1', false],
      ['part-2', '/posts/part-2', true],
    ]);
    expect(model?.railCells.map((cell) => cell.current)).toEqual([false, true]);
    expect(Object.isFrozen(model)).toBe(true);
    expect(Object.isFrozen(model?.items)).toBe(true);
  });

  it('returns null when there is no usable series context', () => {
    expect(createSeriesBoxViewModel({
      currentSlug: 'standalone',
      series: undefined,
      seriesPosts: [],
    })).toBeNull();
  });
});
