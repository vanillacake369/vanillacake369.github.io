#!/usr/bin/env node
/**
 * lint-markdown.mjs — Lint markdown files for Astro compatibility
 *
 * Checks:
 * 1. Obsidian wiki-links: ![[image.png]] → ![alt](./image.png)
 * 2. Broken relative image paths: ../../../assets/ → ./images/ or public/
 * 3. Site-root image paths: /images/... must exist under public/images/...
 * 4. Missing frontmatter fields (title, description, date)
 * 5. Filename spaces (warn, Astro handles them but URLs get ugly)
 *
 * Usage: node scripts/lint-markdown.mjs [--fix]
 */

import { readdir, readFile, writeFile, stat, copyFile, mkdir } from 'fs/promises';
import path from 'path';
import { readMarkdownRule, resolveRulePath } from './markdown-rule.mjs';

const RULE = readMarkdownRule();
const POSTS_DIR = RULE.content.publicRoot;
const PRIVATE_POSTS_DIR = RULE.content.privateRoot;
const PUBLIC_IMAGES = RULE.assets.publicRoot;
const PUBLIC_IMAGE_PREFIX = RULE.assets.publicUrlPrefix.replace(/\/$/, '') + '/';
const LEGACY_IMAGE_PREFIXES = RULE.assets.legacyUrlPrefixes.map((prefix) => prefix.replace(/\/$/, '') + '/');
const PRIVATE_IMAGES = RULE.assets.privateRoot;
const FIX_MODE = process.argv.includes('--fix');
const REQUIRED_FRONTMATTER = ['description'];

let errors = 0;
let warnings = 0;
let fixed = 0;

async function getFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await getFiles(full)));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      files.push(full);
    }
  }
  return files;
}

function isPrivateFile(filePath) {
  const rel = path.relative('.', filePath);
  return rel === PRIVATE_POSTS_DIR || rel.startsWith(PRIVATE_POSTS_DIR + path.sep);
}

function sanitizeSegment(value, fallback = 'untitled') {
  const cleaned = value
    .trim()
    .replace(/[\0\r\n\t/\\]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? fallback : cleaned;
}

function fileIdentity(filePath) {
  const root = isPrivateFile(filePath) ? PRIVATE_POSTS_DIR : POSTS_DIR;
  const rel = path.relative(root, filePath).replace(/\.mdx?$/, '');
  return rel
    .split(path.sep)
    .map((part) => sanitizeSegment(part))
    .join('/');
}

function assetContext(filePath) {
  const identity = fileIdentity(filePath);
  if (isPrivateFile(filePath)) {
    const dir = path.join(PRIVATE_IMAGES, identity);
    return {
      dir,
      linkPrefix: path.relative(path.dirname(filePath), dir).replace(/\\/g, '/'),
    };
  }

  return {
    dir: path.join(PUBLIC_IMAGES, identity),
    linkPrefix: `${PUBLIC_IMAGE_PREFIX}${identity}`,
  };
}

function resolveSiteRootImage(imageUrl) {
  const prefixes = [PUBLIC_IMAGE_PREFIX, ...LEGACY_IMAGE_PREFIXES];
  for (const prefix of prefixes) {
    if (imageUrl.startsWith(prefix)) {
      const publicRel = imageUrl.slice(prefix.length);
      const root = prefix === PUBLIC_IMAGE_PREFIX ? PUBLIC_IMAGES : './public/images';
      return resolveRulePath('.', path.join(root, publicRel));
    }
  }
  return null;
}

function extractFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const fm = {};
  for (const line of match[1].split(/\r?\n/)) {
    // Split only on the first colon to preserve values containing colons (dates, URLs)
    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    if (key && value) fm[key] = value;
  }
  return fm;
}

