import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const POST_LAYOUT = path.resolve(process.cwd(), 'src/layouts/PostLayout.astro');
const TOC_COMPONENT = path.resolve(process.cwd(), 'src/components/TOC.astro');

function readPostLayout(): string {
  return readFileSync(POST_LAYOUT, 'utf8');
}

function readTocComponent(): string {
  return readFileSync(TOC_COMPONENT, 'utf8');
}

describe('post layout TOC rendering contract', () => {
  it('starts with Astro frontmatter so review notes cannot be emitted into HTML', () => {
    const source = readPostLayout();

    expect(source.trimStart().startsWith('---')).toBe(true);
    expect(source).not.toContain('nested for loop');
    expect(source).not.toContain('cohension');
  });

  it('keeps series at the top of the article before the title without article-top TOC', () => {
    const source = readPostLayout();
    const article = source.indexOf('<article class="post">');
    const header = source.indexOf('<header class="post-header">');
    const series = source.indexOf('<SeriesBox');
    const title = source.indexOf('<h1 class="post-title">{title}</h1>');
    const meta = source.indexOf('<div class="post-meta">');
    const tags = source.indexOf('<div class="post-tags"');
    const body = source.indexOf('<div class="post-body prose">');

    expect(article).toBeGreaterThan(-1);
    expect(source).toContain("import SeriesBox from '../components/SeriesBox.astro';");
    expect(source).toContain('createPostTocLayoutPolicy');
    expect(source).not.toContain('tocLayout.articleTop');
    expect(source).not.toContain('toc-top');
    expect(series).toBeGreaterThan(article);
    expect(header).toBeGreaterThan(series);
    expect(title).toBeGreaterThan(header);
    expect(meta).toBeGreaterThan(title);
    expect(tags).toBeGreaterThan(meta);
    expect(body).toBeGreaterThan(tags);
  });

  it('renders scroll rail TOC and series chrome without boxed container lines', () => {
    const layout = readPostLayout();
    const series = readFileSync(path.resolve(process.cwd(), 'src/components/SeriesBox.astro'), 'utf8');

    expect(layout).not.toContain('.toc-top');
    expect(layout).not.toMatch(/\.toc-sidebar::before/s);
    expect(layout).not.toMatch(/\.toc-sidebar\s+:global\(\.toc\)\s*{[^}]*border:/s);
    expect(layout).not.toMatch(/\.toc-sidebar\s+:global\(\.toc\)\s*{[^}]*background-color:/s);
    expect(layout).not.toMatch(/\.toc-sidebar\s+:global\(\.toc\)\s*{[^}]*box-shadow:/s);
    expect(readTocComponent()).not.toMatch(/\.toc-link(?:\.active)?\s*{[^}]*border-left:/s);
    expect(series).not.toMatch(/\.series-box\s*{[^}]*border:/s);
    expect(series).not.toMatch(/\.series-box\s*{[^}]*background-color:/s);
  });

  it('keeps side TOC outside the article and hides the rail on compact widths', () => {
    const source = readPostLayout();
    const side = source.indexOf('class={tocLayout.sideRail.wrapperClass}');
    const article = source.indexOf('<article class="post">');
    const compactMediaStart = source.indexOf('@media (max-width: 1024px)');
    const desktopMediaStart = source.indexOf('@media (min-width: 1025px)');
    const compactCss = source.slice(compactMediaStart, desktopMediaStart);

    expect(side).toBeGreaterThan(-1);
    expect(side).toBeLessThan(article);
    expect(source).toContain('<TOC headings={tocHeadings} variant={tocLayout.sideRail.variant} />');
    expect(source).toContain('initTocInteractions');
    expect(source).toContain('initTocRail');
    expect(compactMediaStart).toBeGreaterThan(-1);
    expect(compactCss).toMatch(/\.toc-sidebar\s*{[^}]*display:\s*none/s);
    expect(compactCss).not.toContain('.toc-top');
  });

  it('server-renders a rail-only TOC with no article-top collapse affordance', () => {
    const source = readTocComponent();

    expect(source).toContain('createTocViewModel');
    expect(source).toContain("variant = 'side'");
    expect(source).not.toContain('toc-toggle');
    expect(source).not.toContain('aria-expanded');
    expect(source).not.toContain('hidden={toc.initialToggle.listHidden');
    expect(source).not.toContain("data-toc-variant='top'");
    expect(source).not.toContain("toggle.setAttribute('aria-expanded', 'false');");
    expect(source).not.toContain('new IntersectionObserver');
    expect(source).not.toContain('querySelectorAll');
  });
});
