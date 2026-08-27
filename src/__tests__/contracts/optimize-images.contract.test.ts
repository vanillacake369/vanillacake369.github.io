import { describe, expect, it } from 'vitest';
import { imageScanRoots } from '../../../scripts/optimize-images.mjs';
import { MARKDOWN_RULE } from '../../modules/markdown-rule/model';

describe('optimize images contract', () => {
  it('scans markdown-rule asset roots instead of content roots', () => {
    expect(imageScanRoots(MARKDOWN_RULE)).toEqual([
      MARKDOWN_RULE.assets.publicRoot,
      MARKDOWN_RULE.assets.privateRoot,
    ]);
  });
});