function decodeUrlPath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function lintFile(filePath) {
  const content = await readFile(filePath, 'utf-8');
  const relPath = path.relative('.', filePath);
  const privateFile = isPrivateFile(filePath);
  let newContent = content;

  // 1. Check filename for spaces
  const basename = path.basename(filePath);
  if (basename.includes(' ')) {
    warnings++;
    console.log(`  WARN  ${relPath}: filename contains spaces (URLs will be encoded)`);
  }

  // 2. Check frontmatter
  const fm = extractFrontmatter(content);
  if (!fm) {
    errors++;
    console.log(`  ERROR ${relPath}: missing frontmatter (---)`)
    return;
  }
  for (const field of REQUIRED_FRONTMATTER) {
    if (!fm[field]) {
      errors++;
      console.log(`  ERROR ${relPath}: missing frontmatter field "${field}"`);
    }
  }

  // 3. Obsidian wiki-link images: ![[filename.png]]
  const wikiImageRe = /!\[\[([^\]]+\.(png|jpg|jpeg|gif|webp|svg))\]\]/gi;
  const wikiMatches = content.match(wikiImageRe);
  if (wikiMatches) {
    for (const m of wikiMatches) {
      const filename = m.match(/!\[\[([^\]]+)\]\]/)?.[1] ?? '';
      errors++;
      console.log(`  ERROR ${relPath}: Obsidian wiki-link image "${m}"`);
      if (FIX_MODE) {
        const asset = assetContext(filePath);
        newContent = newContent.replace(
          m,
          `![${path.basename(filename, path.extname(filename))}](${asset.linkPrefix}/${filename})`,
        );
        fixed++;
        console.log(`  FIXED → ![...](${asset.linkPrefix}/${filename})`);
      } else {
        console.log(`        → fix: ![alt](${assetContext(filePath).linkPrefix}/${filename})`);
      }
    }
  }

  // 4. Relative paths outside content dir: ../../../assets/
  const relImageRe = /!\[([^\]]*)\]\((\.\.\/[^)]+\.(png|jpg|jpeg|gif|webp|svg))\)/gi;
  let relMatch;
  while ((relMatch = relImageRe.exec(content)) !== null) {
    const imgPath = relMatch[2];
    const imgName = path.basename(imgPath);
    errors++;
    console.log(`  ERROR ${relPath}: relative image path "${imgPath}" may not resolve in Astro`);
    if (FIX_MODE) {
      // Copy image to public/images/ if source exists
      const resolvedSrc = path.resolve(path.dirname(filePath), imgPath);
      try {
        await stat(resolvedSrc);
        const asset = assetContext(filePath);
        const targetPath = path.join(asset.dir, imgName);
        await mkdir(asset.dir, { recursive: true });
        await copyFile(resolvedSrc, targetPath);
        const targetUrl = `${asset.linkPrefix}/${imgName}`;
        newContent = newContent.replace(imgPath, targetUrl);
        fixed++;
        console.log(`  FIXED → copied to ${targetPath}, path updated to ${targetUrl}`);
      } catch {
        console.log(`        → source not found at ${resolvedSrc}, manual fix needed`);
      }
    } else {
      console.log(`        → fix: move image to ${assetContext(filePath).dir}/`);
    }
  }

  // 5. Site-root image paths must resolve under public images.
  const siteRootImageRe = /!\[[^\]]*\]\((\/[^)\s]+(?:\.(?:png|jpg|jpeg|gif|webp|svg)))\)/gi;
  let siteRootMatch;
  while ((siteRootMatch = siteRootImageRe.exec(content)) !== null) {
    const imageUrl = decodeUrlPath(siteRootMatch[1]);
    const resolved = resolveSiteRootImage(imageUrl);
    if (!resolved) continue;
    if (privateFile) {
      warnings++;
      console.log(`  WARN  ${relPath}: private markdown references public image URL "${imageUrl}"`);
      continue;
    }
    try {
      await stat(resolved);
    } catch {
      errors++;
      console.log(`  ERROR ${relPath}: image "${imageUrl}" does not exist at ${resolved}`);
    }
  }

  // 6. Write fixed content
  if (FIX_MODE && newContent !== content) {
    await writeFile(filePath, newContent, 'utf-8');
  }
}

async function main() {
  console.log(`\nLinting markdown files in ${POSTS_DIR} and ${PRIVATE_POSTS_DIR}...`);
  if (FIX_MODE) console.log('Mode: --fix (auto-fixing enabled)\n');
  else console.log('Mode: check only (use --fix to auto-fix)\n');

  const files = [
    ...(await getFiles(POSTS_DIR)),
    ...(await getFiles(PRIVATE_POSTS_DIR)),
  ];
  for (const file of files) {
    await lintFile(file);
  }

  console.log(`\nDone. ${files.length} files scanned.`);
  console.log(`  ${errors} errors, ${warnings} warnings${FIX_MODE ? `, ${fixed} fixed` : ''}`);
  if (errors > 0 && !FIX_MODE) {
    console.log('\nRun with --fix to auto-fix some issues.');
    process.exit(1);
  }
}

main();
