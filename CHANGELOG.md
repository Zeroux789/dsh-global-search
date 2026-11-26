# Changelog

## 0.1.1 — first public release

首个公开发布版本。

**Scope / 检索范围**

- Sessions (archived included), workspace files, resources (memories / skills / scheduled tasks / workspaces / plugins), and config items (plugin config rows + settings page text). / 会话（含归档）、工作区文件、资源（记忆 / 技能 / 定时任务 / 工作区 / 插件）、配置项（插件配置行 + 设置页文案）。
- CJK-tolerant substring index built on the official read APIs; the shipped FTS5 index is untouched. / 基于官方读取 API 的自建子串索引，官方 FTS5 索引不动。

**UI**

- Five-group segmented control with hit counts; card layout per group with a group-coloured glyph. / 五段分组控件带命中数；分组卡片 + 分组色图标。
- Filters: workspace, time (presets + month calendar range), archived, hit location, file type. Filters only narrow sessions and files. / 筛选：工作区、时间（预设 + 月历区间）、归档、命中位置、文件类型；只作用于会话与文件。
- Session hits jump to the conversation and highlight matches without touching the chat DOM. / 点会话结果直接跳转并用 CSS Custom Highlight API 标出命中处。
- Detail pane for files (preview, reveal in file manager, related sessions) and for resources/config. / 文件详情（预览、在文件管理器中打开、相关会话）与资源/配置详情。
- Bilingual UI (中文 / English). / 中英双语界面。

**Performance**

- Four search sources run concurrently; query string capped at 256 characters. / 四路检索并发；查询串上限 256 字符。
- File content scan slices the matching line by offsets and skips lowercasing for CJK-only queries (372 KB file: 1.335 ms → 0.004 ms). / 文件内容扫描按偏移切行，纯中文查询跳过小写复制（372 KB 文件：1.335 ms → 0.004 ms）。
- Resource catalog pre-lowercases its fields and expires every 30 s. / 资源目录预计算小写字段，30 秒过期重建。

**Fixes worth naming**

- Stale detail requests can no longer overwrite a newer one. / 详情请求乱序返回不会再覆盖新结果。
- The find bar's retry timer is cleared when a new find starts. / 新的查找开始时会清掉旧的重试定时器。
- The plugin binds no keyboard shortcut (`Ctrl/Cmd + K` belongs to the harness). / 插件不占用快捷键（`Ctrl/Cmd + K` 属于宿主）。
