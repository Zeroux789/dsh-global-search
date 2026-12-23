# dsh-global-search

[English](README.en.md) · **中文**

![version](https://img.shields.io/badge/version-0.1.1-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![check](https://github.com/Zeroux789/dsh-global-search/actions/workflows/check.yml/badge.svg)
![platform](https://img.shields.io/badge/platform-DeepSeek%20Harness%20%C2%B7%20Web-lightgrey)

DeepSeek Harness 的全局搜索插件。侧边栏常驻一个入口，一个搜索面覆盖**会话、文件、资源、配置项**；中文查询可用，全程不调用模型。

<!-- 截图：把界面截图放到 docs/images/ 后取消下面这行注释
![界面](docs/images/overview.png)
-->

## 为什么需要它

DSH 自带的会话索引基于 FTS5 的 `unicode61` 分词器，它把一整串中日韩字符当成**一个 token**——「全局搜索会话内容」被索引成一个词条，所以搜「会话」永远匹配不到。

本插件只使用官方**读取 API**（`listSessions` / `readSession` / `readTitleSnapshots`），建立自己的派生索引，按**字面子串**匹配，中文查询才成立。官方 `session-query-sqlite` 行保持 `openAt: never`，不启用、不改配置。

同时，DSH 里还有很多「我知道有这么个东西，但记不清叫什么」的本地对象——记忆、技能、定时任务、工作区、插件、配置项。它们原本散落在各个页面，现在被收进同一个搜索面。

## 搜索范围

| 分组 | 内容 | 来源 |
|---|---|---|
| 会话 | 用户消息、助手回复、工具调用、工具结果；**已归档会话同样可搜索** | 官方 `ctx.sessionQuery` + 插件自建索引 |
| 文件 | 已注册工作区内的文件名与文件内容（单文件 ≤ 384 KB，跳过依赖与构建目录） | 直接扫描工作区 |
| 资源 | 记忆（含正文）、技能、定时任务、工作区、**插件**（名称/说明/README） | `DSH_HOME/memory/**` + `ctx.skills` / `ctx.schedule` / `ctx.workspaceRegistry` / `ctx.configEditor` |
| 配置 | 插件行的**配置键与当前值**；设置页的标题、说明与选项文案（中英对照） | `ctx.configEditor` + 客户端 bundle 里的 `ctx.locale.register` 词典 |

插件按「命中的是对象还是配置」拆分：名字/说明/文档算资源，配置键值算配置。

## 功能

- **五段分组**：全部 / 会话 / 文件 / 资源 / 配置，带命中数
- **筛选**（只作用于会话与文件）：工作区、时间（预设或月历区间）、归档、命中位置、文件类型
- **逐处查看会话匹配**：正文和工具记录分开统计。点击正文片段可跳转并高亮对应位置。工具记录仅在二级页预览，可选中复制。
- **资源直达**：点工作区就切过去，点定时任务就打开任务面板，点插件就跳到插件页
- **双语**：界面文案跟随 DSH 的语言设置（中文 / English）
- **零模型调用**：纯本地子串匹配，耗时随工作区大小变化

## 安装

profile 目录指 `dsh-home/profiles/<profile>`（Windows 默认 `C:\Users\<你>\.dsh\profiles\desktop`）。

### 本地 link（开发用）

```bash
git clone https://github.com/Zeroux789/dsh-global-search.git
cd <profile 目录>
pnpm add link:<刚 clone 的路径>
```

### GitHub 直装

```bash
cd <profile 目录>
pnpm add github:Zeroux789/dsh-global-search#v0.1.1
```

两种方式都需要再编辑该目录的 `package.json`，把包名加进 bundles：

```json
"dsh": { "profile": { "bundles": ["dsh-global-search"] } }
```

然后重启 DSH。搜索图标会出现在左上角图标栏（与「插件」「自动化任务」同级）。

## 使用

- 搜索覆盖会话标题。空格分开的词需要在同一搜索字段或同一文件正文中全部出现，完整短语优先。按消息来源筛选时只匹配正文。
- 每组先展示最多 12 条，切到相应分类后可点「加载更多」，每次最多增加 40 条。超过三分钟或发起新搜索后，继续加载会刷新结果。
- 归档会话默认只读预览。只有点击「取消归档并跳转」或「取消归档并打开」才会更改状态。配置项中的常见密钥字段会隐藏，文件和聊天正文仍可能含有敏感信息。

| 操作 | 效果 |
|---|---|
| 点侧边栏图标 | 在主区域打开搜索页 |
| 输入 | 220 ms 防抖后自动搜索 |
| `↑` `↓` | 上下选择结果 |
| `Enter` | 打开选中结果 |
| `Tab` | 在五个分组间切换 |
| `Esc` | 在详情页返回上一级，在结果页清空关键词并留在搜索页 |

本插件**不占用任何快捷键**；`Ctrl/Cmd + K` 是 DSH 自带的工作区搜索。

## 架构

```
lib/index.js          Host：路由 + 编排（并发跑四路检索）
lib/session-index.js  会话派生索引（CJK 友好，含归档）
lib/file-search.js    工作区文件扫描（有截止时间与体积上限）
lib/catalog.js        插件/配置目录（Loader 行 + 设置页文案）
lib/client-settings.js 从客户端 bundle 抽取设置页词典
lib/resources.js      记忆/技能/任务/工作区/插件
lib/text.js           纯函数：分词、打分、片段、高亮范围
lib/client.js         Client：搜索页、筛选、详情、查找条
```

- Host 与 Client 通过插件自己的 HTTP 路由通信（`/api/dsh-global-search/*`），仅接受回环请求并校验标记请求头，不用 typert `@Remote`（link 安装的插件无法 import 官方包）。
- 会话索引缓存在 `DSH_HOME/cache/dsh-global-search/`，派生数据，可随时删除重建。

## 已知限制

- 首次升级会重建本地 v5 索引，缓存完整用户和助手正文。全局检索每个会话最多收录 4000 条工具等其他记录，工具结果仅收录前 900 字符。截断时工具记录的准确次数在二级页显示。
- 文件搜索有 1.6 秒软截止与目录深度上限，超大仓库结果可能被截断（界面会提示）。
- 文件搜索只覆盖**已注册工作区**，不扫描整盘或 DSH 自己的数据目录。
- 配置项结果只在页面内展示详情，不会替你跳转到设置页——客户端没有对外的设置导航 API。

更多细节见 [`docs/DETAIL.md`](docs/DETAIL.md)。

## 许可

[MIT](LICENSE)
