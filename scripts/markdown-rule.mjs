import fs from 'node:fs';
import path from 'node:path';

function toCamelCase(key) {
  return key.replace(/_([a-z])/g, (_, char) => char.toUpperCase());
}

function parseValue(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const body = trimmed.slice(1, -1).trim();
    if (!body) return [];
    return body
      .split(',')
      .map((item) => item.trim().replace(/^"|"$/g, ''));
  }
  return trimmed.replace(/^"|"$/g, '');
}

function parseToml(content) {
  const data = {};
  let section = '';

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[([A-Za-z0-9_-]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1];
      data[section] = data[section] ?? {};
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (keyMatch && section) {
      data[section][toCamelCase(keyMatch[1])] = parseValue(keyMatch[2]);
    }
  }

  return data;
}

function requireString(data, section, key) {
  const value = data[section]?.[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`md-rule.toml missing ${section}.${key}`);
  }
  return value;
}

export function readMarkdownRule(root = process.cwd()) {
  const data = parseToml(fs.readFileSync(path.resolve(root, 'md-rule.toml'), 'utf-8'));
  const legacyUrlPrefixes = data.assets?.legacyUrlPrefixes;

  return {
    content: {
      publicRoot: requireString(data, 'content', 'publicRoot'),
      privateRoot: requireString(data, 'content', 'privateRoot'),
    },
    assets: {
      publicRoot: requireString(data, 'assets', 'publicRoot'),
      privateRoot: requireString(data, 'assets', 'privateRoot'),
      publicUrlPrefix: requireString(data, 'assets', 'publicUrlPrefix'),
      legacyUrlPrefixes: Array.isArray(legacyUrlPrefixes) ? legacyUrlPrefixes : [],
    },
    identity: {
      strategy: requireString(data, 'identity', 'strategy'),
      grammar: requireString(data, 'identity', 'grammar'),
    },
  };
}

export function resolveRulePath(root, relativePath) {
  return path.resolve(root, relativePath);
}
