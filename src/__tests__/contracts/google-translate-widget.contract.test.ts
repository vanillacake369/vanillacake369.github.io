import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const srcRoot = join(root, 'src');

function collectSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      return collectSourceFiles(fullPath);
    }

    return /\.(astro|ts)$/.test(entry) ? [fullPath] : [];
  });
}

describe('Google Translate widget contract', () => {
  it('keeps legacy manual i18n removed', () => {
    const offenders = collectSourceFiles(srcRoot)
      .filter((file) => !file.endsWith('google-translate-widget.contract.test.ts'))
      .filter((file) => {
        const source = readFileSync(file, 'utf8');
        return /data-i18n|translations|LangToggle|LangInitScript|localStorage\.(getItem|setItem)\('lang'/.test(source);
      })
      .map((file) => relative(root, file));

    expect(offenders).toEqual([]);
  });

  it('loads Google Website Translator through the isolated header widget', () => {
    const source = readFileSync(join(srcRoot, 'components', 'GoogleTranslateWidget.astro'), 'utf8');

    expect(source).toContain('translate.google.com/translate_a/element.js');
    expect(source).toContain('googleTranslateElementInit');
    expect(source).toContain('notranslate');
    expect(source).toContain("const sourceLang = 'ko'");
  });
});
