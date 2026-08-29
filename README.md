# Tony's Blog

A technical blog built with Astro, featuring Vim-style keyboard navigation, full-text search, dark/light theming, and rich Markdown support.

**Live site:** https://vanillacake369.github.io

---

## Features

- **Vim keyboard layer** — navigate and search without touching the mouse
- **Pagefind full-text search** — fast, offline-capable search indexed at build time
- **Fuzzy finder** — VS Code-style `Ctrl+K` file/post finder
- **Dark/light theme** — persisted via `localStorage`, togglable by keyboard
- **Rich Markdown** — GFM, footnotes, math (KaTeX), Mermaid diagrams, code copy buttons
- **Table of contents** — auto-generated for every post
- **Related posts** — tag-based recommendations
- **Comments** — Giscus (GitHub Discussions-backed)
- **Page translation** — Google Website Translator widget for reader-side translation
- **RSS feed + sitemap** — auto-generated at build time
- **SEO** — structured Open Graph + canonical meta tags

---

## Tech Stack

| Layer      | Technology                                 |
| ---------- | ------------------------------------------ |
| Framework  | [Astro](https://astro.build) v6.3.1        |
| Language   | TypeScript (strict)                        |
| Testing    | Vitest v4 + happy-dom                      |
| Search     | Pagefind v1.5                              |
| Math       | remark-math + rehype-katex                 |
| Markdown   | remark-gfm, remark-footnotes, @astrojs/mdx |
| Fonts      | Pretendard, JetBrains Mono                 |
| Comments   | Giscus                                     |
| Deployment | Cloudflare Pages / GitHub Pages            |
| Node       | >= 22.12.0                                 |

---

## Architecture

The source tree follows a clean, layered architecture:

```
src/
├── domain/          # Pure domain models (Post, Theme, Calendar, types)
├── components/      # Astro UI components
├── layouts/         # Page layout wrappers
├── pages/           # File-based routes (Astro pages)
├── content/         # Content Collections
│   ├── posts/       # Blog posts (.md / .mdx)
│   └── pages/       # Static pages (.md / .mdx)
├── vim/             # Vim keyboard layer (TypeScript modules)
│   ├── keyboard-controller.ts
│   ├── vim-search.ts
│   ├── fuzzy-finder.ts
│   ├── which-key.ts
│   └── types.ts
├── styles/
│   ├── global.css
│   ├── vim-ui.css
│   └── themes/      # dark.css, light.css
├── config.ts        # Site-wide configuration (SSOT)
└── content.config.ts # Zod collection schemas
```

Data flows strictly downward: `domain` has no imports from other layers; `components` and `pages` sit at the top and compose everything.

---

## Quick Start

```bash
git clone https://github.com/vanillacake369/tonys-blog
cd tonys-blog
npm install

npm run dev       # Start dev server at http://localhost:4321
npm run build     # Production build (Astro + Pagefind index)
npm run preview   # Preview the production build locally
npm test          # Run unit tests
```

---

## Writing Posts

### Create a post

Add a `.md` or `.mdx` file under `src/content/posts/public/`:

```
src/content/posts/public/2026-01-01-my-new-post.md
src/content/posts/public/Series Name/01-2026-01-01-my-new-series-post.md
```

### Required frontmatter

```yaml
---
title: "My Post Title"
description: "A short description shown in listings and SEO meta."
date: 2026-05-13
tags: [astro, typescript]
category: engineering
lang: ko # 'ko' or 'en'
---
```

Full frontmatter schema (defined in `src/content.config.ts`):

| Field         | Type             | Required | Default           |
| ------------- | ---------------- | -------- | ----------------- |
| `title`       | string           | yes      | —                 |
| `description` | string           | yes      | —                 |
| `date`        | date             | yes      | —                 |
| `updatedDate` | date             | no       | —                 |
| `tags`        | string[]         | no       | `[]`              |
| `category`    | string           | no       | `"uncategorized"` |
| `lang`        | `"ko"` \| `"en"` | no       | `"ko"`            |
| `heroImage`   | string (path)    | no       | —                 |

### Obsidian workflow

Symlink your Obsidian vault's public posts folder into `src/content/posts/public/`, or copy files manually. Keep private posts under `src/content/posts/private/`. After copying, run the markdown linter to fix image paths:

```bash
npm run lint:md:fix
```

### Neovim Markdown image workflow

이 저장소는 Neovim의 context-aware Markdown asset resolver를 기준으로 새 이미지 경로를 관리한다. 명시적 정책은 `md-rule.toml`에 있으며, Neovim은 이 파일을 구조 자동 감지보다 우선한다.

새로 붙여넣는 이미지는 Markdown 파일의 collection-relative identity를 asset directory identity로 사용한다. frontmatter `slug`나 `title`은 이미지 디렉터리 결정에 사용하지 않는다.

```text
Markdown:
src/content/posts/public/example.md

Image file:
public/images/posts/example/image-name.png

Markdown link:
/images/posts/example/image-name.png
```

Private Markdown:

```text
Markdown:
src/content/posts/private/example.private.md

Image file:
private-images/posts/example.private/image-name.png
```

기존 importer가 만든 `/images/velog/...`, `/images/notion/...`, `/images/rust-docs/...` 경로는 migration하지 않는다. 새 paste/open workflow만 `/images/posts/...` 규칙을 사용한다.

Neovim 사용:

```text
Markdown 이미지 붙여넣기:
- <leader>p: clipboard 이미지를 현재 글의 asset directory에 저장하고 링크 삽입

이미지 열기:
- gf: cursor 아래 로컬 이미지 또는 파일 열기
- gd: LSP definition 전용으로 유지

Markdown 렌더링:
- <leader>mr: 현재 buffer inline rendering toggle
- <leader>mP: Astro dev server preview URL 열기

TOC:
- <leader>mo: heading outline 열기
- <leader>mT: 현재 문서 본문 TOC 생성 또는 갱신
```

plain Markdown 파일은 이 블로그 정책을 사용하지 않는다. repo-local config가 없는 일반 Markdown에서는 이미지가 해당 문서 옆의 `./assets/{file-stem}/` 아래에 저장되고, Markdown에는 문서 상대 경로가 삽입된다.

---

## Keyboard Shortcuts

Vim-style shortcuts are active on every page. Shortcuts are disabled when an input element is focused.

### Global

| Key      | Action                                   |
| -------- | ---------------------------------------- |
| `/`      | In-page search (Pagefind)                |
| `Ctrl+K` | Open fuzzy finder (files / posts)        |
| `Ctrl+/` | Show / hide keyboard shortcut cheatsheet |
| `G`      | Jump to bottom of page                   |

### `g` prefix (press `g`, then the second key within 2 s)

| Sequence | Action              |
| -------- | ------------------- |
| `g g`    | Jump to top of page |
| `g h`    | Go to Home          |
| `g t`    | Go to Tags          |
| `g a`    | Go to About         |

### Heading navigation

| Key | Action                   |
| --- | ------------------------ |
| `}` | Jump to next heading     |
| `{` | Jump to previous heading |

### `Ctrl+K` leader sequences

| Sequence          | Action                    |
| ----------------- | ------------------------- |
| `Ctrl+K` then `f` | Find files (fuzzy finder) |
| `Ctrl+K` then `g` | Grep content              |
| `Ctrl+K` then `t` | Toggle dark/light theme   |

On the first visit, an onboarding cheatsheet is displayed automatically for 5 seconds.

---

## Configuration

### Site identity — `src/config.ts`

This is the single source of truth for all site-wide metadata. Edit this file to change the site title, author, or social links:

```ts
export const SITE_CONFIG = {
  title: "Tony's Blog",
  description: "A blog about software engineering, systems, and ideas.",
  author: "vanillacake369",
  email: "lonelynight1026@gmail.com",
  github: "https://github.com/vanillacake369",
  linkedin: "https://www.linkedin.com/in/vanillacake369/",
  site: "https://vanillacake369.github.io",
} as const;
```

### Build config — `astro.config.mjs`

Astro integrations, Markdown plugins (math, GFM, footnotes), and output settings live here.

### Theming — `src/styles/themes/`

CSS custom-property themes. `dark.css` and `light.css` are swapped by setting `data-theme` on `<html>`. The active theme is stored in `localStorage`.

### Comments — `src/components/Comments.astro`

utterances is pre-configured. To point it at your own repository, update the `repo` attribute inside that component.

---

## Available Scripts

| Script                    | Description                                      |
| ------------------------- | ------------------------------------------------ |
| `npm run dev`             | Start Astro dev server at `localhost:4321`       |
| `npm run build`           | Build for production and generate Pagefind index |
| `npm run preview`         | Serve the `dist/` folder locally                 |
| `npm test`                | Run unit tests (Vitest, single run)              |
| `npm run test:watch`      | Run tests in watch mode                          |
| `npm run test:coverage`   | Run tests with coverage report                   |
| `npm run lint:md`         | Check Markdown files for issues                  |
| `npm run lint:md:fix`     | Auto-fix Markdown issues (e.g. image paths)      |
| `npm run optimize-images` | Compress and resize images in `assets/`          |

---

## Deployment

### Cloudflare Pages

A GitHub Actions workflow at `.github/workflows/deploy.yml` builds and deploys to Cloudflare Pages on every push to `main`.

### GitHub Pages

A second workflow at `.github/workflows/deploy-gh-pages.yml` deploys to GitHub Pages.

### Manual

```bash
npm run build
# Upload the ./dist directory to any static host.
```

---

## Blog Importer (Notion + Velog)

A Go TUI tool to migrate posts from Notion and Velog into this blog.

```bash
cd tools/blog-importer
go run .
```

### Setup

Create a `.env` file at the project root with your credentials:

```env
notion_access_token = ntn_your_token_here
velog_cookie = access_token=your_jwt_here
```

- **Notion**: The target database must be shared with your integration (Connections → Add)
- **Velog**: Public API works without auth; cookie enables private post access

### Features

- TUI with multi-select (space to toggle, `a` for all, enter to import)
- Notion → Markdown conversion (headings, code, tables, images, toggles, **sub-pages**)
- Images auto-downloaded to `public/images/notion/` (self-hosted, no external dependencies)
- Velog posts imported as-is (already Markdown)
- Astro-compatible frontmatter auto-generated

### Output

Imported posts are saved to `src/content/posts/public/` with proper frontmatter. Images land in `public/images/notion/`.

---

## License

MIT
