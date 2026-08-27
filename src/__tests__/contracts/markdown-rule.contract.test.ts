import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { MARKDOWN_RULE } from '../../modules/markdown-rule/model';

function walkMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return [];

  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...walkMarkdown(fullPath));
    } else if (entry.endsWith('.md') || entry.endsWith('.mdx')) {
      files.push(fullPath);
    }
  }
  return files;
}

function gitLsFiles(): string[] {
  return execFileSync('git', ['ls-files'], { encoding: 'utf-8' })
    .split(/\r?\n/)
    .filter(Boolean);
}

describe('markdown rule contract', () => {
  const publicRoot = path.resolve(process.cwd(), MARKDOWN_RULE.content.publicRoot);
  const privateRoot = path.resolve(process.cwd(), MARKDOWN_RULE.content.privateRoot);
  const privateAssets = MARKDOWN_RULE.assets.privateRoot.replace(/\\/g, '/');

  it('keeps private posts outside the Astro public collection root', () => {
    const relative = path.relative(publicRoot, privateRoot);
    expect(
      relative.startsWith('..') || path.isAbsolute(relative),
      `${MARKDOWN_RULE.content.privateRoot} must not be inside ${MARKDOWN_RULE.content.publicRoot}`,
    ).toBe(true);
  });

  it('does not track private posts or private assets in Git', () => {
    const trackedPrivatePaths = gitLsFiles().filter((file) => {
      return (
        file === MARKDOWN_RULE.content.privateRoot ||
        file.startsWith(MARKDOWN_RULE.content.privateRoot + '/') ||
        file === MARKDOWN_RULE.assets.privateRoot ||
        file.startsWith(MARKDOWN_RULE.assets.privateRoot + '/') ||
        /\.private\.mdx?$/.test(file)
      );
    });

    expect(
      trackedPrivatePaths,
      `Private paths must not be tracked:\n${trackedPrivatePaths.join('\n')}`,
    ).toEqual([]);
  });

  it('does not reference private assets from public markdown', () => {
    const offenders: string[] = [];

    for (const file of walkMarkdown(publicRoot)) {
      const content = readFileSync(file, 'utf-8');
      if (content.includes(privateAssets) || content.includes('/private-images/')) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }

    expect(
      offenders,
      `Public markdown references private assets:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });
});
