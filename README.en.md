# dsh-global-search

**English** · [中文](README.md)

![version](https://img.shields.io/badge/version-0.1.1-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![check](https://github.com/Zeroux789/dsh-global-search/actions/workflows/check.yml/badge.svg)
![platform](https://img.shields.io/badge/platform-DeepSeek%20Harness%20%C2%B7%20Web-lightgrey)

Global search for DeepSeek Harness. One sidebar entry, one search surface over **sessions, files, resources, and config items** — with working Chinese (CJK) queries and no model calls at search time.

<!-- Screenshot: drop it in docs/images/ and uncomment
![UI](docs/images/overview.png)
-->

## Why

The shipped session index uses FTS5's `unicode61` tokenizer, which folds a whole run of CJK ideographs into **one token**. `全局搜索会话内容` is indexed as a single term, so a query for `会话` never matches.

This plugin uses only the official **read APIs** (`listSessions` / `readSession` / `readTitleSnapshots`) and builds its own derived index, matching literal substrings so Chinese queries work. The shipped `session-query-sqlite` row stays at `openAt: never` — nothing is enabled or reconfigured.

It also collects the things you know exist but cannot quite name — memories, skills, scheduled tasks, workspaces, plugins, config items — into the same surface.

## What it searches

| Group | Content | Source |
|---|---|---|
| Sessions | User messages, assistant replies, tool calls and tool results; **archived sessions included** | Official `ctx.sessionQuery` + a plugin-owned index |
| Files | Names and contents inside every registered workspace (≤ 384 KB per file; dependencies and build dirs skipped) | Direct workspace scan |
| Resources | Memories (frontmatter + body), skills, scheduled tasks, workspaces, **plugins** (name/description/README) | `DSH_HOME/memory/**` + `ctx.skills` / `ctx.schedule` / `ctx.workspaceRegistry` / `ctx.configEditor` |
| Config | Plugin config keys and current values; settings page titles, descriptions and option text (both languages) | `ctx.configEditor` + the `ctx.locale.register` dictionaries compiled into Client bundles |

A plugin row is split by *what matched*: its identity and docs belong to Resources, its config keys belong to Config.

## Features

- **Five groups**: All / Sessions / Files / Resources / Config, each with a hit count
- **Filters** (Sessions and files only): workspace, time (presets or a calendar range), archived, hit location, file type
- **Browse occurrences** with speaker, timestamp and nearby text. Select a chat excerpt to jump to the highlighted occurrence. Tool records have a separate count and a read-only preview with selectable text.
- **Resources are actionable**: a workspace switches to it, a scheduled task opens the task panel, a plugin opens its page
- **Bilingual**: UI copy follows the DSH language setting (中文 / English)
- **No model calls**: local substring matching, latency varies with workspace size

## Install

The profile directory is `dsh-home/profiles/<profile>` (on Windows the default is `C:\Users\<you>\.dsh\profiles\desktop`).

### Local link (development)

```bash
git clone https://github.com/Zeroux789/dsh-global-search.git
cd <profile directory>
pnpm add link:<cloned path>
```

### Straight from GitHub

```bash
cd <profile directory>
pnpm add github:Zeroux789/dsh-global-search#v0.1.1
```

Either way, add the package name to that directory's `package.json`:

```json
"dsh": { "profile": { "bundles": ["dsh-global-search"] } }
```

Restart DSH. The icon shows up in the top-left icon rail, next to Plugins and Scheduled tasks.

## Usage

- Search includes session titles. Space-separated terms must appear together in one searchable field or file body. Exact phrases get priority.
- Each group starts with up to 12 items. Select a group and use Load more for up to 40 further matches at a time. After three minutes or a new search, loading more refreshes the results.
- Archived sessions open in a read-only preview. Only **Restore and jump** or **Restore and open** changes their archive status. Common secret fields are masked in plugin configuration. File contents and chat messages may still contain sensitive text.

| Action | Effect |
|---|---|
| Click the sidebar icon | Opens the search page in the main area |
| Type | Searches after a 220 ms debounce |
| `↑` `↓` | Move the selection |
| `Enter` | Open the selected result |
| `Tab` | Cycle through the five groups |
| `Esc` | Go back one level in details or clear the query and stay on the search page |

This plugin **binds no keyboard shortcut**; `Ctrl/Cmd + K` is the harness' own workspace search.

## Architecture

```
lib/index.js           Host: routes + orchestration (four searches in parallel)
lib/session-index.js   Derived session index (CJK-tolerant, archived included)
lib/file-search.js     Workspace file scan (deadline + size caps)
lib/catalog.js         Plugin/config catalog (Loader rows + settings page text)
lib/client-settings.js Extracts settings dictionaries from Client bundles
lib/resources.js       Memories / skills / schedules / workspaces / plugins
lib/text.js            Pure helpers: parsing, scoring, snippets, ranges
lib/client.js          Client: search page, filters, detail pane, find bar
```

- Host and Client talk over the plugin's own HTTP routes (`/api/dsh-global-search/*`), loopback-only and gated by a marker header. typert `@Remote` is not used because a link-installed plugin cannot import official packages.
- The session index is cached under `DSH_HOME/cache/dsh-global-search/`. It is derived data — delete it and it rebuilds.

## Known limitations

- Index v4 caches full user and assistant text locally. Other records are limited to 4,000 per session and tool results to 900 characters in global search. The detail page counts complete records.
- File search has a 1.6 s soft deadline and a directory depth cap; very large trees may be truncated (the UI says so).
- File search only covers **registered workspaces** — not the whole disk, and not the harness' own data directory.
- A config hit shows its detail inside the page; it does not navigate the Settings page for you, because the Client exposes no settings navigation API.

More detail: [`docs/DETAIL.en.md`](docs/DETAIL.en.md).

## License

[MIT](LICENSE)
