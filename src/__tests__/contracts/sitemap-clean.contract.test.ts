import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanSitemaps } from '../../../scripts/sitemap-clean.mjs';

describe('sitemap clean contract', () => {
  it('creates sitemap.xml as a Search Console friendly alias for sitemap-index.xml', async () => {
    const distDir = await mkdtemp(path.join(os.tmpdir(), 'tonys-sitemap-'));
    const sitemapIndex = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      '<sitemap><loc>https://vanillacake369.github.io/sitemap-0.xml</loc></sitemap>',
      '</sitemapindex>',
    ].join('');

    await writeFile(path.join(distDir, 'sitemap-index.xml'), sitemapIndex, 'utf-8');

    await cleanSitemaps(distDir);

    const alias = await readFile(path.join(distDir, 'sitemap.xml'), 'utf-8');
    expect(alias).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(alias).toContain('https://vanillacake369.github.io/sitemap-0.xml');
  });
});
