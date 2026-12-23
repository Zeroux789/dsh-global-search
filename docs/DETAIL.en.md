# Global search

A sidebar entry that opens the search page in the main area.

> `Ctrl/Cmd + K` is the harness' own workspace-search shortcut; this plugin does **not** bind it and ships no shortcut window.

## What it searches

| Group | Content | Source |
|---|---|---|
| Sessions | User and assistant text, tool calls and tool results from every session, **archived sessions included** | Official `ctx.sessionQuery` read APIs feeding a plugin-owned derived index |
| Files | File names and file contents inside every registered workspace (files ≤ 384 KB; dependency and build directories skipped) | Direct workspace scan |
| Resources | Memories (frontmatter plus body), skills (name/description/source), scheduled tasks (title/prompt/schedule), workspaces (name/path), and **plugins** (name, description, README text) | `DSH_HOME/memory/**/*.md` + `ctx.skills` / `ctx.schedule` / `ctx.workspaceRegistry` / `ctx.configEditor` |
| Config | (1) Plugin config keys and their current values; (2) each Client settings page's title and description; (3) the option text inside those pages, with the English counterpart | `ctx.configEditor` plus the `ctx.locale.register` dictionaries compiled into Client bundles |

A plugin row is split by *what matched*: its identity and docs land in Resources, its config keys and values land in Config.

## Why the shipped FTS5 index is not used

`@deepseek-ai/dsh-session-query-sqlite` tokenizes with FTS5 `unicode61`, which folds a whole run of CJK ideographs into ONE token. `全局搜索会话内容` is therefore a single indexed term and a query for `会话` never matches; the package documents token matching, not substring matching.

This plugin uses only the official read APIs (`listSessions`, `readSession`, `readTitleSnapshots`) and matches the extracted documents as literals, so Chinese queries work. The shipped `session-query-sqlite` row stays at `openAt: never` and is left untouched.

## Where the settings page text comes from

Settings pages are rendered by Client plugins and have no Host-side enumeration API; the shipped Client packages also keep only manifest metadata in `locale/*.json`, while the real UI dictionary is compiled into `lib/client.js` and registered at runtime through `ctx.locale.register(NS, { zh, en, … })`.

The plugin therefore:

1. walks the local `node_modules` roots (the profile's and the installation's), finds packages declaring `dsh.client`, and keeps the bundles that register a `settings.*` slot;
2. slices the `zh` / `en` dictionary object literals out of the bundle and pairs them by key, using Chinese as the title and English as the counterpart.

Packages that contribute one row to the General page ship a dictionary dominated by notices, so only option-shaped labels (≤ 20 characters, no sentence punctuation) are kept; packages that own a whole settings page keep their full text.

This happens in the background right after the plugin loads (about 1–2 s) and is not cached.

**Limitation**: opening a config hit shows package / namespace / key / both languages inside the panel; it does not navigate to that page, because the Client exposes no settings navigation API.

## Using it

- Search includes session titles. Space-separated terms must appear together in one searchable field or file body. Exact phrases get priority.
- Each group starts with up to 12 items. Select a group and use Load more for up to 40 further matches at a time. After three minutes or a new search, loading more refreshes the results.
- Archived sessions open in a read-only preview. Only **Restore and jump** or **Restore and open** changes their archive status. Common secret fields are masked in plugin configuration. File contents and chat messages may still contain sensitive text.

- **Top-left global icon list** (the row that holds Plugins and Scheduled tasks): the icon opens the search page in the main area. The **Back** button stays visible above the scrolling list, next to the result counts or detail title. Hover to see the destination. The `×` inside the search field only clears the keywords.
- Re-entering the page keeps the last keywords, tab, results, and scroll position.

> A sidebar global-icon button always runs `selectPanel(its id)`, so every icon **must** register a `main` panel or `selectPanel` throws. That part is a host rule.

### Opening a session

Open a result to see 40 numbered excerpts per page. Select a page or click a chat excerpt in an active session to jump to that exact occurrence.

Archived excerpts are selectable text. Use **Show more context** or **Show less** to read longer excerpts in place. Each chat match has its own **Restore and jump** button. Title-only matches offer **Restore and open**.

Tools & other shows read-only excerpts with the record type, time and highlighted text. Select text to copy it. Viewing a preview leaves the conversation closed and preserves its archive status. Related sessions in file details prefer chat matches. A tool-only reference opens a preview, with Back returning to file details.

### Resources

Four kinds of DSH-local object: the things you know exist but cannot quite name.

