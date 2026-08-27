import fs from 'node:fs';
import path from 'node:path';

interface MarkdownRule {
  content: {
    publicRoot: string;
    privateRoot: string;
  };
  assets: {
    publicRoot: string;
    privateRoot: string;
    publicUrlPrefix: string;
    legacyUrlPrefixes: string[];
  };
  identity: {
    strategy: string;
    grammar: string;
  };
}

function toCamelCase(key: string): string {
  return key.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());
}

function parseValue(value: string): string | string[] {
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

function parseToml(content: string): Record<string, Record<string, string | string[]>> {
  const data: Record<string, Record<string, string | string[]>> = {};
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

function requireString(
  data: Record<string, Record<string, string | string[]>>,
  section: string,
  key: string,
): string {
  const value = data[section]?.[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`md-rule.toml missing ${section}.${key}`);
  }
  return value;
}

function readMarkdownRule(): MarkdownRule {
  const file = path.resolve(process.cwd(), 'md-rule.toml');
  const data = parseToml(fs.readFileSync(file, 'utf-8'));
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
      legacyUrlPrefixes: Array.isArray(legacyUrlPrefixes)
        ? legacyUrlPrefixes
        : [],
    },
    identity: {
      strategy: requireString(data, 'identity', 'strategy'),
      grammar: requireString(data, 'identity', 'grammar'),
    },
  };
}

export const MARKDOWN_RULE = readMarkdownRule();
