# Changelog

## 0.2.0 — per-occurrence search, in-chat navigation and DSH-aligned UI

Second public release. Session search grows from opening a session with a best-effort DOM highlight into full-session occurrence counts, exact per-occurrence navigation and an editable in-chat find bar; the search surface is restyled to DSH's own controls.

第二个公开发布版本。会话搜索从「打开会话后尽量高亮」升级为全量计数、逐处跳转与对话内可编辑查找；搜索界面也按 DSH 官方控件重新调整。

**Highlights / 主要新能力**

- Session results open a paginated context page: 40 numbered occurrences per page with selectable pages, speaker, time and nearby text. Counts are non-overlapping whole-message occurrences (five repeats count five); titles are excluded. / 点会话结果先进入分页的上下文页：每页 40 处并可选题页，显示角色、时间与相邻上下文；按整条消息不重叠计数（出现五次算五处），标题不计入。
- Clicking a chat excerpt jumps to that exact repeat: DSH `ISession.loadThrough(seq)` loads missing history by event seq, the CSS Custom Highlight API marks occurrences, and the selected one smooth-scrolls to the centre (instant with reduced motion). / 点正文片段跳到这一处重复命中：按事件序号调用 `ISession.loadThrough(seq)` 补齐历史，用 CSS Custom Highlight API 高亮并平滑滚动到视野中央（减少动态效果时直接定位）。
- A floating find bar appears only in the matching main conversation: edit the keyword with the magnifier, press Enter or click again to refresh with the same filters and keep the current position where possible, and cycle occurrences chronologically with the arrows. / 浮动查找条只在对应的主对话显示：放大镜可改关键词，Enter 或再次点击按相同筛选刷新并尽量保留当前位置，上下箭头按时间顺序循环。
- Folded, unrendered or unreachable targets fall back to a highlighted source excerpt with bounded waits (about 4.5 s for history and rendering, up to 1.5 s more for the excerpt). Original pre-compaction messages stay searchable; model-only replacement copies are not counted twice. / 折叠、未渲染或无法定位的目标会回退为带高亮的原文片段，等待有上限（历史与渲染约 4.5 秒，读取原文最多再 1.5 秒）。压缩前的原始消息仍可搜索，模型上下文的替换副本不重复计数。
- Archived sessions are preview-only by default. Long excerpts expand and collapse in place, text is selectable, each chat match has its own **Restore and jump** action, and title-only hits offer **Restore and open**. Only those actions change archive state. / 归档会话默认只读预览：长片段可原地展开 / 收起、文字可选中复制；每处正文命中都有独立的「取消归档并跳转」，仅标题命中提供「取消归档并打开」。只有这些按钮会改变归档状态。
- Tool calls, tool results, task lists and turn status are counted separately from chat and shown as read-only, copyable previews that never open or restore a session. / 工具调用、工具结果、任务清单与轮次状态和正文分开计数，只提供可选中复制的只读预览，不会打开或取消归档会话。

**Search, ranking and files / 搜索、排序与文件**

- Session titles and settings-page copy are searchable. Multi-term queries require every term in one searchable field or file body; literal phrases rank first, otherwise qualifying messages count and highlight the first term. / 会话标题与设置页文案可搜。空格分开的词需在同一搜索字段或同一文件正文中全部出现；完整短语优先，否则包含所有词的消息按首词计数和高亮。
- Each group starts with up to 12 items and Load more adds up to 40 at a time; snapshots expire after three minutes. Refreshes keep already loaded pages, results and the current selection instead of blanking the list. / 每组先展示最多 12 条，可继续加载，每次最多 40 条；结果快照三分钟过期。刷新时保留已加载的分页、结果与当前选择，不再把列表清空。
- Index v5 caches complete user and assistant text; other records are capped at 4,000 per session and tool results at 900 characters in global search, with exact counts on detail pages. / 索引 v5 缓存完整的用户与助手正文；全局检索每个会话最多收录 4000 条其他记录，工具结果仅收录前 900 字符，二级页显示准确次数。
- "Today" follows the local calendar day. The filter row is right-aligned directly below the search field. / 「今天」按本地日历日计算；筛选列位于搜索框正下方并靠右对齐。
- File details show the related-session total with the top five listed, count filename occurrences separately in chat and tools & other, match case-insensitively regardless of directory and prefer jumping to chat. Tool-only references open the read-only preview and Back returns to the file details. / 文件详情显示相关会话总数并最多列出前 5 个；正文与工具等记录里的文件名次数分开统计，匹配不区分大小写和目录，优先定位正文；只有工具等记录命中时进入只读预览，返回时回到文件详情。
- File and settings card accents swap: files now use amber and settings use teal; group glyphs and selection bars follow. / 文件与配置分组的强调色对调：文件改为琥珀色，配置改为青色；分组图标与选中竖条同步调整。

**UI and interaction / 界面与交互**

- The search page adopts DSH's visual system: 8 / 12 / 16 px radius scale, 0.5 px hairlines taken from DSH border tokens, flat outlined controls without drop shadows, 32 px standard / 28 px compact buttons, weight 500, a 36 px search field, 20 px / 28 px page title and the 960 px content column. / 搜索页对齐 DSH 官方视觉体系：8 / 12 / 16 px 圆角档、引用 DSH 边框 token 的 0.5 px 细线、无投影的扁平描边控件、32 px 标准 / 28 px 紧凑按钮、500 字重、36 px 搜索框、20 px / 28 px 页面标题与 960 px 内容列。
- The Back button is compact (28 px, 8 px radius, 14 px icon) and framed. It uses DSH theme colour through `--dsw-alias-state-business-primary` and the official `chevron-left-outline` icon path inlined from `@deepseek-ai/dsh-client-ui-primitives` (MIT, Copyright (c) 2026 DeepSeek), so installed copies do not depend on a local DSH installation path. / 返回按钮改为紧凑的描边样式（28 px 高、8 px 圆角、14 px 图标），颜色取 DSH 主题色 `--dsw-alias-state-business-primary`；图标内联自官方包 `@deepseek-ai/dsh-client-ui-primitives`（MIT，Copyright (c) 2026 DeepSeek）的 `chevron-left-outline`，安装后的插件不依赖本机 DSH 安装路径。
- Pointer clicks on the top tabs or filter options no longer pull focus into the search box (so it stops lighting up); keyboard activation still hands focus back so arrows and Enter keep driving the results. / 鼠标点顶部标签或筛选选项不再把焦点拉回搜索框（搜索框不再因此点亮）；键盘激活仍交还焦点，方向键与回车可继续操作结果。
- Back / Esc step back through details, then clear the query while staying in search. History chips are smaller, Back stays pinned above results and filters, and superseded detail or find requests can no longer overwrite newer state. / 「返回」/ Esc 逐级退回详情，再清空关键词并留在搜索页；历史标签更紧凑，返回按钮固定在结果与筛选上方；过期的详情或查找请求不会再覆盖新状态。

**Upgrade notes / 升级说明**

- The first launch rebuilds the derived index as v5. The cache under `DSH_HOME/cache/dsh-global-search/` is safe to delete. / 首次启动会重建 v5 派生索引；`DSH_HOME/cache/dsh-global-search/` 下的缓存可随时删除。
- Install this version with `github:Zeroux789/dsh-global-search#v0.2.0` and restart DSH. / 使用 `github:Zeroux789/dsh-global-search#v0.2.0` 安装后重启 DSH。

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