| Kind | Source | Opening it |
|---|---|---|
| Memory | `DSH_HOME/memory/<scope>/*.md`, frontmatter name/description/type plus the body | Detail inside the panel |
| Skill | `ctx.skills.list()`, across dsh / claude / codex providers | Detail inside the panel (source, provider, path) |
| Scheduled task | `ctx.schedule.catalog()`: title, prompt, schedule, status | Switches to the Scheduled tasks panel |
| Workspace | `ctx.workspaceRegistry.list()` | Calls `openWorkspace` and switches to it |
| Plugin | The plugin row's title, description, and README | Jumps to the plugin page when `pluginNavigation` exists, otherwise a detail view |

The resource catalog is built once at startup and **expires every 30 seconds**: memories are written by other Sessions while this plugin runs, so without a TTL new ones would never appear. `/sync` forces a rebuild immediately.

### Filters

Above the results: the group segments (**All / Sessions / Files / Resources / Config**, with counts). Below the search field, aligned to the right: the filter row.

| Control | Options | Effect |
|---|---|---|
| Workspace: (all / one) | All workspaces or one | Keeps only Sessions and files under that workspace (by session `cwd` prefix) |
| Time: (all / preset / range) | Any time / Today / 7 / 30 / 180 days, plus a month calendar for a range | Sessions filter by the matched event's time, files by modification time |
| Archived: (all / active / archived) | Three states | Filters by the workspace-scoped archive set; shown on the All and Sessions tabs |
| More filters | Hit location (any / mine / assistant / tool), file type (any / code / docs / config) | Event type and file extension buckets |

Button labels always read `Label: value`, e.g. `Workspace: All`, `Time: Today`, `Time: Nov 20 – Nov 25`. Picking a range takes **two clicks** (start, then end); while only the start is set, hovering previews the span. The start and end dates use white text on blue. A lighter tint marks the days in between.

Filters only narrow Sessions and files, therefore the filter row is hidden entirely on the Resources and Config tabs, and on All a single active filter leaves only the Sessions and files cards. On the Sessions tab the results are split into one card per workspace.

### Interaction

- Type to search (220 ms debounce); `↑` `↓` to move, `Enter` to open, `Tab` to cycle All / Sessions / Files / Resources / Config.
- In details, **Back** or `Esc` returns to the previous level. In results, both clear the query and focus the search field, just like **Clear**. The tab, filters and recent searches stay intact. **Back** disappears when the query is empty.
- The search page fills the main area on its own, so the sidebar and every other control stay usable.
- An empty query shows recent searches (12 entries in local storage, each removable, or clear all).
- Re-entering the page restores the last keywords, tab, results, and scroll position.

### After opening a session

Counts represent non-overlapping occurrences in message text. Repeats count separately. Titles are excluded. The find bar keeps the selected ordinal and filters from the context page.

- The bar appears only in the matching main chat view. The magnifier searches user and assistant text in the current conversation.
- Press Enter or click the magnifier again to search. Escape cancels editing. The arrows scroll smoothly unless reduced motion is enabled.
- The arrows cycle in chronological order. Missing history loads through `ISession.loadThrough(seq)`. The plugin highlights the matching message or shows an excerpt if it cannot locate rendered text.
- Title-only hits open without the bar. The bar keeps the full query. Each message counts and highlights the full phrase when present. Otherwise, a message must contain all terms and the first term determines the matches.
- Click the magnifier and press Enter without editing the query to refresh with the same filters and keep the selected occurrence when possible. A new query searches all chat messages in the session.
- Original messages remain searchable after compaction. Model-only replacement copies are excluded. Folded targets fall back to excerpts immediately. Navigation allows about 4.5 seconds for binding, history and rendering, plus up to 1.5 seconds for the excerpt.
- The context page reads a fresh session snapshot. Short messages include nearby text within the selected filters.

## Index and cache

The first launch builds the session index in the background (the panel footer shows progress) and writes it to `DSH_HOME/cache/dsh-global-search/`. Later launches read the cache and rebuild only changed sessions: persisted sessions are keyed by their `sessionPersistence` revision, live sessions refresh periodically.

The index is derived data: deleting the cache directory is safe and regenerates it.

## Known limitations

- Index v5 caches full user and assistant text locally. Other records are limited to 4,000 per session and tool results to 900 characters in global search. The detail page counts complete records.
- File content search has a 1.6 s soft deadline and a depth cap; very large trees may be truncated (the panel says so).
- A config hit shows its detail inside the page; it does not navigate the Settings page for you.
- The HTTP routes accept loopback callers only and require the plugin's own marker header.
