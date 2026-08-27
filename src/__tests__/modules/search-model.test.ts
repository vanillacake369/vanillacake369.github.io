import { describe, expect, it } from 'vitest';
import { buildSearchPageList } from '../../modules/search/model';

describe('modules/search/model', () => {
  it('builds a sorted page list from public content entries', () => {
    const result = buildSearchPageList([
      {
        id: '2025-03-01-Older Post',
        body: 'Older body',
        data: {
          title: 'Older Post',
          description: 'older desc',
          tags: ['infra'],
        },
      },
      {
        id: '2025-03-02-Newer Post',
        body: '## Heading\n\nNewer body',
        data: {
          title: 'Newer Post',
          description: 'newer desc',
          tags: ['nix'],
        },
      },
    ]);

    expect(result.map((item) => item.title)).toEqual(['Newer Post', 'Older Post']);
    expect(result[0].url).toBe('/posts/newer-post/');
    expect(result[0].body).toContain('Heading Newer body');
  });
});
