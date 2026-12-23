window.__ModuleLoader__.load({
  id: 'dsh-global-search',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React

    const ROUTE = '/api/dsh-global-search'
    const HEADERS = { 'content-type': 'application/json', 'x-dsh-global-search': '1' }
    const PANEL_ID = 'global-search'
    const HISTORY_KEY = 'dsh-global-search:history'
    const DEBOUNCE_MS = 220
    const REFRESH_AFTER_MS = 60_000
    const HISTORY_MAX = 12
    const TABS = ['all', 'sessions', 'files', 'resources', 'settings']
    const EMPTY_FILTERS = { workspaceId: undefined, time: 'all', from: undefined, to: undefined, archived: 'all', hit: 'all', kind: 'all' }

    /** Filters only narrow Sessions and files, so other groups ignore them. */
    function filtersActive(filters) {
      return filters.workspaceId !== undefined
        || filters.time !== 'all'
        || filters.from !== undefined
        || filters.archived !== 'all'
        || filters.hit !== 'all'
        || filters.kind !== 'all'
    }
    /** Where floating surfaces sit before the conversation header is measured. */
    const ANCHOR_FALLBACK = { top: 128, right: 20 }
    /**
     * Distance from the header utilities' bottom edge down to the top of the
     * message column (the View tab row sits in between). The harness chrome is
     * a fixed stack, so a constant keeps the bar inside the content area
     * instead of over the tab row.
     */
    const CONTENT_TOP_GAP = 100

    const COPY = {
      zh: {
        lang: 'zh',
        title: '全局搜索',
        panelLabel: '全局搜索',
        placeholder: '搜索会话、文件、资源与配置…',
        tabs: { all: '全部', sessions: '会话', files: '文件', resources: '资源', settings: '配置' },
        groupSessions: '会话',
        groupFiles: '文件',
        groupResources: '资源',
        groupSettings: '配置',
        groupPlugins: '插件文档',
        resourceKind: { memory: '记忆', skill: '技能', schedule: '定时任务', workspace: '工作区', plugin: '插件' },
        openWorkspace: '切换到此工作区',
        openSchedulePanel: '打开任务面板',
        scheduleEvery: (seconds) => `每 ${seconds} 秒`,
        scheduleAt: (iso) => `于 ${iso}`,
        scheduleAfter: (seconds) => `延后 ${seconds} 秒`,
        resourceSource: '来源',
        resourceStatus: '状态',
        resourcePath: '路径',
        resourceBody: '内容',
        typeLabel: '类型',
        emptyPrompt: '输入关键词开始搜索',
        emptyHint: '会话（含归档）· 工作区文件 · 记忆/技能/任务/工作区/插件 · 配置项',
        noResults: '没有找到匹配结果',
        noResultsHint: '试试更短的关键词，或只保留一个词',
        searching: '搜索中…',
        indexing: '正在建立会话索引',
        indexReady: (count) => `已索引 ${count} 个会话`,
        indexHint: (done, total) => `索引中 ${done}/${total}`,
        archived: '已归档',
        archivedHint: '点击预览，保留归档状态',
        restore: '取消归档并打开',
        preview: '归档预览',
        titleMatch: '会话标题匹配',
        chatHits: n => `正文 ${n} 处`,
        otherHits: n => n == null ? '工具等' : `工具等 ${n} 处`,
        jump: '跳到这里',
        toolPreview: '仅预览',
        toolKinds: { 'tool/call': '工具调用', 'tool/result': '工具结果', 'todo/write': '任务清单', 'turn/end': '轮次状态', 'user/message': '上下文' },
        otherRecord: '其他记录',
        previewHint: '可选中并复制预览文字',
        detailKeys: 'Esc 返回',
        prevPage: '上一页', nextPage: '下一页', prevMonth: '上个月', nextMonth: '下个月',
        restoreJump: '取消归档并跳转',
        contextPage: '匹配页码',
        moreRows: (shown, total) => `加载更多（已显示 ${shown} / ${total}）`,
        showGroup: (name, total) => `查看全部${name}（${total}）`,
        fileHint: '输入至少两个字符以搜索文件',
        back: '返回',
        backSearch: '清空关键词，返回搜索首页', backResults: '返回搜索结果', backFile: '返回文件详情',
        expandContext: '展开上下文', collapseContext: '收起上下文', restoring: '正在取消归档…',
        close: '关闭',
        clear: '清空',
        copy: '复制',
        lines: (line) => `第 ${line} 行`,
        configFields: '配置项',
        configCount: (count) => `${count} 项配置`,
        settingLabel: '设置页文案',
        englishLabel: '英文文案',
        noFields: '该插件没有可配置字段',
        pluginDocs: '插件说明',
        truncated: '仅显示部分文件结果，请缩小工作区或文件类型范围',
        keyboardHint: '↑↓ 选择 · ↵ 打开 · Tab 切换 · Esc 清空搜索',
        idleKeys: 'Tab 切换分组',
        loading: '读取中…',
        recent: '最近搜索',
        clearHistory: '清空历史',
        noHistory: '还没有搜索历史',
        removeHistory: '移除此条',
        findPrev: '上一个',
        findNext: '下一个',
        findClose: '关闭查找',
        findNone: '会话中没有匹配',
        findError: '读取失败，请重新搜索',
        findExcerpt: '未能在聊天中定位，显示原文',
        findEdit: '在当前对话中查找',
        findSubmit: '查找（Enter）',
        findCancel: '取消编辑（Esc）',
        findLoading: '定位中…',
        openFailed: '无法打开该会话',
        restoreFailed: '取消归档失败',
        restoredButClosed: '已取消归档，未能打开会话',
        reveal: '在文件管理器中打开',
        revealFailed: '无法打开文件管理器',
        relatedSessions: '提到该文件的会话',
        relatedCount: (shown, total) => total > shown ? `共 ${total} 个 · 显示前 ${shown} 个` : `共 ${total} 个`,
        relatedHint: name => `按文件名“${name}”在正文和工具等记录中的出现次数统计，不区分目录。`,
        noRelated: '没有找到提到该文件的会话',
        openPluginPage: '打开插件页',
        settingsNoJump: '设置页没有开放的跳转接口，这里只展示文案',
        filters: {
          workspace: '工作区',
          valueAll: '全部',
          colon: '：',
          time: '时间',
          archived: '归档',
          hit: '命中',
          kind: '类型',
          clear: '清除筛选',
          allWorkspaces: '全部工作区',
          timeAll: '全部时间',
          timeToday: '今天',
          timeWeek: '近 7 天',
          timeMonth: '近 30 天',
          timeHalf: '近 180 天',
          calendarWeek: ['一', '二', '三', '四', '五', '六', '日'],
          calendarTitle: (year, month) => `${year}年${month}月`,
          calendarDay: (date) => `${date.getMonth() + 1}月${date.getDate()}日`,
          archivedAll: '全部',
          archivedNo: '未归档',
          archivedYes: '已归档',
          hitAll: '全部',
          hitUser: '我发的',
          hitAssistant: '助手回复',
          hitTool: '工具输出',
          kindAll: '全部',
          kindCode: '代码',
          kindDoc: '文档',
          kindConfig: '配置',
          more: '更多筛选',
          statusIdle: '输入关键词开始搜索',
          statusHits: (sessions, files, resources, settings) => `会话 ${sessions} · 文件 ${files} · 资源 ${resources} · 配置 ${settings}`,
          indexed: (count) => `已索引 ${count} 个会话`,
        },
      },
      en: {
        lang: 'en',
        title: 'Global search',
        panelLabel: 'Global search',
        placeholder: 'Search sessions, files, resources, config…',
        tabs: { all: 'All', sessions: 'Sessions', files: 'Files', resources: 'Resources', settings: 'Config' },
        groupSessions: 'Sessions',
        groupFiles: 'Files',
        groupResources: 'Resources',
        groupSettings: 'Config',
        groupPlugins: 'Plugin docs',
        resourceKind: { memory: 'Memory', skill: 'Skill', schedule: 'Schedule', workspace: 'Workspace', plugin: 'Plugin' },
        openWorkspace: 'Switch to this workspace',
        openSchedulePanel: 'Open schedules',
        scheduleEvery: (seconds) => `every ${seconds}s`,
        scheduleAt: (iso) => `at ${iso}`,
        scheduleAfter: (seconds) => `in ${seconds}s`,
        resourceSource: 'Source',
        resourceStatus: 'Status',
        resourcePath: 'Path',
        resourceBody: 'Content',
        typeLabel: 'Type',
        emptyPrompt: 'Type to search',
        emptyHint: 'Sessions (archived included) · workspace files · memories/skills/tasks/workspaces/plugins · config',
        noResults: 'No matches',
        noResultsHint: 'Try a shorter or single keyword',
        searching: 'Searching…',
        indexing: 'Building the session index',
        indexReady: (count) => `${count} sessions indexed`,
        indexHint: (done, total) => `Indexing ${done}/${total}`,
        archived: 'Archived',
        archivedHint: 'Preview without restoring',
        restore: 'Restore and open',
        preview: 'Archive preview',
        titleMatch: 'Session title match',
        chatHits: n => `Chat · ${n}`,
        otherHits: n => n == null ? 'Tools & other' : `Tools & other · ${n}`,
        jump: 'Jump here',
        toolPreview: 'Preview only',
        toolKinds: { 'tool/call': 'Tool call', 'tool/result': 'Tool result', 'todo/write': 'Tasks', 'turn/end': 'Turn status', 'user/message': 'Context' },
        otherRecord: 'Other event',
        previewHint: 'Select preview text to copy it',
        detailKeys: 'Esc to go back',
        prevPage: 'Previous page', nextPage: 'Next page', prevMonth: 'Previous month', nextMonth: 'Next month',
        restoreJump: 'Restore and jump',
        contextPage: 'Match page',
        moreRows: (shown, total) => `Load more (${shown} of ${total})`,
        showGroup: (name, total) => `View all · ${name} (${total})`,
        fileHint: 'Type at least two characters to search files',
        back: 'Back',
        backSearch: 'Clear the search and show recent searches', backResults: 'Back to results', backFile: 'Back to file details',
        expandContext: 'Show more context', collapseContext: 'Show less', restoring: 'Restoring…',
        close: 'Close',
        clear: 'Clear',
        copy: 'Copy',
        lines: (line) => `line ${line}`,
        configFields: 'Config',
        configCount: (count) => `${count} fields`,
        settingLabel: 'Settings page text',
        englishLabel: 'English text',
        noFields: 'No configurable fields',
        pluginDocs: 'Plugin docs',
        truncated: 'Partial file results. Narrow the workspace or file type.',
        keyboardHint: '↑↓ select · ↵ open · Tab switch · Esc clear search',
        idleKeys: 'Tab to switch groups',
        loading: 'Loading…',
        recent: 'Recent searches',
        clearHistory: 'Clear history',
        noHistory: 'No search history yet',
        removeHistory: 'Remove this entry',
        findPrev: 'Previous',
        findNext: 'Next',
        findClose: 'Close find',
        findNone: 'No matches in this session',
        findError: 'Could not load. Search again.',
        findExcerpt: 'Showing source excerpt',
        findEdit: 'Find in this conversation',
        findSubmit: 'Find (Enter)',
        findCancel: 'Cancel editing (Esc)',
        findLoading: 'Locating…',
        openFailed: 'Could not open the session',
        restoreFailed: 'Could not restore the session',
        restoredButClosed: 'Session restored but could not be opened',
        reveal: 'Show in file manager',
        revealFailed: 'Could not open the file manager',
        relatedSessions: 'Sessions that mention this file',
        relatedCount: (shown, total) => total > shown ? `Showing top ${shown} of ${total}` : `${total} total`,
        relatedHint: name => `Counts occurrences of “${name}” in chat and tool records across directories.`,
        noRelated: 'No session mentions this file',
        openPluginPage: 'Open plugin page',
        settingsNoJump: 'Settings pages expose no navigation API; the text is shown here only',
        filters: {
          workspace: 'Workspace',
          valueAll: 'Any',
          colon: ': ',
          time: 'Time',
          archived: 'Archive',
          hit: 'Match',
          kind: 'Kind',
          clear: 'Clear filters',
          allWorkspaces: 'All workspaces',
          timeAll: 'Any time',
          timeToday: 'Today',
          timeWeek: 'Last 7 days',
          timeMonth: 'Last 30 days',
          timeHalf: 'Last 180 days',
          calendarWeek: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
          calendarTitle: (year, month) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1]} ${year}`,
          calendarDay: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
          archivedAll: 'Any',
          archivedNo: 'Active',
          archivedYes: 'Archived',
          hitAll: 'Any',
          hitUser: 'Mine',
          hitAssistant: 'Assistant',
          hitTool: 'Tool output',
          kindAll: 'Any',
          kindCode: 'Code',
          kindDoc: 'Docs',
          kindConfig: 'Config',
          more: 'More filters',
          statusIdle: 'Type to search',
          statusHits: (sessions, files, resources, settings) => `Sessions ${sessions} · Files ${files} · Resources ${resources} · Config ${settings}`,
          indexed: (count) => `${count} sessions indexed`,
        },
      },
    }

    /** Resolve the active locale without assuming the service is injected. */
    function resolveLocaleId(ctx) {
      for (const read of [
        () => ctx.get?.('locale')?.getSnapshot?.()?.active,
        () => ctx.get?.('locale')?.getLocale?.()?.active,
        () => ctx.locale?.getSnapshot?.()?.active,
        () => ctx.locale?.getLocale?.()?.active,
      ]) {
        try {
          const id = read()
          if (typeof id === 'string' && id.length > 0) return id
        } catch {
          // Try the next source.
        }
      }
      try {
        const lang = document.documentElement?.lang
        if (typeof lang === 'string' && lang.length > 0) return lang
      } catch {
        // No document language.
      }
      try {
        const nav = globalThis.navigator?.language
        if (typeof nav === 'string' && nav.length > 0) return nav
      } catch {
        // No navigator.
      }
      return 'en'
    }

    function copyOf(ctx) {
      const active = String(resolveLocaleId(ctx)).toLowerCase()
      return active.startsWith('zh') ? COPY.zh : COPY.en
    }

    function readJSON(key, fallback) {
      try {
        const raw = globalThis.localStorage?.getItem(key)
        if (typeof raw !== 'string' || raw.length === 0) return fallback
        const parsed = JSON.parse(raw)
        return parsed ?? fallback
      } catch {
        return fallback
      }
    }

    function writeJSON(key, value) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(value))
      } catch {
        // Private mode or a full quota: history is a convenience, not state.
      }
    }

    function loadHistory() {
      const value = readJSON(HISTORY_KEY, [])
      if (!Array.isArray(value)) return []
      return value.filter(entry => typeof entry === 'string' && entry.trim().length > 0).slice(0, HISTORY_MAX)
    }

    // ---------- shared state ----------

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      const emit = () => {
        for (const listener of listeners) listener()
      }
      return {
        get: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        set: (patch) => {
          state = { ...state, ...patch }
          emit()
        },
        patch: (fn) => {
          state = { ...state, ...fn(state) }
          emit()
        },
      }
    }

    const store = createStore({
      surface: 'closed',
      query: '',
      tab: 'all',
      payload: undefined,
      payloadAt: 0,
      pending: false,
      error: undefined,
      cursor: 0,
      detail: undefined,
      notice: undefined,
      anchor: ANCHOR_FALLBACK,
      filters: { workspaceId: undefined, time: 'all', from: undefined, to: undefined, archived: 'all', hit: 'all', kind: 'all' },
      history: loadHistory(),
      find: { active: false, query: '', index: 0, total: 0, note: '' },
    })

    function useStore() {
      const [snapshot, setSnapshot] = useState(store.get())
      useLayoutEffect(() => {
        const unsubscribe = store.subscribe(() => setSnapshot(store.get()))
        setSnapshot(store.get())
        return unsubscribe
      }, [])
      return snapshot
    }

    // ---------- services ----------

    /** Services may be missing from `ctx` without injection; read both ways. */
    function serviceOf(ctx, name) {
      try {
        const direct = ctx?.get?.(name)
        if (direct !== undefined && direct !== null) return direct
      } catch {
        // Fall through to the property.
      }
      try {
        return ctx?.[name]
      } catch {
        return undefined
      }
    }

    function layoutService(ctx) {
      return serviceOf(ctx, 'layout')
    }

    function workspaceService(ctx) {
      return serviceOf(ctx, 'uiWorkspace')
    }

    // ---------- search engine (one owner for both surfaces) ----------

    const engine = { timer: undefined, requestId: 0, detailId: 0 }
    const TIME_WINDOWS = { week: 7 * 86_400_000, month: 30 * 86_400_000, half: 180 * 86_400_000 }

    /** Translate the client filter row into the Host request shape. */
    function hostFilters(filters) {
      const out = {}
      if (filters.workspaceId !== undefined && filters.workspaceId !== null) out.workspaceId = filters.workspaceId
      if (filters.from !== undefined || filters.time === 'today') {
        // A calendar range narrows Sessions and files to those days inclusive.
        const start = new Date(filters.from ?? Date.now())
        out.sinceMs = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime()
        if (filters.to !== undefined || filters.from === undefined) {
          const end = filters.from === undefined ? start : new Date(filters.to)
          out.untilMs = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).getTime() - 1
        }
      } else if (filters.time !== 'all' && TIME_WINDOWS[filters.time] !== undefined) {
        out.sinceMs = Date.now() - TIME_WINDOWS[filters.time]
      }
      if (filters.archived !== 'all') out.archived = filters.archived
      if (filters.hit !== 'all') out.eventTypes = [filters.hit]
      if (filters.kind !== 'all') out.fileKinds = [filters.kind]
      return out
    }

    function pushHistory(query) {
      const text = query.trim()
      if (text.length === 0) return
      const history = store.get().history
      const last = history[0]
      let next
      if (last !== undefined && (text.startsWith(last) || last.startsWith(text))) {
        // Typing forward or deleting back replaces one entry instead of
        // recording every intermediate prefix.
        const winner = text.length >= last.length ? text : last
        next = [winner, ...history.slice(1)].slice(0, HISTORY_MAX)
      } else {
        next = [text, ...history.filter(entry => entry !== text)].slice(0, HISTORY_MAX)
      }
      writeJSON(HISTORY_KEY, next)
      store.set({ history: next })
    }

    function removeHistory(query) {
      const next = store.get().history.filter(entry => entry !== query)
      writeJSON(HISTORY_KEY, next)
      store.set({ history: next })
    }

    function clearHistory() {
      writeJSON(HISTORY_KEY, [])
      store.set({ history: [] })
    }

    function cancelSearch() {
      clearTimeout(engine.timer)
      clearTimeout(engine.refresh)
      engine.controller?.abort()
      engine.updating = undefined
      engine.requestId++
    }

    function leaveDetail() {
      engine.detailId++
      store.set({ detail: store.get().detail?.parent })
      void refreshIfReady()
    }

    function switchTab(tab) {
      const { payload, query } = store.get()
      engine.detailId++
      store.set({ tab, cursor: 0, detail: undefined })
      if (query.trim() && payload?.scope !== 'all' && payload?.scope !== tab) void runSearch(query)
      else void refreshIfReady()
    }

    // Keep a single snapshot owner. A page request must use the snapshot
    // published by an in-flight refresh, not its superseded predecessor.
    async function refreshResults(query, more) {
      if (engine.updating) return engine.updating
      const task = runSearch(query, { refresh: true, more })
      engine.updating = task
      try {
        await task
      } finally {
        if (engine.updating === task) engine.updating = undefined
      }
    }

    function refreshIfReady() {
      const { surface, query, payload, detail, tab, index, paging } = store.get()
      if (surface === 'closed' || detail || paging || !query.trim()) return
      if (index?.phase === 'ready' && ['sessions', 'all'].includes(tab)
        && ['loading', 'syncing'].includes(payload?.status?.phase)) return refreshResults(query)
    }

    function resultKey(item) {
      if (item.kind === 'session') return item.sessionId
      if (item.kind === 'file') return item.path
      return item.id
    }

    function restoredCursor(state, payload) {
      const { tab, filters, cursor } = state
      const rows = data => flatten(groupItems(data, tab, filtersActive(filters)))
      const selected = rows(state.payload)[cursor]?.item
      const next = rows(payload)
      const key = selected && resultKey(selected)
      if (key !== undefined) {
        // A vanished row leaves no selection. Enter must never open its replacement.
        return next.findIndex(({ item }) => item.kind === selected.kind && resultKey(item) === key)
      }
      return Math.min(cursor, Math.max(0, next.length - 1))
    }

    async function loadMore(group) {
      const id = engine.requestId
      if (engine.updating) await engine.updating
      if (id !== engine.requestId) return
      const { payload, query, paging } = store.get()
      if (!payload?.snapshot || paging) return
      const offset = payload[group].length
      if (offset >= payload.totals?.[group]) return
      store.set({ paging: true })
      try {
        const response = await fetch(`${ROUTE}/query`, {
          method: 'POST', headers: HEADERS,
          body: JSON.stringify({ snapshot: payload.snapshot, group, offset }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const result = await response.json()
        const current = store.get()
        if (engine.requestId !== id || current.payload?.snapshot !== payload.snapshot) return
        if (result.expired) return await refreshResults(query, group)
        const next = { ...current.payload, [group]: [...current.payload[group], ...result.rows] }
        store.set({ payload: next, cursor: restoredCursor(current, next) })
      } catch (error) {
        if (engine.requestId === id) store.set({ notice: String(error.message ?? error) })
      } finally {
        if (engine.requestId === id) {
          store.set({ paging: false })
          await refreshIfReady()
        }
      }
    }

    async function runSearch(query, { refresh = false, more } = {}) {
      cancelSearch()
      const state = store.get()
      // Re-query the same snapshot in the background when indexing finishes.
      // The visible rows and keyboard selection stay live until the replacement arrives.
      const previous = refresh && state.query === query ? state.payload : undefined
      const scope = previous?.scope ?? state.tab
      const text = query.trim()
      if (text.length === 0) {
        store.set({ payload: undefined, payloadAt: 0, pending: false, error: undefined })
        return
      }
      engine.controller = new AbortController()
      const id = engine.requestId
      const filters = previous?.filters ?? hostFilters(state.filters)
      if (!previous) store.set({ pending: true, payload: undefined, cursor: 0, paging: false, error: undefined })
      try {
        const response = await fetch(`${ROUTE}/query`, {
          method: 'POST',
          signal: engine.controller.signal,
          headers: HEADERS,
          body: JSON.stringify({
            query: text,
            kinds: scope === 'all' ? undefined : [scope],
            limit: 12,
            visible: previous && Object.fromEntries(TABS.slice(1).map(group => [group, previous[group]?.length ?? 0])),
            more,
            filters,
          }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const payload = await response.json()
        if (engine.requestId !== id) return
        const current = store.get()
        // A successful unarchive invalidates the search even if the request
        // ID stayed the same. Detail count updates keep the same snapshot.
        if (previous && (!current.payload || current.payload.snapshot !== previous.snapshot)) return
        payload.scope = scope
        payload.filters = filters
        const cursor = previous ? restoredCursor(current, payload) : 0
        store.set({ payload, cursor, index: payload.status, workspaces: payload.workspaces,
          payloadAt: Date.now(), pending: false, error: undefined })
        if (['loading', 'syncing'].includes(payload.status?.phase)) {
          engine.refresh = setTimeout(() => refreshIndex(id), 900)
        }
        if (!previous) pushHistory(text)
      } catch (failure) {
        if (engine.requestId !== id) return
        if (previous) {
          store.set({ notice: String(failure?.message ?? failure) })
          return
        }
        store.set({ pending: false, error: String(failure?.message ?? failure) })
      } finally {
        if (more && engine.requestId === id) store.set({ paging: false })
      }
    }

    function scheduleSearch(query) {
      if (engine.timer !== undefined) clearTimeout(engine.timer)
      engine.timer = setTimeout(() => {
        engine.timer = undefined
        void runSearch(query)
      }, DEBOUNCE_MS)
    }

    function setQuery(query) {
      // A new query always leaves the detail view: the results are the point.
      cancelSearch()
      engine.detailId++
      store.set({ query, detail: undefined, payload: undefined, cursor: 0, notice: undefined,
        error: undefined, pending: Boolean(query.trim()), paging: false })
      if (query.trim() && !engine.composing) scheduleSearch(query)
      if (!query.trim()) void refreshIndex(engine.requestId)
    }

    async function refreshIndex(id) {
      if (id !== engine.requestId || store.get().surface === 'closed') return
      try {
        const response = await fetch(`${ROUTE}/status`, { headers: HEADERS })
        if (!response.ok) return
        const { index, workspaces } = await response.json()
        if (id !== engine.requestId || !index) return
        // A ready index and a still-syncing payload record deferred work.
        // Back, tab changes and the end of pagination all recheck it.
        store.set({ index, workspaces })
        if (index.phase === 'ready') return await refreshIfReady()
        if (['loading', 'syncing'].includes(index.phase)) {
          engine.refresh = setTimeout(() => refreshIndex(id), 900)
        }
      } catch { /* The next query will retry. */ }
    }

    function openSearch(surface) {
      stopFind()
      engine.composing = false
      store.set({ surface })
      const state = store.get()
      if (!state.query.trim()) void refreshIndex(engine.requestId)
      const stale = ['loading', 'syncing'].includes(state.payload?.status?.phase)
        || (state.payloadAt > 0 && Date.now() - state.payloadAt > REFRESH_AFTER_MS)
      if (state.query.trim().length > 0 && !state.paging && (state.payload === undefined || stale)) {
        void refreshResults(state.query)
      }
    }

    async function loadMatches(item, scope, page = 0, token) {
      const requestId = ++engine.detailId
      const { payload, query, detail } = store.get()
      const parent = item.previewOnly ? (detail?.parent ?? detail) : undefined
      const findText = (item.previewOnly ? item.findText : query.trim()).slice(0, 256)
      const findFilters = item.previewOnly ? { eventTypes: ['tool'], literal: true } : payload?.filters
      store.set({ detail: { loading: true, item, parent }, notice: undefined })
      try {
        const response = await fetch(`${ROUTE}/detail`, {
          method: 'POST', headers: HEADERS,
          body: JSON.stringify({ kind: 'session-matches', sessionId: item.sessionId,
            query: findText, filters: findFilters,
            includeContext: item.archived === true && !item.previewOnly,
            scope, page, token }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const result = await response.json()
        if (engine.detailId !== requestId) return
        if (!result.ok) throw new Error(result.error)
        const updated = { ...item, matches: result.totals.chat, otherMatches: result.totals.other, partialOther: false }
        store.patch(state => ({
          detail: { item: { ...updated, findText, findFilters }, result, parent },
          payload: parent ? state.payload : state.payload && { ...state.payload, sessions: state.payload.sessions.map(row =>
            row.sessionId === item.sessionId ? updated : row) },
        }))
      } catch (error) {
        if (engine.detailId === requestId) store.set({ detail: { item, parent, error: String(error.message ?? error) } })
      }
    }

    async function loadDetail(item) {
      // Clicking two results quickly can resolve out of order; only the newest
      // detail request may write the pane.
      engine.detailId += 1
      const requestId = engine.detailId
      const parent = item.kind === 'session' && store.get().detail?.item.kind === 'file'
        ? store.get().detail : undefined
      store.set({ detail: { loading: true, item, parent }, notice: undefined })
      try {
        const body = item.kind === 'file'
          ? { kind: 'file', path: item.path }
          : item.kind === 'session'
            ? { kind: 'session', sessionId: item.sessionId, seq: item.seq }
            : { kind: item.kind, id: item.id }
        const response = await fetch(`${ROUTE}/detail`, {
          method: 'POST',
          headers: HEADERS,
          body: JSON.stringify(body),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const result = await response.json()
        if (engine.detailId !== requestId) return
        store.set({ detail: { loading: false, item, parent, result } })
      } catch (failure) {
        if (engine.detailId !== requestId) return
        store.set({ detail: { loading: false, item, parent, error: String(failure?.message ?? failure) } })
      }
    }

    // The full-session index determines positions. DOM ranges are disposable
    // projections of a single position, never the source of the total.
    let finder
    let mountedSession
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    // Binding, history and rendering share one deadline. Reserve a separate
    // short window for the source excerpt when no reliable DOM target exists.
    const LOCATE_MS = 4500
    const EXCERPT_MS = 1500

    // DSH owns loadThrough and may finish it after a timeout or navigation.
    // Stop waiting without cancelling the session's shared history operation.
    async function waitForHistory(operation, deadline, signal) {
      let timer, cancel
      const interrupted = new Promise(resolve => {
        cancel = () => resolve(false)
        timer = setTimeout(cancel, Math.max(0, deadline - Date.now()))
        signal?.addEventListener('abort', cancel, { once: true })
      })
      try {
        return await Promise.race([Promise.resolve(operation).then(() => true), interrupted])
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
      }
    }

    async function readFind(f, kind, extra = {}) {
      const response = await fetch(ROUTE + '/detail', {
        method: 'POST', headers: HEADERS, signal: f.controller.signal,
        body: JSON.stringify({ kind, sessionId: f.id, query: f.query, ...extra }),
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const result = await response.json()
      if (!result.ok) throw new Error(result.error)
      return result
    }

    function paintFind(ranges = [], current) {
      const registry = globalThis.CSS?.highlights
      if (!registry) return
      registry.delete('dgs-find')
      registry.delete('dgs-find-current')
      if (!current || !globalThis.Highlight) return
      const all = new globalThis.Highlight()
      for (const range of ranges) all.add(range)
      registry.set('dgs-find', all)
      const selected = new globalThis.Highlight(current)
      selected.priority = 1
      registry.set('dgs-find-current', selected)
    }

    function syncFindBar(f, note = '', excerpt) {
      if (finder !== f) return
      store.set({ find: {
        active: true, sessionId: f.id, query: f.query, note, excerpt,
        index: f.total ? f.index + 1 : 0, total: f.total,
      } })
    }

    function stopFind() {
      if (!finder) return
      finder.controller.abort()
      finder = undefined
      paintFind()
      store.set({ find: { active: false } })
    }

    function setPositions(f, rows, preferredSeq, occurrence = 0) {
      f.rows = rows.map(row => ({ ...row }))
      f.index = 0
      f.total = 0
      for (const row of f.rows) {
        row.start = f.total
        if (row.seq === preferredSeq) f.index = row.start + Math.max(0, Math.min(row.count - 1, occurrence))
        f.total += row.count
      }
      void locate(f)
    }

    async function startFind(ctx, item, query) {
      stopFind()
      query = query?.trim().replace(/\s+/g, ' ')
      if (!query) return
      const f = {
        ctx, id: item.sessionId, query, filters: item.findFilters, controller: new AbortController(),
        total: 0, index: 0, request: 0, t: copyOf(ctx),
      }
      finder = f
      syncFindBar(f, f.t.findLoading)
      try {
        if (item.positions) {
          setPositions(f, item.positions, item.seq, item.occurrence)
          return
        }
        const { chat } = await readFind(f, 'session-find', { filters: f.filters })
        if (finder !== f) return
        setPositions(f, chat, item.seq, item.occurrence)
      } catch {
        syncFindBar(f, f.t.findError)
      }
    }

    function stepFind(delta) {
      const f = finder
      if (!f?.total) return
      f.index = (f.index + delta + f.total) % f.total
      void locate(f)
    }

    function searchCurrentSession(sessionId, value) {
      const query = value.trim().replace(/\s+/g, ' ')
      if (!query || !finder || finder.id !== sessionId || mountedSession !== sessionId || !mainFlow()) return false
      // Refreshing preserves the filtered scope and occurrence. An edited
      // query starts a new search across this conversation's chat messages.
      const item = { sessionId }
      if (query.toLowerCase() === finder.query.toLowerCase()) {
        item.findFilters = finder.filters
        const row = finder.rows?.findLast(r => r.start <= finder.index)
        if (row) {
          item.seq = row.seq
          item.occurrence = finder.index - row.start
        }
      }
      void startFind(finder.ctx, item, query)
      return true
    }

    // DSH 0.3.0-rc.4: a pending single-page load may make loadThrough
    // return immediately. Wait for that owner, then verify actual coverage.
    async function ensureLoaded(binding, seq, active, deadline = Date.now() + LOCATE_MS, signal) {
      const session = binding.session
      const base = () => binding.eventSource?.getSnapshot()?.entries?.[0]?.event?.seq
      const pending = () => active() && Date.now() < deadline
      for (let attempt = 0; attempt < 3 && pending(); attempt++) {
        const state = session.getSnapshot()
        if (state.openState !== 'open') return false
        if (base() <= seq || !state.hasMore) return true
        if (state.historyLoadStatus === 'pendingConsumption') {
          session.consumeOlder?.()
          if (base() <= seq || !session.getSnapshot().hasMore) return true
        }
        if (session.getSnapshot().loadingOlder) {
          while (pending() && session.getSnapshot().loadingOlder) {
            if (base() <= seq) return true
            await wait(Math.min(60, Math.max(0, deadline - Date.now())))
          }
          continue
        }
        if (!pending()) return false
        const before = base()
        if (!await waitForHistory(session.loadThrough(seq), deadline, signal) || !pending()) return false
        const after = session.getSnapshot()
        if (base() <= seq || !after.hasMore) return true
        if (after.historyLoadStatus === 'error' || (!after.loadingOlder && base() === before)) return false
      }
      return false
    }

    function mainFlow() {
      const selector = '[data-slot="main.conversation"] [data-slot="conversation.view"] [data-chat-flow]'
      return [...document.querySelectorAll(selector)].find(el =>
        !el.closest('[data-sidebar-right-session],[data-step-process-body],[hidden],[inert],[aria-hidden="true"]')
        && el.getClientRects().length && el.checkVisibility?.({ visibilityProperty: true }) !== false)
    }

    // A settled assistant can keep its streaming anchor. Prefer the final
    // message sequence and skip tool wrappers entirely.
    function targetsFor(chat, rows) {
      const bySeq = new Map(rows.map(row => [row.seq, row]))
      const keys = new Map()
      for (const node of chat.nodes.values()) {
        if (node.kind === 'tool-call') continue
        const data = node.data
        const message = data?.finalNode?.seq ?? data?.seq ?? node.anchorSeq
        const hit = bySeq.get(message)
        if (hit) keys.set(String(node.key), [hit])
      }
      return keys
    }

    function rangesIn(element, query) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      const parts = []
      let text = ''
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement
        if (!node.nodeValue || parent?.closest('style,script,textarea,button,select,[hidden],[aria-hidden="true"],[data-turn-process-hidden]')) continue
        if (parent?.closest('[data-chat-node-key]') !== element) continue
        parts.push({ node, start: text.length })
        text += node.nodeValue
      }
      const ranges = []
      if (!text) return ranges
      // Match across inline markdown spans, preserving UTF-16 DOM offsets.
      const pattern = query.trim().split(/\s+/).map(term => term.replace(/[.*+?^\$\{\}()|[\]\\]/g, '\\$&')).join('\\s+')
      let i = 0
      for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
        const end = match.index + match[0].length
        while (parts[i + 1]?.start <= match.index) i++
        const range = document.createRange()
        range.setStart(parts[i].node, match.index - parts[i].start)
        while (parts[i + 1]?.start < end) i++
        range.setEnd(parts[i].node, end - parts[i].start)
        ranges.push(range)
      }
      return ranges
    }

    function matchScrollTop(scroller, range) {
      const rect = range.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      const top = scroller.scrollTop + rect.top + rect.height / 2 - view.top - scroller.clientHeight / 2
      return Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, top))
    }

    function centerMatch(root, range) {
      // A single smooth scroll to the range avoids an instant jump to its
      // enclosing block followed by a second correction on tall messages.
      const behavior = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
      for (let p = root.parentElement; p; p = p.parentElement) {
        if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue
        p.scrollTo({ top: matchScrollTop(p, range), behavior })
        return p
      }
      range.startContainer.parentElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior })
    }

    // A native prepend or a late layout pass can move the viewport after
    // scrollTo. Wait for motion to settle, then correct at most once. Never
    // compete with the reader's own scrolling or a newer find request.
    function verifyLanding(f, scroller, range, active) {
      if (!scroller || !document.addEventListener) return
      const signal = f.controller.signal
      const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown']
      let timer, previousTop, previousTarget
      let checks = 0
      const stop = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', stop)
        for (const type of inputs) document.removeEventListener(type, stop, true)
      }
      const check = () => {
        if (!active() || mountedSession !== f.id || !mainFlow()) return stop()
        if (!scroller.isConnected || !range.startContainer.isConnected || !range.getClientRects().length) {
          stop()
          void locate(f, true)
          return
        }
        const top = scroller.scrollTop
        const target = matchScrollTop(scroller, range)
        const settled = Math.abs(previousTop - top) < 2 && Math.abs(previousTarget - target) < 2
        if (settled && Math.abs(top - target) > Math.min(48, scroller.clientHeight / 8)) {
          stop()
          scroller.scrollTo({ top: target, behavior: 'instant' })
          return
        }
        if (++checks >= 8) return stop()
        previousTop = top
        previousTarget = target
        timer = setTimeout(check, 140)
      }
      signal.addEventListener('abort', stop, { once: true })
      for (const type of inputs) document.addEventListener(type, stop, { capture: true, passive: true })
      timer = setTimeout(check, 220)
    }

    async function locate(f, retry = false) {
      const request = ++f.request
      if (request > 1) {
        f.controller.abort()
        f.controller = new AbortController()
      }
      const controller = f.controller
      const deadline = Date.now() + LOCATE_MS
      const active = () => finder === f && request === f.request
      if (!retry) paintFind()
      if (!f.total) return syncFindBar(f, f.t.findNone)
      const row = f.rows.findLast(r => r.start <= f.index)
      const occurrence = f.index - row.start
      const needle = row.needle ?? f.query
      if (!retry) syncFindBar(f, f.t.findLoading)
      try {
        const sessions = serviceOf(f.ctx, 'sessions')
        const conversation = serviceOf(f.ctx, 'uiConversation')
        let binding
        for (let i = 0; i < 40 && active() && Date.now() < deadline; i++) {
          const candidate = sessions?.binding?.(f.id)
          const state = candidate?.session?.getSnapshot()
          if (state?.openState === 'error') break
          if (state?.openState === 'open' && mountedSession === f.id) {
            binding = candidate
            break
          }
          await wait(60)
        }
        if (!active()) return
        const before = binding?.eventSource?.getSnapshot()?.entries?.[0]?.event?.seq
        if (binding && await ensureLoaded(binding, row.seq, active, deadline, controller.signal) && active()) {
          const target = conversation.binding(binding).target('chat')
          // Publication, layout and the native scroll restoration run separately.
          for (let pass = 0; pass < 9 && active() && Date.now() < deadline; pass++) {
            const delay = pass ? 90 : (before > row.seq || request === 1) ? 120 : 0
            if (delay) await wait(Math.min(delay, Math.max(0, deadline - Date.now())))
            if (!active()) return
            if (mountedSession !== f.id || Date.now() >= deadline) break
            const chat = target.getSnapshot()
            const root = mainFlow()
            if (!root || !chat) continue
            const keys = targetsFor(chat, f.rows)
            if (!keys.size) continue
            const ownsTarget = el => keys.get(el.dataset.chatNodeKey).includes(row)
            const mounted = [...root.querySelectorAll('[data-chat-node-key]')].filter(el => keys.has(el.dataset.chatNodeKey))
            const elements = mounted.filter(el =>
              !el.closest('[hidden],[data-turn-process-hidden],[data-chat-group-part="reasoning"]')
                && !el.closest('[data-step-process-body]')?.parentElement?.querySelector('button[data-process-activity][aria-expanded="false"]'))
            const targets = elements.filter(ownsTarget)
            // A folded target is known to be unavailable. A missing node
            // may still be publishing after a prepend, so give it time.
            if (!targets.length && mounted.some(ownsTarget)) break
            const ranges = targets.flatMap(el => rangesIn(el, needle))
            if (ranges.length && ranges.length !== row.count) {
              if (pass < 2) continue
              break
            }
            const current = ranges[occurrence]
            if (!current) continue
            if (!current.startContainer.isConnected || !current.getClientRects().length) continue
            // Secondary highlights are optional. Never cap the count or
            // navigation when a very long conversation is already mounted.
            const painted = ranges.slice(0, 4000)
            for (const el of elements) {
              if (painted.length >= 4000) break
              if (ownsTarget(el)) continue
              const [other] = keys.get(el.dataset.chatNodeKey)
              painted.push(...rangesIn(el, other.needle ?? f.query).slice(0, 4000 - painted.length))
            }
            paintFind(painted, current)
            const scroller = centerMatch(root, current)
            if (!retry) verifyLanding(f, scroller, current, active)
            syncFindBar(f)
            return
          }
        }
      } catch { /* Missing renderer or soft load failure: show source. */ }
      if (!active()) return
      const timeout = setTimeout(() => controller.abort(), EXCERPT_MS)
      try {
        const { excerpt } = await readFind(f, 'session-excerpt', { seq: row.seq, occurrence })
        if (active()) syncFindBar(f, excerpt ? f.t.findExcerpt : f.t.findError, excerpt)
      } catch {
        if (active()) syncFindBar(f, f.t.findError)
      } finally {
        clearTimeout(timeout)
      }
    }



    // ---------- rendering ----------

    const STYLE = `
/* DSH supplies the neutral surfaces. Blue denotes actions and selection,
   amber marks literal text, and teal identifies read-only tool records. */
.dgs-page, .dgs-find {
  --ink: var(--dsw-alias-label-primary, #192237);
  --paper: var(--dsw-alias-bg-layer-1, #fff);
  --base: var(--dsw-alias-bg-base, #fff);
  --muted: color-mix(in srgb, var(--ink) 70%, var(--paper));
  --line: var(--dsw-alias-border-l3, color-mix(in srgb, var(--ink) 12%, var(--paper)));
  --edge: var(--dsw-alias-border-l4, color-mix(in srgb, var(--ink) 19%, var(--paper)));
  --soft: color-mix(in srgb, var(--ink) 4%, var(--paper));
  --hover: color-mix(in srgb, var(--ink) 7%, var(--paper));
  --blue: #2357c5;
  --teal: #087267;
  --danger: #b52e42;
  --selected: color-mix(in srgb, var(--blue) 9%, var(--paper));
  --selected-edge: color-mix(in srgb, var(--blue) 35%, var(--paper));
  --focus: color-mix(in srgb, var(--blue) 17%, transparent);
  --floating: 0 2px 6px #101c3310, 0 12px 32px #101c331a;
  color: var(--ink); font-size: 14px; line-height: 1.5;
}
body[data-ds-dark-theme] :is(.dgs-page,.dgs-find) {
  --blue: #9ebeff; --teal: #72d6bc; --danger: #ff9aab;
  --selected: color-mix(in srgb, #679cff 18%, var(--paper));
  --floating: 0 8px 26px #0006; color-scheme: dark;
}
:is(.dgs-page,.dgs-find), :is(.dgs-page,.dgs-find) * { box-sizing: border-box; }
:is(.dgs-page,.dgs-find) :where(button,select) {
  appearance: none; font: inherit; font-weight: 500; font-size: 13px; line-height: 20px;
  border: 0.5px solid transparent; border-radius: var(--dsw-radius-md, 12px); padding: 0; color: inherit;
  background: transparent; cursor: pointer; min-width: 0;
  transition: background-color .14s, color .14s, border-color .14s, box-shadow .14s;
}
:is(.dgs-page,.dgs-find) :where(button,select):focus-visible {
  outline: 2px solid var(--blue); outline-offset: 2px;
}
:is(.dgs-page,.dgs-find) button:disabled { opacity: .4; cursor: default; box-shadow: none; }
:is(.dgs-page,.dgs-find) button:enabled:active { background-color: var(--hover); }
:is(.dgs-page,.dgs-find) svg { flex: none; }
.dgs-btn, .dgs-filter, .dgs-seg-btn, .dgs-icon-btn, .dgs-link, .dgs-cal-nav, .dgs-chip-x {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap;
}
.dgs-btn, .dgs-filter, .dgs-pages select {
  height: 32px; padding: 0 12px; border-color: var(--line);
  background: var(--paper);
}
.dgs-btn:enabled:hover, .dgs-filter:hover, .dgs-pages select:hover {
  background: var(--soft);
}
.dgs-btn-sm, .dgs-filter, .dgs-pages select { height: 28px; font-size: 12px; padding: 0 10px; border-radius: var(--dsw-radius-sm, 8px); }
.dgs-btn.dgs-primary, .dgs-cal-cell[data-edge=true] {
  background: #285cd1; color: white; border-color: #2354c3; font-weight: 500;
}
.dgs-btn.dgs-primary:enabled:hover, .dgs-cal-cell[data-edge=true]:hover { background: #214eb7; border-color: #1e48a8; }
.dgs-page button.dgs-cal-cell[data-edge=true]:active, .dgs-page button.dgs-primary:enabled:active { background: #1d419b; }
.dgs-icon-btn, .dgs-cal-nav { flex: none; width: 28px; height: 28px; border-radius: var(--dsw-radius-sm, 8px); color: var(--muted); }
.dgs-icon-btn:enabled:hover, .dgs-cal-nav:hover, .dgs-chip-x:hover { background: var(--hover); color: var(--ink); }
.dgs-link { padding: 0 8px; min-height: 28px; color: var(--blue); font-size: 12px; border-radius: var(--dsw-radius-sm, 8px); }
.dgs-link:hover { background: var(--selected); }
.dgs-link.dgs-return {
  --return-theme: var(--dsw-alias-state-business-primary, #4176e6);
  align-self: flex-start; margin-top: 2px;
  flex: none; height: 28px; min-height: 28px; padding: 0 10px 0 5px; gap: 2px;
  margin-right: 6px; border: 0.5px solid color-mix(in srgb, var(--return-theme) 30%, var(--paper));
  border-radius: var(--dsw-radius-sm, 8px);
  background: color-mix(in srgb, var(--return-theme) 7%, var(--paper));
  color: var(--return-theme); font-size: 12px; line-height: 18px; font-weight: 500;
}
.dgs-link.dgs-return:hover {
  background: color-mix(in srgb, var(--return-theme) 13%, var(--paper));
  border-color: color-mix(in srgb, var(--return-theme) 45%, var(--paper));
}
.dgs-clear-history { color: var(--muted); }
.dgs-clear-history:hover, .dgs-chip-x:hover, .dgs-clear-btn:enabled:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 9%, transparent); }

/* Page, tabs and query */
.dgs-page { height: 100%; min-height: 70vh; display: flex; flex-direction: column; background: var(--base); container-type: inline-size; }
.dgs-page-inner { width: 100%; max-width: calc(960px + 2 * clamp(24px, 4vw, 48px)); margin: 0 auto; padding: 28px clamp(24px, 4vw, 48px) 0; display: flex; flex-direction: column; min-height: 0; flex: 1; }
.dgs-status, .dgs-footer, .dgs-section-head, .dgs-notice, .dgs-cal-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: none;
}
.dgs-page-head { flex: none; margin-bottom: 12px; }
.dgs-page-nav { flex: none; min-height: 32px; display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.dgs-page-nav .dgs-detail-head { min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.dgs-page-title { font-size: 20px; line-height: 28px; font-weight: 500; letter-spacing: normal; margin: 0; }
.dgs-seg { display: flex; gap: 4px; padding: 4px; margin-bottom: 14px; border-radius: var(--dsw-radius-lg, 16px); background: var(--soft); border: 0; flex: none; }
.dgs-seg-btn { flex: 1 1 0; height: 34px; min-height: 0; gap: 7px; font-size: 14px; color: var(--muted); }
.dgs-seg-btn:hover { background: transparent; color: var(--ink); }
.dgs-seg-btn[data-active=true] { background: var(--paper); color: var(--blue); border-color: var(--selected-edge); box-shadow: none; font-weight: 500; }
.dgs-seg-count, .dgs-card-count, .dgs-find-count {
  padding: 1px 8px; background: var(--hover); color: var(--muted); font-size: 11px; line-height: 17px;
  font-variant-numeric: tabular-nums; border-radius: 999px; white-space: nowrap; font-weight: 500;
}
.dgs-seg-btn[data-active=true] .dgs-seg-count, .dgs-find-count { color: var(--blue); background: var(--selected); }
.dgs-search { display: flex; align-items: center; gap: 8px; height: 36px; margin-bottom: 16px; padding: 0 4px 0 10px; border: 0.5px solid var(--line); background: var(--paper); border-radius: var(--dsw-radius-md, 12px); flex: none; transition: border-color .15s; }
.dgs-search > svg { color: var(--muted); }
.dgs-search:focus-within > svg { color: var(--blue); }
.dgs-search:focus-within, .dgs-find-input:focus { border-color: var(--blue); box-shadow: none; }
.dgs-input, .dgs-find-input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; color: var(--ink); font: inherit; caret-color: var(--blue); }
.dgs-input::placeholder { color: var(--muted); }
.dgs-status, .dgs-footer, .dgs-section-head { color: var(--muted); font-size: 12px; }
.dgs-status { flex: 1; min-width: 0; flex-wrap: wrap; gap: 3px 10px; }
.dgs-status-right { font-variant-numeric: tabular-nums; }
.dgs-footer { padding: 10px 0; border-top: 0.5px solid var(--line); font-size: 12px; }
.dgs-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 0 20px; }
.dgs-notice { padding: 8px 12px; font-size: 12px; border-radius: var(--dsw-radius-md, 12px); background: var(--soft); color: var(--ink); }
.dgs-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 48px 20px; text-align: center; font-size: 13px; color: var(--muted); }
.dgs-state > svg { color: var(--blue); background: var(--selected); padding: 10px; width: 44px; height: 44px; border-radius: var(--dsw-radius-md, 12px); margin-bottom: 4px; }
.dgs-state strong { color: var(--ink); font-size: 14px; font-weight: 500; }
.dgs-history, .dgs-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dgs-history { gap: 6px; padding: 2px 0 12px; }
.dgs-section-head { padding: 4px 0 8px; font-weight: 500; }
.dgs-chip { display: inline-flex; max-width: 100%; align-items: center; border: 0.5px solid var(--line); border-radius: var(--dsw-radius-sm, 8px); background: var(--soft); padding-right: 1px; }
.dgs-chip:hover { background: var(--selected); border-color: var(--selected-edge); }
.dgs-chip .dgs-chip-text { max-width: 200px; padding: 2px 4px 2px 8px; border: 0; border-radius: var(--dsw-radius-sm, 8px); font-size: 12px; line-height: 18px; font-weight: 400; }
.dgs-chip-x { position: relative; width: 20px; height: 20px; color: var(--muted); flex: none; border-radius: var(--dsw-radius-xs, 4px); }
.dgs-chip-x::after { content: ''; position: absolute; inset: -3px -3px -3px -1px; }
.dgs-chip-text, .dgs-row-title-text, .dgs-row-sub, .dgs-filter-text, .dgs-menu-item-text,
.dgs-find-query, .dgs-find-note, .dgs-tool-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Results and detail */
.dgs-card { --accent: var(--blue); border: 0.5px solid var(--line); background: var(--paper); border-radius: var(--dsw-radius-lg, 16px); overflow: hidden; margin: 0 0 16px; }
.dgs-card[data-kind=files] { --accent: #d78a22; }
.dgs-card[data-kind=resources] { --accent: #9061df; }
.dgs-card[data-kind=settings] { --accent: var(--teal); }
.dgs-card-head {
  display: flex; align-items: center; gap: 8px; padding: 0 16px; min-height: 44px;
  font-size: 13px; font-weight: 500; color: var(--ink);
  background: color-mix(in srgb, var(--accent) 4%, var(--paper));
  border-bottom: 0.5px solid var(--line);
}
.dgs-card-head > svg { width: 16px; height: 16px; color: var(--accent); }
.dgs-card-count, .dgs-card-head .dgs-link { margin-left: auto; }
.dgs-load-more { display: flex; margin: 14px auto; }
.dgs-row { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; cursor: pointer; transition: background-color .14s; }
.dgs-row + .dgs-row { border-top: 0.5px solid var(--line); }
.dgs-row:hover, .dgs-related-row:hover { background: var(--soft); }
.dgs-row[data-active=true] { background: color-mix(in srgb, var(--accent) 8%, var(--paper)); box-shadow: inset 3px 0 var(--accent); }
.dgs-row-title, .dgs-row-meta { display: flex; align-items: center; gap: 8px; }
.dgs-row-title { font-weight: 500; font-size: 14px; line-height: 23px; }
.dgs-row-meta, .dgs-row-sub { font-size: 13px; line-height: 21px; color: var(--muted); font-variant-numeric: tabular-nums; }
.dgs-row-meta { flex-wrap: wrap; gap: 4px 8px; overflow-wrap: anywhere; }
.dgs-snippet { font-size: 13px; color: color-mix(in srgb, var(--ink) 83%, var(--paper)); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 22px; overflow-wrap: anywhere; }
.dgs-badge, .dgs-tool-kind, .dgs-readonly { flex: none; font-size: 11px; line-height: 17px; font-weight: 500; padding: 1px 8px; border-radius: 999px; color: var(--muted); background: var(--hover); white-space: nowrap; }
.dgs-badge-kind { background: color-mix(in srgb, var(--accent) 10%, var(--paper)); color: color-mix(in srgb, var(--accent) 45%, var(--ink)); }
.dgs-badge-archived { background: #eaa03622; color: #885000; }
body[data-ds-dark-theme] .dgs-badge-archived { color: #ffca7c; }
.dgs-hit { background: #ffbd364d; color: var(--ink); border-radius: var(--dsw-radius-xs, 4px); padding: 0 1px; font-weight: 600; }
.dgs-counts { flex: none; max-width: 100%; margin-left: auto; display: inline-flex; gap: 5px; align-items: center; color: var(--blue); font-weight: 500; }
.dgs-detail { padding: 8px 0 20px; display: flex; flex-direction: column; gap: 16px; overflow-wrap: anywhere; min-width: 0; }
.dgs-detail-head { font-size: 16px; font-weight: 500; line-height: 1.5; margin: 0; overflow-wrap: anywhere; }
.dgs-related { display: flex; flex-direction: column; gap: 8px; }
.dgs-related-row { display: flex; align-items: center; gap: 8px; border: 0.5px solid var(--line); border-radius: var(--dsw-radius-md, 12px); padding: 9px 12px; text-align: left; }
.dgs-related-row .dgs-row-sub { margin-left: auto; flex: none; }
.dgs-match-list { gap: 0; padding-top: 0; }
.dgs-match-head { position: sticky; top: -4px; z-index: 1; background: var(--base); border-bottom: 0.5px solid var(--line); padding: 4px 0 12px; }
.dgs-scope-count { font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }
.dgs-pages { margin-left: auto; display: flex; align-items: center; gap: 5px; }
.dgs-pages select { appearance: auto; font-size: 12px; font-variant-numeric: tabular-nums; }
.dgs-pages .dgs-icon-btn { border-color: var(--line); }
.dgs-match-item { padding: 6px 0; border-bottom: 0.5px solid var(--line); }
.dgs-match-row { text-align: left; width: 100%; display: grid; grid-template-columns: minmax(0,1fr); gap: 6px; padding: 12px; scroll-margin-top: 130px; font-weight: 400; }
button.dgs-match-row:hover, button.dgs-match-row:focus-visible { background: var(--selected); }
.dgs-match-index { font-weight: 600; min-width: 32px; font-variant-numeric: tabular-nums; }
.dgs-match-row strong { color: var(--ink); }
.dgs-match-row[data-role=user] strong, .dgs-match-action { color: var(--blue); }
.dgs-match-action { display: inline-flex; align-items: center; gap: 3px; font-weight: 500; margin-left: auto; }
.dgs-match-text, .dgs-neighbor { overflow-wrap: anywhere; font-size: 13.5px; line-height: 1.7; }
.dgs-neighbor { color: var(--muted); font-size: 12.5px; }
.dgs-archive-row { user-select: text; -webkit-user-select: text; }
.dgs-archive-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-left: auto; }
.dgs-archive-actions .dgs-btn { font-size: 12px; }
.dgs-archive-actions .dgs-btn:enabled:hover { color: var(--blue); border-color: var(--selected-edge); background: var(--selected); }
.dgs-archive-actions .dgs-link { padding-inline: 5px; }
.dgs-archive-row .dgs-match-text { cursor: text; }
.dgs-tool-preview { margin-top: 12px; padding: 14px 16px; border: 0.5px solid var(--line); border-radius: var(--dsw-radius-lg, 16px); background: var(--soft); cursor: text; user-select: text; -webkit-user-select: text; }
.dgs-tool-kind, .dgs-readonly { color: var(--teal); background: color-mix(in srgb, var(--teal) 10%, var(--paper)); }
.dgs-tool-name { color: var(--ink); max-width: 50%; }
.dgs-tool-time { margin-left: auto; }
.dgs-pre, .dgs-tool-text { margin: 0; font: 12.5px/1.7 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
.dgs-tool-text { margin-top: 10px; color: var(--ink); }
.dgs-pre { padding: 12px 14px; border: 0.5px solid var(--line); border-radius: var(--dsw-radius-md, 12px); background: var(--soft); max-height: 46vh; overflow: auto; }
.dgs-kv { display: grid; grid-template-columns: minmax(105px, 30%) minmax(0,1fr); gap: 6px 12px; padding: 12px 14px; border-radius: var(--dsw-radius-md, 12px); background: var(--soft); font-size: 12.5px; margin: 0; }
.dgs-kv dt { color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.dgs-kv dd { margin: 0; overflow-wrap: anywhere; }
.dgs-progress { height: 3px; background: var(--line); border-radius: 999px; overflow: hidden; width: 120px; }
.dgs-progress > div { height: 100%; background: var(--blue); transition: width .3s ease; }


/* Filters and date picker */
.dgs-page-nav:has(.dgs-filters) { position: relative; }
.dgs-page-nav:has(.dgs-filters) .dgs-status { justify-content: flex-start; flex-basis: 230px; }
.dgs-filters { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-left: auto; min-width: 0; }
.dgs-filter-wrap { position: relative; display: inline-flex; min-width: 0; max-width: 100%; }
.dgs-filter { max-width: 220px; color: var(--muted); }
.dgs-filter[data-active=true], .dgs-filter[data-open=true], .dgs-match-head .dgs-btn[aria-pressed=true] {
  color: var(--blue); background: var(--selected); border-color: var(--selected-edge); font-weight: 500;
}
.dgs-filter[data-open=true] { border-color: var(--blue); box-shadow: none; }
.dgs-filter-menu, .dgs-find, .dgs-excerpt {
  background: var(--paper); border: 0.5px solid var(--edge); border-radius: var(--dsw-radius-lg, 16px); box-shadow: var(--floating);
}
.dgs-filter-menu { position: absolute; top: calc(100% + 6px); left: 0; z-index: 6; min-width: 190px; max-width: 320px; max-height: 46vh; overflow: auto; overscroll-behavior: contain; padding: 6px; }
.dgs-filter-wrap:not(:first-child) .dgs-filter-menu { left: auto; right: 0; }
.dgs-filter-menu-wide { min-width: 344px; max-width: 100%; }
.dgs-menu-label { padding: 8px 10px 4px; font-size: 12px; font-weight: 500; color: var(--muted); }
.dgs-menu-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; text-align: left; padding: 7px 10px; font-size: 13px; border-radius: var(--dsw-radius-sm, 8px); }
.dgs-menu-item:hover, button.dgs-cal-cell:hover, .dgs-related-row:hover { background: var(--hover); }
.dgs-menu-item[data-active=true] { color: var(--blue); background: var(--selected); font-weight: 500; }
.dgs-menu-check { flex: none; }
.dgs-menu-sep { height: 0.5px; margin: 6px 4px; background: var(--line); }
.dgs-time-menu { display: flex; gap: 8px; }
.dgs-time-presets { display: flex; flex-direction: column; width: 104px; flex: none; }
.dgs-cal { width: 216px; flex: none; }
.dgs-cal-head { padding: 2px 0 6px; }
.dgs-cal-title { font-size: 13px; font-weight: 500; }
.dgs-cal-week, .dgs-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.dgs-cal-week { padding-bottom: 4px; font-size: 11px; color: var(--muted); text-align: center; }
.dgs-cal-cell { height: 28px; font-size: 12px; border-radius: var(--dsw-radius-sm, 8px); font-variant-numeric: tabular-nums; }
.dgs-cal-cell[data-range=true]:not([data-edge=true]) { color: var(--blue); background: var(--selected); border-radius: var(--dsw-radius-xs, 4px); }
.dgs-cal-cell[data-pending=true] { border-color: var(--blue); }

/* In-session search */
.dgs-find { position: fixed; z-index: 80; pointer-events: auto; display: flex; align-items: center; gap: 4px; padding: 6px 8px; width: max-content; max-width: min(520px, calc(100vw - 32px)); font-size: 12.5px; }
.dgs-find > .dgs-icon-btn:first-child { color: var(--blue); }
.dgs-find > .dgs-icon-btn:first-child:enabled:hover { background: var(--selected); }
.dgs-find-input { flex: 1 1 auto; width: min(215px, 30vw); min-width: 44px; height: 28px; padding: 0 8px; border: 0.5px solid var(--line); border-radius: var(--dsw-radius-sm, 8px); font-size: 13px; }
.dgs-find-query { font-weight: 500; max-width: 200px; }
.dgs-find-count { margin: 0 3px; }
.dgs-find-note { color: var(--muted); font-size: 12px; max-width: 220px; }
.dgs-excerpt { position: absolute; top: calc(100% + 6px); right: 0; width: min(390px, 70vw); overflow-wrap: anywhere; padding: 12px; line-height: 1.6; }
.dgs-excerpt .dgs-find-note { white-space: normal; max-width: none; }
::highlight(dgs-find) { background-color: rgba(255, 196, 0, 0.42); }
::highlight(dgs-find-current) { background-color: #ffb020; color: #14161a; }

@container (max-width: 900px) {
  .dgs-page-nav:has(.dgs-filters) { flex-wrap: wrap; row-gap: 4px; }
  .dgs-page-nav:has(.dgs-filters) .dgs-status { order: 1; flex-basis: 100%; justify-content: space-between; }
  /* Keep the back button's space clear even immediately after clearing a search. */
  .dgs-filters { max-width: calc(100% - 88px); }
}
@container (max-width: 760px) {
  .dgs-page-inner { padding: 20px 20px 0; }
  .dgs-seg { overflow-x: auto; scrollbar-width: none; }
  .dgs-seg-btn { flex: 1 0 auto; padding: 0 12px; }
  .dgs-filter-wrap { position: static; }
  .dgs-filter-menu { left: auto; right: 0; max-width: 100%; }
  .dgs-page-head { margin-bottom: 12px; }
  .dgs-footer, .dgs-notice { flex-wrap: wrap; gap: 4px; }
}
@container (max-width: 600px) {
  .dgs-filters { gap: 6px; }
  .dgs-filter-wrap { max-width: calc(50% - 3px); }
}
@container (max-width: 490px) {
  .dgs-row-title, .dgs-related-row { flex-wrap: wrap; }
  .dgs-row-title-text { max-width: 100%; }
  .dgs-pages { margin-left: 0; }
  .dgs-tool-preview, .dgs-match-row { padding: 10px; }
  .dgs-kv { grid-template-columns: 1fr; }
  .dgs-kv dd { margin-bottom: 5px; }
}
@container (max-width: 385px) {
  .dgs-filter-menu-wide { min-width: min(236px, 100%); }
  .dgs-time-menu { flex-direction: column; }
  .dgs-time-presets { width: 100%; display: grid; grid-template-columns: repeat(2, 1fr); }
  .dgs-cal { max-width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  :is(.dgs-page,.dgs-find) * { transition: none; }
}

`

    function SearchIcon({ size = 16, width = 2 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 11, cy: 11, r: 7, stroke: 'currentColor', strokeWidth: width }),
        h('path', { d: 'M16.2 16.2 21 21', stroke: 'currentColor', strokeWidth: width, strokeLinecap: 'round' }))
    }

    function CloseIcon({ size = 14 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M5 5 19 19M19 5 5 19', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }))
    }

    function Chevron({ next = false }) {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: next ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7', stroke: 'currentColor',
          strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function CaretIcon({ up = false, size = 14 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: up ? 'M6 14 12 8l6 6' : 'M6 10l6 6 6-6', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Highlight({ text, ranges }) {
      if (!ranges || ranges.length === 0) return h(React.Fragment, null, text)
      const parts = []
      let at = 0
      for (let index = 0; index < ranges.length; index += 1) {
        const [start, end] = ranges[index]
        if (end <= at) continue
        if (start > at) parts.push(text.slice(at, start))
        parts.push(h('mark', { key: `hit-${index}`, className: 'dgs-hit' }, text.slice(Math.max(at, start), end)))
        at = end
      }
      if (at < text.length) parts.push(text.slice(at))
      return h(React.Fragment, null, parts)
    }

    function groupItems(payload, tab, narrowed) {
      const groups = []
      const sessions = payload?.sessions ?? []
      const files = payload?.files ?? []
      const resources = payload?.resources ?? []
      const settings = payload?.settings ?? []
      const settingsItems = settings
      if ((tab === 'all' || tab === 'sessions') && sessions.length > 0) {
        if (tab === 'sessions') {
          // On the Sessions tab, one card per workspace so the list reads as
          // grouped projects instead of one long ranked list.
          const byWorkspace = new Map()
          for (const item of sessions) {
            const key = item.workspace?.id ?? 'none'
            if (!byWorkspace.has(key)) {
              byWorkspace.set(key, {
                key: `sessions:${key}`,
                label: item.workspace?.title || undefined,
                group: 'sessions',
                items: [],
              })
            }
            byWorkspace.get(key).items.push(item)
          }
          groups.push(...byWorkspace.values())
        } else {
          groups.push({ key: 'sessions', group: 'sessions', items: sessions })
        }
      }
      if ((tab === 'all' || tab === 'files') && files.length > 0) groups.push({ key: 'files', group: 'files', items: files })
      // A filter narrows Sessions and files only; showing untouched groups
      // beside narrowed ones would misread as "these matched the filter".
      const showOthers = !(tab === 'all' && narrowed)
      if (showOthers && (tab === 'all' || tab === 'resources') && resources.length > 0) {
        groups.push({ key: 'resources', group: 'resources', items: resources })
      }
      if (showOthers && (tab === 'all' || tab === 'settings') && settingsItems.length > 0) {
        groups.push({ key: 'settings', group: 'settings', items: settingsItems })
      }
      return groups
    }

    function flatten(groups) {
      const rows = []
      for (const group of groups) for (const item of group.items) rows.push({ group: group.key, item })
      return rows
    }

    function groupLabel(t, key) {
      if (key === 'sessions') return t.groupSessions
      if (key === 'files') return t.groupFiles
      if (key === 'resources') return t.groupResources
      if (key === 'settings') return t.groupSettings
      return t.groupPlugins
    }

    /** `2026年11月25日 00:55` (zh) or `2026-11-25 00:55` (en). */
    function formatStamp(ms, lang) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
      const date = new Date(ms)
      const pad = (value) => String(value).padStart(2, '0')
      const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
      return lang === 'zh'
        ? `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time}`
        : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`
    }

    function ResultRow({ item, active, onEnter, onActivate, t }) {
      if (item.kind === 'resource') return h(ResourceRow, { item, active, onEnter, onActivate, t })
      if (item.kind === 'session') {
        return h('div', {
          className: 'dgs-row',
          'data-active': String(active),
          role: 'option',
          'aria-selected': active,
          onMouseEnter: onEnter,
          onClick: () => onActivate(item),
        },
        h('div', { className: 'dgs-row-title' },
          h('span', { className: 'dgs-row-title-text' }, h(Highlight, { text: item.title || item.sessionId, ranges: item.titleRanges })),
          item.archived === true ? h('span', { className: 'dgs-badge dgs-badge-archived', title: t.archivedHint }, t.archived) : null,
          !item.titleOnly ? h('span', { className: 'dgs-row-sub dgs-counts' },
            [item.matches ? t.chatHits(item.matches) : '',
              item.otherMatches ? t.otherHits(item.partialOther ? null : item.otherMatches) : ''].filter(Boolean).join(' · '),
            h(Chevron, { next: true })) : null),
        h('div', { className: 'dgs-row-meta' },
          h('span', null, formatStamp(item.time ?? item.createdAt, t.lang)),
          item.workspace?.title ? h('span', null, '·') : null,
          item.workspace?.title ? h('span', null, item.workspace.title) : null),
        h('div', { className: 'dgs-snippet' }, item.titleOnly ? t.titleMatch : h(Highlight, { text: item.snippet ?? '', ranges: item.ranges ?? [] })))
      }
      if (item.kind === 'file') {
        return h('div', {
          className: 'dgs-row',
          'data-active': String(active),
          role: 'option',
          'aria-selected': active,
          onMouseEnter: onEnter,
          onClick: () => onActivate(item),
        },
        h('div', { className: 'dgs-row-title' },
          h('span', { className: 'dgs-row-title-text' }, item.name),
          item.matchIn === 'path' ? h('span', { className: 'dgs-badge dgs-badge-kind' }, t.tabs.files) : null),
        h('div', { className: 'dgs-row-meta' },
          h('span', null, item.workspace),
          item.line ? h('span', null, '·') : null,
          item.line ? h('span', null, t.lines(item.line)) : null,
          item.dir ? h('span', null, '·') : null,
          item.dir ? h('span', { className: 'dgs-row-sub' }, `${item.dir}/`) : null),
        h('div', { className: 'dgs-snippet' }, h(Highlight, { text: item.snippet ?? '', ranges: item.ranges ?? [] })))
      }
      return h('div', {
        className: 'dgs-row',
        'data-active': String(active),
        role: 'option',
        'aria-selected': active,
        onMouseEnter: onEnter,
        onClick: () => onActivate(item),
      },
      h('div', { className: 'dgs-row-title' },
        h('span', { className: 'dgs-row-title-text' }, item.title || item.plugin),
        h('span', { className: 'dgs-badge dgs-badge-kind' },
          item.kind === 'plugin' ? t.groupPlugins : item.kind === 'setting-ui' ? t.settingLabel : t.configFields)),
      h('div', { className: 'dgs-row-meta' },
        h('span', { className: 'dgs-row-sub' },
          [item.plugin, item.fieldCount ? t.configCount(item.fieldCount) : ''].filter(Boolean).join(' · '))),
      h('div', { className: 'dgs-snippet' }, h(Highlight, { text: item.snippet || item.description || '', ranges: item.ranges ?? [] })))
    }

    /** The line under a resource title: source, schedule, or path. */
    /** Schedule rows carry structured fields so each language renders its own text. */
    function scheduleLabel(meta, t) {
      if (meta === undefined || meta === null) return ''
      if (meta.kind === 'every') return t.scheduleEvery(meta.everySeconds ?? '?')
      if (meta.kind === 'at') return t.scheduleAt(String(meta.scheduledAt ?? ''))
      if (meta.kind === 'after') return t.scheduleAfter(meta.afterSeconds ?? '?')
      return meta.schedule ?? ''
    }

    function resourceMeta(item, t) {
      if (item.subtype === 'workspace') return item.meta?.path ?? item.subtitle
      if (item.subtype === 'schedule') return [scheduleLabel(item.meta, t), item.meta?.status].filter(Boolean).join(' · ')
      if (item.subtype === 'skill') return [item.meta?.source, item.subtitle].filter(Boolean).join(' · ')
      if (item.subtype === 'plugin') return item.meta?.plugin ?? item.subtitle
      return item.subtitle
    }

    function ResourceRow({ item, active, onEnter, onActivate, t }) {
      return h('div', {
        className: 'dgs-row',
        'data-active': String(active),
        role: 'option',
        'aria-selected': active,
        onMouseEnter: onEnter,
        onClick: () => onActivate(item),
      },
      h('div', { className: 'dgs-row-title' },
        h('span', { className: 'dgs-row-title-text' }, item.title),
        h('span', { className: 'dgs-badge dgs-badge-kind' }, t.resourceKind[item.subtype] ?? item.subtype)),
      h('div', { className: 'dgs-row-meta' }, h('span', { className: 'dgs-row-sub' }, resourceMeta(item, t))),
      h('div', { className: 'dgs-snippet' },
        h(Highlight, { text: item.snippet || item.description || '', ranges: item.ranges ?? [] })))
    }

    function ToolPreview({ hit, t }) {
      return h('article', { className: 'dgs-tool-preview' },
        h('div', { className: 'dgs-row-meta' },
          h('span', { className: 'dgs-match-index' }, '#' + hit.number),
          h('span', { className: 'dgs-tool-kind' }, t.toolKinds[hit.type] ?? t.otherRecord),
          hit.toolName ? h('code', { className: 'dgs-tool-name' }, hit.toolName) : null,
          h('span', { className: 'dgs-tool-time' }, formatStamp(hit.time, t.lang))),
        h('pre', { className: 'dgs-tool-text' }, h(Highlight, { text: hit.text, ranges: hit.ranges })))
    }

    function MatchList({ detail, t, ctx }) {
      const { result, item } = detail
      const { scope, totals, items, page, pages, token, positions } = result
      const [expanded, setExpanded] = useState(null)
      const previewOnly = scope === 'other'
      const roleName = { user: t.filters.hitUser, assistant: t.filters.hitAssistant }
      const groups = ['chat', 'other'].filter(key => totals[key] > 0)
      const change = (group, index) => loadMatches(item, group, index, token)
      const target = hit => ({
        ...item, seq: hit.seq, occurrence: hit.occurrence, positions,
      })
      const pager = pages > 1 ? h('div', { className: 'dgs-pages' },
        h('button', { type: 'button', className: 'dgs-icon-btn', disabled: page === 0,
          'aria-label': t.prevPage, onClick: () => change(scope, page - 1) }, h(Chevron)),
        h('select', { value: page, 'aria-label': t.contextPage,
          onChange: event => change(scope, Number(event.target.value)) },
          Array.from({ length: pages }, (_, i) =>
            h('option', { key: i, value: i }, `${i + 1} / ${pages}`))),
        h('button', { type: 'button', className: 'dgs-icon-btn', disabled: page + 1 === pages,
          'aria-label': t.nextPage, onClick: () => change(scope, page + 1) }, h(Chevron, { next: true }))) : null
      return h('div', { className: 'dgs-detail dgs-match-list' },
        h('div', { className: 'dgs-match-head' },
          h('div', { className: 'dgs-actions' },
            groups.map(key => {
              const label = key === 'chat' ? t.chatHits(totals.chat) : t.otherHits(totals.other)
              if (groups.length === 1) return h('span', { key, className: 'dgs-scope-count' }, label)
              return h('button', {
                key, type: 'button', className: 'dgs-btn dgs-btn-sm',
                'aria-pressed': key === scope, onClick: () => { if (key !== scope) void change(key, 0) },
              }, label)
            }),
            previewOnly ? h('span', { className: 'dgs-readonly' }, t.toolPreview)
              : item.archived ? h('span', { className: 'dgs-badge dgs-badge-archived' }, t.preview) : null,
            pager)),
        items.length === 0 ? h('div', { className: 'dgs-state' }, t.findNone) : null,
        items.map(hit => {
          if (previewOnly || hit.role === 'tool') return h(ToolPreview, { key: hit.number, hit, t })
          const archived = item.archived === true
          const showContext = Boolean(hit.context && expanded === hit)
          const excerpt = showContext ? hit.context : hit
          const action = archived
            ? h('span', { className: 'dgs-archive-actions' },
              hit.context ? h('button', {
                type: 'button', className: 'dgs-link', 'aria-expanded': showContext,
                onClick: () => setExpanded(showContext ? null : hit),
              }, showContext ? t.collapseContext : t.expandContext, h(CaretIcon, { up: showContext })) : null,
              restoreButton(target(hit), ctx, t, hit.number))
            : h('span', { className: 'dgs-match-action' }, t.jump, h(Chevron, { next: true }))
          // Archived text is selectable. Only the explicit restore control
          // changes the session, even when clicking a highlighted word.
          const row = archived
            ? { className: 'dgs-match-row dgs-archive-row' }
            : { type: 'button', className: 'dgs-match-row', title: t.jump,
                onClick: () => activateItem(target(hit), ctx, t) }
          return h('div', { key: hit.number, className: 'dgs-match-item' },
            h(archived ? 'article' : 'button', { ...row, 'data-role': hit.role },
              h('span', { className: 'dgs-row-meta' },
                h('span', { className: 'dgs-match-index' }, '#' + hit.number),
                h('strong', null, roleName[hit.role]),
                h('span', null, formatStamp(hit.time, t.lang)), action),
              hit.before ? h('span', { className: 'dgs-neighbor' }, hit.before) : null,
              h('span', { className: 'dgs-match-text' }, h(Highlight, { text: excerpt.text, ranges: excerpt.ranges })),
              hit.after ? h('span', { className: 'dgs-neighbor' }, hit.after) : null))
        }))
    }

    function restoreButton(item, ctx, t, number) {
      const pending = store.get().restoring
      const busy = pending?.sessionId === item.sessionId && pending?.number === number
      const label = busy ? t.restoring : item.titleOnly ? t.restore : t.restoreJump
      return h('button', {
        type: 'button', className: number == null ? 'dgs-btn dgs-primary' : 'dgs-btn dgs-btn-sm',
        disabled: Boolean(pending), 'aria-label': number == null ? label : label + ' #' + number,
        onClick: () => restoreAndOpen(item, ctx, t, number),
      }, label)
    }

    function DetailPane({ detail, t, ctx }) {
      if (detail.loading === true) return h('div', { className: 'dgs-state' }, h('strong', null, t.loading))
      const result = detail.result
      if (result?.ok !== true) {
        return h('div', { className: 'dgs-detail' },
          h('div', { className: 'dgs-state' }, h('strong', null, result?.error ?? detail.error ?? 'error')))
      }
      if (result.kind === 'session-matches') return h(MatchList, { detail, ctx, t })
      if (result.kind === 'session') {
        return h('div', { className: 'dgs-detail' },
          h('div', { className: 'dgs-actions' },
            h('span', { className: 'dgs-badge dgs-badge-archived' }, t.preview),
            restoreButton(detail.item, ctx, t)),
          result.event.around.map((row, i) => h('div', { key: i },
            h('div', { className: 'dgs-row-meta' }, row.type, ' · ', formatStamp(row.time, t.lang)),
            h('pre', { className: 'dgs-pre', style: row.seq === detail.item.seq ? { borderLeft: '3px solid var(--blue)' } : {} }, row.text))))
      }
      if (result.kind === 'file') {
        const copyPath = () => {
          try {
            void navigator.clipboard?.writeText(result.file.path)
          } catch {
            // Clipboard may be unavailable; nothing else to do.
          }
        }
        const reveal = async () => {
          try {
            const response = await fetch(`${ROUTE}/reveal`, {
              method: 'POST',
              headers: HEADERS,
              body: JSON.stringify({ path: result.file.path }),
            })
            const payload = await response.json()
            if (payload?.ok !== true) {
              store.set({ notice: `${t.revealFailed}: ${payload?.error ?? response.status}` })
            }
          } catch (error) {
            store.set({ notice: `${t.revealFailed}: ${String(error?.message ?? error)}` })
          }
        }
        const sessions = Array.isArray(result.sessions) ? result.sessions : []
        return h('div', { className: 'dgs-detail' },
          h('div', { className: 'dgs-row-sub' },
            `${result.file.path}${result.file.bytes ? ` · ${Math.round(result.file.bytes / 1024)} KB` : ''}`),
          h('div', { className: 'dgs-actions' },
            h('button', { className: 'dgs-btn', type: 'button', onClick: copyPath }, t.copy),
            h('button', { className: 'dgs-btn dgs-primary', type: 'button', onClick: reveal }, t.reveal)),
          sessions.length > 0
            ? h('div', { className: 'dgs-related' },
              h('div', { className: 'dgs-row-title', title: t.relatedHint(detail.item.name) },
                h('span', { style: { fontWeight: 600 } }, t.relatedSessions),
                h('span', { className: 'dgs-row-sub' }, t.relatedCount(sessions.length, result.relatedSessionTotal ?? sessions.length))),
              sessions.map(session => h('button', {
                key: session.sessionId,
                className: 'dgs-related-row',
                title: session.previewOnly ? t.toolPreview : session.title,
                type: 'button',
                onClick: () => activateItem({
                  kind: 'session', sessionId: session.sessionId, seq: session.seq, title: session.title,
                  previewOnly: session.previewOnly, findText: detail.item.name, findFilters: { literal: true },
                  archived: session.archived === true,
                }, ctx, t),
              },
              h('span', { className: 'dgs-row-title-text' }, session.title),
              session.archived === true ? h('span', { className: 'dgs-badge dgs-badge-archived' }, t.archived) : null,
              h('span', { className: 'dgs-row-sub' }, [
                session.matches ? t.chatHits(session.matches) : '',
                session.otherMatches ? t.otherHits(session.partialOther ? `≥${session.otherMatches}` : session.otherMatches) : '',
                session.previewOnly ? t.toolPreview : '',
              ].filter(Boolean).join(' · ')))))
            : h('div', { className: 'dgs-row-sub' }, t.noRelated),
          result.file.binary === true
            ? h('div', { className: 'dgs-state' }, h('strong', null, 'binary file'))
            : h('pre', { className: 'dgs-pre' }, result.file.text))
      }
      if (result.kind === 'resource') {
        const resource = result.resource
        const rows = [[t.typeLabel, t.resourceKind[resource.subtype] ?? resource.subtype]]
        if (resource.subtype === 'skill') {
          const source = [resource.meta.source, resource.meta.provider].filter(Boolean).join(' / ')
          if (source.length > 0) rows.push([t.resourceSource, source])
          if (resource.meta.path) rows.push([t.resourcePath, resource.meta.path])
        }
        if (resource.subtype === 'memory') {
          if (resource.meta.type) rows.push([t.resourceStatus, resource.meta.type])
          if (resource.meta.path) rows.push([t.resourcePath, resource.meta.path])
        }
        if (resource.subtype === 'schedule') {
          rows.push([t.resourceStatus, [scheduleLabel(resource.meta, t), resource.meta.status].filter(Boolean).join(' · ')])
        }
        if (resource.subtype === 'workspace') rows.push([t.resourcePath, resource.meta.path])
        if (resource.subtype === 'plugin' && resource.meta.path) rows.push([t.resourcePath, resource.meta.path])
        const action = resource.link?.type === 'workspace'
          ? t.openWorkspace
          : resource.link?.type === 'panel'
            ? t.openSchedulePanel
            : resource.link?.type === 'plugin'
              ? t.openPluginPage
              : undefined
        return h('div', { className: 'dgs-detail' },
          h('div', { className: 'dgs-row-sub' }, resource.subtitle),
          resource.description ? h('div', { style: { fontSize: 13 } }, resource.description) : null,
          h('dl', { className: 'dgs-kv' }, rows.map(([label, value], index) => [
            h('dt', { key: `k${index}` }, label),
            h('dd', { key: `v${index}` }, value || '—'),
          ])),
          action
            ? h('div', { className: 'dgs-actions' },
              h('button', {
                className: 'dgs-btn dgs-primary',
                type: 'button',
                onClick: () => activateItem({ kind: 'resource', ...resource }, ctx, t),
              }, action))
            : null,
          resource.body ? h('pre', { className: 'dgs-pre' }, resource.body) : null)
      }
      const setting = result.setting
      const isUi = setting.kind === 'setting-ui'
      const openPluginPage = () => {
        const navigation = serviceOf(ctx, 'pluginNavigation')
        if (navigation !== undefined && typeof navigation.openBundle === 'function') {
          try {
            navigation.openBundle(setting.plugin)
            return
          } catch {
            // Fall through to the panel switch.
          }
        }
        try {
          layoutService(ctx)?.selectPanel?.('plugins')
        } catch {
          store.set({ notice: t.settingsNoJump })
        }
      }
      return h('div', { className: 'dgs-detail' },
        h('div', { className: 'dgs-row-sub' },
          [setting.plugin, setting.entryId, setting.namespace ? `${setting.namespace}.${setting.key}` : undefined]
            .filter(Boolean).join(' · ')),
        setting.description && !isUi ? h('div', { style: { fontSize: 13 } }, setting.description) : null,
        isUi && setting.english
          ? h('div', { style: { fontSize: 13 } },
            h('span', { className: 'dgs-row-sub' }, `${t.englishLabel}: `), setting.english)
          : null,
        isUi
          ? h('div', { className: 'dgs-row-sub' }, t.settingsNoJump)
          : h('div', { className: 'dgs-actions' },
            h('button', { className: 'dgs-btn dgs-primary', type: 'button', onClick: openPluginPage }, t.openPluginPage)),
        h('div', { style: { fontWeight: 600, marginTop: 4 } }, isUi ? t.settingLabel : t.configFields),
        setting.fields.length === 0
          ? h('div', { className: 'dgs-row-sub' }, t.noFields)
          : h('dl', { className: 'dgs-kv' }, setting.fields.flatMap((field, index) => [
            h('dt', { key: `k${index}` }, field.key),
            h('dd', { key: `v${index}` }, field.value || '—'),
          ])),
        setting.readme
          ? h(React.Fragment, null,
            h('div', { style: { fontWeight: 600, marginTop: 4 } }, t.pluginDocs),
            h('pre', { className: 'dgs-pre' }, setting.readme.slice(0, 4000)))
          : null)
    }

    function HistoryStrip({ history, t, onPick, onRemove, onClear }) {
      return h('div', null,
        h('div', { className: 'dgs-section-head' },
          h('span', null, t.recent),
          history.length > 0
            ? h('button', { className: 'dgs-link dgs-clear-history', type: 'button', onClick: onClear }, t.clearHistory)
            : null),
        history.length === 0
          ? h('div', { className: 'dgs-row-sub', style: { padding: '0 12px 12px' } }, t.noHistory)
          : h('div', { className: 'dgs-history' }, history.map((entry, index) => h('span', {
            key: `${entry}-${index}`,
            className: 'dgs-chip',
          },
          h('button', { className: 'dgs-chip-text', type: 'button', title: entry, onClick: () => onPick(entry) }, entry),
          h('button', {
            className: 'dgs-chip-x',
            type: 'button',
            title: t.removeHistory,
            'aria-label': t.removeHistory,
            onClick: (event) => {
              event.stopPropagation()
              onRemove(entry)
            },
          }, h(CloseIcon, { size: 10 }))))))
    }

    function SearchBody({ state, t, ctx }) {
      const { payload, detail, query, tab } = state
      const narrowed = filtersActive(state.filters)
      const groups = useMemo(
        () => groupItems(payload, tab, narrowed),
        [payload, tab, narrowed],
      )
      const status = state.index ?? payload?.status
      const progress = status?.progress
      const indexing = status?.phase === 'syncing' || status?.phase === 'loading'
      const ratio = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

      if (detail !== undefined) {
        return h(DetailPane, {
          detail,
          t,
          ctx,
        })
      }
      if (query.trim().length === 0) {
        return h(React.Fragment, null,
          h(HistoryStrip, {
            history: state.history,
            t,
            onPick: (entry) => setQuery(entry),
            onRemove: removeHistory,
            onClear: clearHistory,
          }),
          h('div', { className: 'dgs-state' },
            h(SearchIcon, { size: 24 }),
            h('strong', null, t.emptyPrompt),
            h('div', null, t.emptyHint)))
      }
      if (state.error) return h('div', { className: 'dgs-state', role: 'alert' }, state.error)
      // The status line already reports an in-flight query.
      if (state.pending && payload === undefined) return null
      if (groups.length === 0) {
        const waiting = indexing && (tab === 'all' || tab === 'sessions')
        return h('div', { className: 'dgs-state' },
          h('strong', null, waiting ? t.searching : t.noResults),
          waiting ? null : h('div', null, tab === 'files' && query.trim().length < 2 ? t.fileHint
            : payload?.filesTruncated && (tab === 'all' || tab === 'files') ? t.truncated : t.noResultsHint),
          waiting
            ? h(React.Fragment, null,
              h('div', { style: { marginTop: 6 } }, `${t.indexing} ${progress?.done ?? 0}/${progress?.total ?? 0}`),
              h('div', { className: 'dgs-progress' }, h('div', { style: { width: `${ratio}%` } })))
            : null)
      }
      let running = -1
      return h(React.Fragment, null,
        groups.map((group) => h('div', {
          key: group.key,
          className: 'dgs-card',
          'data-kind': group.group ?? group.key,
        },
          h('div', { className: 'dgs-card-head' },
            groupIcon(group),
            h('span', null, group.label ?? groupLabel(t, group.group ?? group.key)),
            tab === 'all' && payload.totals?.[group.key] > group.items.length
              ? h('button', { className: 'dgs-link', type: 'button',
                onClick: () => switchTab(group.key) }, t.showGroup(groupLabel(t, group.key), payload.totals[group.key]))
              : h('span', { className: 'dgs-card-count' }, String(group.items.length))),
          group.items.map((item) => {
            running += 1
            const index = running
            return h(ResultRow, {
              key: `${group.key}-${index}`,
              item,
              index,
              active: index === state.cursor,
              t,
              onEnter: () => store.set({ cursor: index }),
              onActivate: (target) => activateItem(target, ctx, t),
            })
          }))),
        tab !== 'all' && payload?.totals?.[tab] > payload[tab].length
          ? h('button', { type: 'button', className: 'dgs-btn dgs-load-more', disabled: state.paging, onClick: () => loadMore(tab) },
            state.paging ? t.loading : t.moreRows(payload[tab].length, payload.totals[tab]))
          : null,
        (tab === 'all' || tab === 'files') && payload?.filesTruncated === true
          ? h('div', { className: 'dgs-row-sub', style: { padding: '8px 12px' } }, t.truncated)
          : null)
    }

    function groupIcon(group) {
      const key = group.group ?? group.key
      if (key === 'files') return h(IconFolder)
      if (key === 'settings' || key === 'plugins') return h(IconSliders)
      if (key === 'resources') return h(IconLayers)
      if (typeof group.key === 'string' && group.key.startsWith('sessions:')) return h(IconFolder)
      return h(SearchIcon, { size: 13, width: 1.8 })
    }

    /** Open one session and return to the Conversation, or an error string. */
    function openSessionInApp(ctx, sessionId) {
      const workspace = workspaceService(ctx)
      if (workspace === undefined || typeof workspace.openSession !== 'function') {
        return 'uiWorkspace service unavailable'
      }
      try {
        workspace.openSession(sessionId)
      } catch (error) {
        return String(error?.message ?? error)
      }
      try {
        layoutService(ctx)?.selectPanel?.(null)
      } catch {
        // openSession already asked for the Conversation; this is a belt.
      }
      return undefined
    }

    function openChat(item, ctx, t) {
      const failure = openSessionInApp(ctx, item.sessionId)
      if (failure !== undefined) {
        store.set({ notice: (item.archived ? t.restoredButClosed : t.openFailed) + ' · ' + failure })
        if (item.archived) void runSearch(store.get().query)
        return
      }
      const query = item.titleOnly ? '' : item.findText || store.get().query
      store.set({ surface: 'closed', notice: undefined })
      void startFind(ctx, item, query)
    }

    async function restoreAndOpen(item, ctx, t, number) {
      if (!item.archived || item.previewOnly || store.get().restoring) return
      const workspace = workspaceService(ctx)
      const owner = workspace?.unarchiveSession ? workspace : serviceOf(ctx, 'workspaces')
      if (typeof owner?.unarchiveSession !== 'function' || typeof workspace?.openSession !== 'function') {
        store.set({ notice: t.restoreFailed })
        return
      }
      const requestId = engine.detailId
      const payload = store.get().payload
      store.set({ restoring: { sessionId: item.sessionId, number }, notice: undefined })
      try {
        await owner.unarchiveSession(item.sessionId)
        if (engine.detailId !== requestId) {
          // Back during restoration must not pull the user into the chat.
          if (payload && store.get().payload === payload) void runSearch(store.get().query)
          return
        }
        store.set({ detail: undefined, payload: undefined })
        openChat(item, ctx, t)
      } catch (error) {
        if (engine.detailId === requestId) store.set({ notice: t.restoreFailed + ' · ' + (error?.message ?? error) })
      } finally {
        store.set({ restoring: undefined })
      }
    }

    function activateItem(item, ctx, t) {
      if (item.kind === 'session') {
        if (item.previewOnly) return void loadMatches(item, 'other')
        if (!item.titleOnly && !item.positions && item.otherMatches !== undefined) {
          return void loadMatches(item)
        }
        if (item.archived) return void loadDetail(item)
        openChat(item, ctx, t)
        return
      }
      if (item.kind === 'resource') {
        const link = item.link
        if (link?.type === 'workspace' && typeof link.value === 'string') {
          const workspace = workspaceService(ctx)
          if (workspace !== undefined && typeof workspace.openWorkspace === 'function') {
            store.set({ surface: 'closed', notice: undefined })
            Promise.resolve(workspace.openWorkspace(link.value)).catch((error) => {
              store.set({ notice: String(error?.message ?? error) })
            })
            return
          }
        }
        if (link?.type === 'panel' && typeof link.value === 'string') {
          try {
            layoutService(ctx)?.selectPanel?.(link.value)
            store.set({ surface: 'closed', notice: undefined })
            return
          } catch {
            // A missing panel falls through to the detail view.
          }
        }
        if (link?.type === 'plugin' && typeof link.value === 'string') {
          const navigation = serviceOf(ctx, 'pluginNavigation')
          if (navigation !== undefined && typeof navigation.openBundle === 'function') {
            try {
              navigation.openBundle(link.value)
              store.set({ surface: 'closed', notice: undefined })
              return
            } catch {
              // Fall through to the detail view.
            }
          }
        }
      }
      void loadDetail(item)
    }

    function IconFolder() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2l1.8 2h8A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9Z', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }))
    }

    function IconCalendar() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3.5, y: 5.5, width: 17, height: 15, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M8 3.5v4M16 3.5v4M3.5 10.5h17', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }

    function IconSliders() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 7h10M18 7h2M4 17h4M12 17h8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
        h('circle', { cx: 16, cy: 7, r: 2.2, stroke: 'currentColor', strokeWidth: 1.6 }),
        h('circle', { cx: 10, cy: 17, r: 2.2, stroke: 'currentColor', strokeWidth: 1.6 }))
    }

    function IconLayers() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M12 3.5 21 8l-9 4.5L3 8l9-4.5Z', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M4 12.5 12 16.5l8-4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M4 16.5 12 20.5l8-4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function IconArchive() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3.5, y: 4.5, width: 17, height: 4.5, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M5.5 9v9.5A2 2 0 0 0 7.5 20.5h9a2 2 0 0 0 2-2V9', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M10 13h4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }

    function IconBack({ size = 14 }) {
      // Inlined DSH IconChevronLeftOutline (medium) artwork: the SVG path is
      // copied verbatim from @deepseek-ai/dsh-client-ui-primitives (MIT,
      // Copyright (c) 2026 DeepSeek), src/client/icons/artwork.ts
      // `chevron-left-outline`; 1.3px non-scaling stroke is the medium weight,
      // matching the plugin page's back button. Kept inline so installed copies
      // never resolve an icon from the local DSH installation path.
      return h('svg', { width: size, height: size, viewBox: '1 1 14 14', fill: 'none', 'aria-hidden': true },
        h('path', {
          vectorEffect: 'non-scaling-stroke',
          d: 'M10 4L6.70711 7.29289C6.31658 7.68342 6.31658 8.31658 6.70711 8.70711L10 12',
          stroke: 'currentColor', strokeWidth: 1.3,
        }))
    }

    function MenuGroup({ title, items, value, onPick }) {
      return h('div', null,
        title !== undefined ? h('div', { className: 'dgs-menu-label' }, title) : null,
        items.map(entry => h('button', {
          key: String(entry.value ?? 'all'),
          type: 'button',
          className: 'dgs-menu-item',
          'data-active': String(entry.value === value),
          'aria-pressed': entry.value === value,
          onClick: () => onPick(entry.value),
        },
        h('span', { className: 'dgs-menu-item-text' }, entry.label),
        entry.value === value ? h('span', { className: 'dgs-menu-check' }, '✓') : null)))
    }

    function Calendar({ t, from, to, onSelect }) {
      const base = new Date(from === undefined ? Date.now() : from)
      const [cursor, setCursor] = useState({ year: base.getFullYear(), month: base.getMonth() })
      // First click marks the range start; the second closes it. While only the
      // start exists, hovering paints the tentative range.
      const [pending, setPending] = useState(undefined)
      const [hover, setHover] = useState(undefined)
      const first = new Date(cursor.year, cursor.month, 1)
      const lead = (first.getDay() + 6) % 7
      const total = new Date(cursor.year, cursor.month + 1, 0).getDate()
      const cells = []
      for (let index = 0; index < lead; index += 1) cells.push({ key: `lead-${index}`, empty: true })
      for (let day = 1; day <= total; day += 1) cells.push({ key: `day-${day}`, day })
      while (cells.length % 7 !== 0) cells.push({ key: `tail-${cells.length}`, empty: true })
      const shift = (delta) => {
        const next = new Date(cursor.year, cursor.month + delta, 1)
        setCursor({ year: next.getFullYear(), month: next.getMonth() })
      }
      const committed = from !== undefined ? { start: from, end: to ?? from } : undefined
      const preview = pending === undefined
        ? committed
        : { start: Math.min(pending, hover ?? pending), end: Math.max(pending, hover ?? pending) }
      const dayOf = (year, month, day) => new Date(year, month, day).getTime()
      const edge = (stamp) => preview !== undefined && (stamp === preview.start || stamp === preview.end)
      const inside = (stamp) => preview !== undefined && stamp >= preview.start && stamp <= preview.end
      const act = (stamp) => {
        if (pending === undefined) {
          setPending(stamp)
          return
        }
        const start = Math.min(pending, stamp)
        const end = Math.max(pending, stamp)
        setPending(undefined)
        setHover(undefined)
        onSelect(start, end)
      }
      return h('div', { className: 'dgs-cal' },
        h('div', { className: 'dgs-cal-head' },
          h('button', { type: 'button', className: 'dgs-cal-nav', onClick: () => shift(-1), 'aria-label': t.prevMonth }, h(Chevron)),
          h('span', { className: 'dgs-cal-title' }, t.filters.calendarTitle(cursor.year, cursor.month + 1)),
          h('button', { type: 'button', className: 'dgs-cal-nav', onClick: () => shift(1), 'aria-label': t.nextMonth }, h(Chevron, { next: true }))),
        h('div', { className: 'dgs-cal-week' },
          t.filters.calendarWeek.map((label, index) => h('span', { key: `week-${index}` }, label))),
        h('div', { className: 'dgs-cal-grid' }, cells.map((cell) => {
          if (cell.empty === true) return h('span', { key: cell.key, className: 'dgs-cal-cell dgs-cal-empty' })
          const stamp = dayOf(cursor.year, cursor.month, cell.day)
          return h('button', {
            key: cell.key,
            type: 'button',
            className: 'dgs-cal-cell',
            'aria-pressed': edge(stamp) || inside(stamp),
            'data-edge': String(edge(stamp)),
            'data-range': String(inside(stamp) && !edge(stamp)),
            'data-pending': String(pending !== undefined && stamp === pending),
            onClick: () => act(stamp),
            onMouseEnter: () => {
              if (pending !== undefined) setHover(stamp)
            },
          }, String(cell.day))
        })))
    }

    function FilterRow({ state, t, onChange, onReset }) {
      const [open, setOpen] = useState(null)
      const filters = state.filters
      const workspaces = state.workspaces ?? state.payload?.workspaces ?? []
      const workspace = workspaces.find(space => space.id === filters.workspaceId)
      const timeLabels = {
        all: t.filters.timeAll,
        today: t.filters.timeToday,
        week: t.filters.timeWeek,
        month: t.filters.timeMonth,
        half: t.filters.timeHalf,
      }
      const archivedLabels = { all: t.filters.archivedAll, no: t.filters.archivedNo, yes: t.filters.archivedYes }
      const hitLabels = {
        all: t.filters.hitAll,
        user: t.filters.hitUser,
        assistant: t.filters.hitAssistant,
        tool: t.filters.hitTool,
      }
      const kindLabels = {
        all: t.filters.kindAll,
        code: t.filters.kindCode,
        doc: t.filters.kindDoc,
        config: t.filters.kindConfig,
      }

      useEffect(() => {
        if (open === null) return undefined
        const onDown = (event) => {
          const target = event.target
          if (target !== null && typeof target.closest === 'function' && target.closest('[data-dgs-menu]') !== null) return
          setOpen(null)
        }
        const onKey = (event) => {
          if (event.key === 'Escape' && !event.isComposing) {
            event.preventDefault()
            setOpen(null)
          }
        }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open])

      const pick = (patch) => {
        setOpen(null)
        onChange({ ...filters, ...patch })
      }
      const toggle = (key) => setOpen(current => (current === key ? null : key))

      const moreActive = filters.hit !== 'all' || filters.kind !== 'all'
      const timeActive = filters.time !== 'all' || filters.from !== undefined
      const timeValue = filters.from !== undefined && filters.to !== undefined
        ? (new Date(filters.from).toDateString() === new Date(filters.to).toDateString()
          ? t.filters.calendarDay(new Date(filters.from))
          : `${t.filters.calendarDay(new Date(filters.from))} – ${t.filters.calendarDay(new Date(filters.to))}`)
        : filters.time === 'all'
          ? t.filters.valueAll
          : timeLabels[filters.time]
      const valueLabel = (label, value) => `${label}${t.filters.colon}${value}`

      const resetItem = () => h('button', {
        type: 'button',
        className: 'dgs-menu-item',
        onClick: () => {
          setOpen(null)
          onReset()
        },
      }, h('span', { className: 'dgs-menu-item-text' }, t.filters.clear))

      const menuOf = (key) => {
        if (key === 'scope') {
          return h(MenuGroup, {
            items: [{ value: undefined, label: t.filters.allWorkspaces },
              ...workspaces.map(space => ({ value: space.id, label: space.title }))],
            value: filters.workspaceId,
            onPick: (value) => pick({ workspaceId: value }),
          })
        }
        if (key === 'time') {
          return h('div', { className: 'dgs-time-menu' },
            h('div', { className: 'dgs-time-presets' },
              ['all', 'today', 'week', 'month', 'half'].map(value => h('button', {
                key: value,
                type: 'button',
                className: 'dgs-menu-item',
                'data-active': String(filters.time === value && filters.from === undefined),
                onClick: () => pick({ time: value, from: undefined, to: undefined }),
              }, h('span', { className: 'dgs-menu-item-text' }, timeLabels[value])))),
            h(Calendar, {
              t,
              from: filters.from,
              to: filters.to,
              onSelect: (start, end) => pick({ time: 'all', from: start, to: end + 86_400_000 - 1 }),
            }))
        }
        if (key === 'archived') {
          return h(React.Fragment, null,
            h(MenuGroup, {
              items: ['all', 'no', 'yes'].map(value => ({ value, label: archivedLabels[value] })),
              value: filters.archived,
              onPick: (value) => pick({ archived: value }),
            }))
        }
        return h(React.Fragment, null,
          h(MenuGroup, {
            title: t.filters.hit,
            items: ['all', 'user', 'assistant', 'tool'].map(value => ({ value, label: hitLabels[value] })),
            value: filters.hit,
            onPick: (value) => pick({ hit: value }),
          }),
          h('div', { className: 'dgs-menu-sep' }),
          h(MenuGroup, {
            title: t.filters.kind,
            items: ['all', 'code', 'doc', 'config'].map(value => ({ value, label: kindLabels[value] })),
            value: filters.kind,
            onPick: (value) => pick({ kind: value }),
          }),
          h('div', { className: 'dgs-menu-sep' }),
          resetItem())
      }

      const button = (key, icon, label, active, wide) => h('div', { className: 'dgs-filter-wrap', 'data-dgs-menu': 'true' },
        h('button', {
          type: 'button',
          className: 'dgs-filter',
          'data-active': String(active),
          'data-open': String(open === key),
          'aria-expanded': open === key,
          onClick: () => toggle(key),
        },
        icon,
        h('span', { className: 'dgs-filter-text' }, label),
        h(CaretIcon, { up: open === key, size: 12 })),
        open === key
          ? h('div', {
            className: wide === true ? 'dgs-filter-menu dgs-filter-menu-wide' : 'dgs-filter-menu',
          }, menuOf(key))
          : null)

      return h('div', { className: 'dgs-filters' },
        button('scope', h(IconFolder), valueLabel(t.filters.workspace, workspace?.title ?? t.filters.valueAll), filters.workspaceId !== undefined),
        button('time', h(IconCalendar), valueLabel(t.filters.time, timeValue), timeActive, true),
        // Archiving only applies to Sessions, so the control rides along on the
        // tabs that can show them.
        state.tab === 'sessions' || state.tab === 'all'
          ? button('archived', h(IconArchive), valueLabel(t.filters.archived, archivedLabels[filters.archived]), filters.archived !== 'all')
          : null,
        button('more', h(IconSliders), t.filters.more, moreActive))
    }

    function SearchChrome({ state, t, ctx }) {
      const inputRef = useRef(null)
      const listRef = useRef(null)
      const keyboardMove = useRef(false)
      const resultScroll = useRef(0)
      const keyboardInput = useRef(true)
      const { query, tab, payload, cursor, detail } = state
      const narrowed = filtersActive(state.filters)
      const groups = useMemo(
        () => groupItems(payload, tab, narrowed),
        [payload, tab, narrowed],
      )
      const rows = useMemo(() => flatten(groups), [groups])
      const counts = useMemo(() => {
        const totals = payload?.totals ?? {}
        const sessions = totals.sessions ?? payload?.sessionTotal ?? 0
        const files = totals.files ?? payload?.files?.length ?? 0
        const resources = totals.resources ?? payload?.resources?.length ?? 0
        const settings = totals.settings ?? payload?.settings?.length ?? 0
        return { sessions, files, resources, settings,
          all: payload?.scope === 'all' ? sessions + files + (narrowed ? 0 : resources + settings) : 0 }
      }, [payload, narrowed])

      useLayoutEffect(() => {
        resultScroll.current = 0
        if (listRef.current) listRef.current.scrollTop = 0
      }, [query, tab, state.filters])

      useLayoutEffect(() => {
        if (listRef.current) listRef.current.scrollTop = detail ? 0 : resultScroll.current
      }, [detail])

      useEffect(() => {
        if (inputRef.current) inputRef.current.focus()
      }, [])

      useEffect(() => {
        if (!keyboardMove.current) return
        keyboardMove.current = false
        const node = listRef.current
        if (!node) return
        const active = node.querySelector('[data-active="true"]')
        if (active && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'nearest' })
      }, [cursor])

      // Returning from a detail view must give the keys back to the input.
      useEffect(() => {
        if (detail === undefined) inputRef.current?.focus()
      }, [detail])

      const activate = useCallback((row) => {
        if (row === undefined) return
        activateItem(row.item, ctx, t)
      }, [ctx, t])

      const rerun = useCallback((nextFilters) => {
        engine.detailId++
        store.set({ filters: nextFilters, cursor: 0, detail: undefined })
        const text = store.get().query
        if (text.trim().length > 0) void runSearch(text)
        // The filter menu closes after a pick; without this the focused menu
        // button eats the arrow keys. Pointer picks leave focus where the
        // user clicked instead of lighting the search field.
        if (keyboardInput.current) inputRef.current?.focus()
      }, [])

      const clearFilters = useCallback(() => rerun({ ...EMPTY_FILTERS }), [rerun])
      const applyFilters = useCallback((next) => rerun(next), [rerun])

      const clearQuery = useCallback(() => {
        setQuery('')
        inputRef.current?.focus()
      }, [])

      const goBack = useCallback(() => {
        const current = store.get()
        if (current.detail) leaveDetail()
        else if (current.query) clearQuery()
      }, [clearQuery])

      // A click on a result may leave focus on the document body. Listen only
      // while this page is mounted and let an open filter handle Escape first.
      useEffect(() => {
        const onEscape = event => {
          if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboardInput.current = true
          if (event.key !== 'Escape' || event.defaultPrevented || engine.composing ||
              event.isComposing || event.keyCode === 229 || event.repeat) return
          const page = inputRef.current?.closest('.dgs-page')
          if (!page?.getClientRects().length || store.get().surface !== 'page') return
          if (event.target !== document.body && !page.contains(event.target)) return
          event.preventDefault()
          goBack()
        }
        const onPointer = () => { keyboardInput.current = false }
        document.addEventListener('keydown', onEscape)
        document.addEventListener('pointerdown', onPointer, true)
        return () => {
          document.removeEventListener('keydown', onEscape)
          document.removeEventListener('pointerdown', onPointer, true)
        }
      }, [goBack])

      const onKeyDown = useCallback((event) => {
        if (engine.composing || event.nativeEvent?.isComposing || event.keyCode === 229) return
        if (detail || event.target.closest?.('button')) return
        if (event.defaultPrevented) return
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          keyboardMove.current = cursor < rows.length - 1
          store.patch(current => ({ cursor: Math.min(Math.max(0, rows.length - 1), current.cursor + 1) }))
          return
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          keyboardMove.current = cursor > 0
          store.patch(current => ({ cursor: Math.max(0, current.cursor - 1) }))
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          if (detail !== undefined) return
          activate(rows[cursor])
          return
        }
        if (event.key === 'Tab') {
          event.preventDefault()
          const at = TABS.indexOf(tab)
          const step = event.shiftKey ? -1 : 1
          switchTab(TABS[(at + step + TABS.length) % TABS.length])
          return
        }
      }, [activate, cursor, detail, rows, tab])

      const status = state.index ?? payload?.status
      const progress = status?.progress
      const indexing = status?.phase === 'syncing' || status?.phase === 'loading'

      const backLabel = detail?.parent ? t.backFile : detail ? t.backResults : t.backSearch
      const detailTitle = detail && (detail.item.relPath || detail.item.title || detail.item.plugin || detail.item.sessionId)
      return h(React.Fragment, null,
        h('div', { className: 'dgs-page-head' },
          h('h1', { className: 'dgs-page-title' }, t.title)),
        h('div', { className: 'dgs-seg' },
          TABS.map((key) => h('button', {
            key,
            type: 'button',
            className: 'dgs-seg-btn',
            'data-active': String(tab === key),
            'aria-pressed': tab === key,
            onClick: () => {
              switchTab(key)
              // Keyboard activation hands focus back so arrows/Enter keep
              // driving the results; a pointer click leaves the search field
              // unfocused so it does not light up.
              if (keyboardInput.current) inputRef.current?.focus()
            },
          },
          h('span', null, t.tabs[key]),
          counts[key] > 0 ? h('span', { className: 'dgs-seg-count' }, String(counts[key])) : null))),
        h('div', { className: 'dgs-search' },
          h(SearchIcon, { size: 16 }),
          h('input', {
            ref: inputRef,
            className: 'dgs-input',
            value: query,
            placeholder: t.placeholder,
            onCompositionStart: () => { engine.composing = true },
            onCompositionEnd: event => { engine.composing = false; setQuery(event.target.value) },
            onChange: (event) => setQuery(event.target.value),
            onKeyDown,
            spellCheck: false,
            autoComplete: 'off',
            'aria-label': t.title,
          }),
          query.length > 0
            ? h('button', {
              className: 'dgs-icon-btn dgs-clear-btn',
              'aria-label': t.clear,
              type: 'button',
              title: t.clear,
              onClick: clearQuery,
            }, h(CloseIcon, { size: 15 }))
            : null),
        h('div', { className: 'dgs-page-nav' },
          detail || query.length > 0 ? h('button', {
            className: 'dgs-link dgs-return', type: 'button',
            title: backLabel + ' (Esc)', 'aria-label': backLabel, onClick: goBack,
          }, h(IconBack, { size: 14 }), t.back) : null,
          detail !== undefined
            ? h('h2', { className: 'dgs-detail-head', title: detailTitle }, detailTitle)
            : h('div', { className: 'dgs-status' },
              h('span', null, query.trim().length === 0
                ? t.filters.statusIdle
                : state.pending ? t.searching
                : payload?.scope === 'all' && narrowed ? `${t.tabs.sessions} ${counts.sessions} · ${t.tabs.files} ${counts.files}`
                : payload?.scope && payload.scope !== 'all'
                  ? `${t.tabs[tab]} ${counts[tab]}`
                  : t.filters.statusHits(counts.sessions, counts.files, counts.resources, counts.settings)),
              h('span', { className: 'dgs-status-right' }, indexing
                ? t.indexHint(progress?.done ?? 0, progress?.total ?? 0)
                : status ? t.filters.indexed(status.indexed) : '')),
          detail !== undefined || tab === 'resources' || tab === 'settings'
            ? null
            : h(FilterRow, { state, t, onChange: applyFilters, onReset: clearFilters })),
        h('div', {
          className: 'dgs-body',
          ref: listRef,
          role: detail ? 'region' : 'listbox',
          onScroll: event => { if (!detail) resultScroll.current = event.currentTarget.scrollTop },
          onKeyDown,
        }, h(SearchBody, { state, t, ctx })),
        state.notice
          ? h('div', { className: 'dgs-notice' },
            h('span', null, state.notice),
            h('button', { className: 'dgs-link', type: 'button', onClick: () => store.set({ notice: undefined }) }, t.close))
          : null,
        h('div', { className: 'dgs-footer' },
          h('span', null, detail ? t.detailKeys : query ? t.keyboardHint : t.idleKeys),
          detail?.result?.scope === 'other' ? h('span', null, t.previewHint) : null))
    }

    /**
     * Sits in a Session-scoped header seat and does two jobs:
     *  - reports its own measured position, so floating surfaces land inside
     *    the conversation area instead of over the window title bar;
     *  - its unmount means the Session or the panel changed, which closes the
     *    floating window and drops stale find highlights.
     */
    function SessionWatcher({ sessionId }) {
      const ref = useRef(null)
      useLayoutEffect(() => {
        mountedSession = sessionId
        const measure = () => {
          const node = ref.current
          if (!node) return
          try {
            const rect = node.getBoundingClientRect()
            if (rect.bottom <= 0) return
            // The utilities seat sits left of the header's own action buttons;
            // step right by that gap so the bar hugs the content edge.
            const baseRight = rect.right > window.innerWidth * 0.5
              ? Math.round(window.innerWidth - rect.right)
              : ANCHOR_FALLBACK.right
            const right = Math.max(20, baseRight - 50)
            const top = Math.round(rect.bottom + CONTENT_TOP_GAP)
            const current = store.get().anchor
            if (current.top !== top || current.right !== right) store.set({ anchor: { top, right } })
          } catch {
            // A detached node keeps the last measured anchor.
          }
        }
        measure()
        window.addEventListener('resize', measure)
        const timer = setInterval(measure, 700)
        return () => {
          window.removeEventListener('resize', measure)
          clearInterval(timer)
          if (mountedSession === sessionId) mountedSession = undefined
          const old = finder
          if (old?.id === sessionId) setTimeout(() => {
            if (finder === old && mountedSession !== sessionId) stopFind()
          }, 0)
        }
      }, [sessionId])
      return h('span', {
        ref,
        'data-dgs-ui': 'anchor',
        'aria-hidden': true,
        style: { display: 'inline-block', width: 1, height: 1, opacity: 0, pointerEvents: 'none' },
      })
    }

    function SearchPage({ ctx }) {
      const state = useStore()
      const t = copyOf(ctx)
      useLayoutEffect(() => {
        // Entering the page also refreshes a stale result set.
        openSearch('page')
      }, [])
      return h(React.Fragment, null,
        h('style', { key: 'dgs-style' }, STYLE),
        h('div', { className: 'dgs-page', 'data-dgs-ui': 'page' },
          h('div', { className: 'dgs-page-inner' },
            h(SearchChrome, { state, t, ctx }))))
    }

    // The header can stay mounted when another session view is selected.
    // Only expose the overlay while its own main transcript is visible.
    function FindBar({ ctx }) {
      const state = useStore()
      const sessionId = state.find.sessionId
      const [visible, setVisible] = useState(false)
      useLayoutEffect(() => {
        if (!sessionId) return
        let frame
        const check = () => {
          frame = undefined
          setVisible(mountedSession === sessionId && Boolean(mainFlow()))
        }
        const schedule = () => {
          if (frame === undefined) frame = requestAnimationFrame(check)
        }
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true, attributes: true,
          attributeFilter: ['hidden', 'inert', 'aria-hidden', 'data-active', 'aria-selected'] })
        check()
        schedule()
        window.addEventListener('resize', schedule)
        return () => {
          observer.disconnect()
          window.removeEventListener('resize', schedule)
          if (frame !== undefined) cancelAnimationFrame(frame)
        }
      }, [sessionId])
      if (!visible || !sessionId || mountedSession !== sessionId) return null
      return h(FindControls, { key: sessionId, state, t: copyOf(ctx) })
    }

    function FindControls({ state, t }) {
      const [draft, setDraft] = useState(null)
      const editing = draft !== null
      const input = useRef(null)
      const magnifier = useRef(null)
      useLayoutEffect(() => {
        if (editing) {
          input.current?.focus()
          input.current?.select()
        }
      }, [editing])

      const finish = () => {
        setDraft(null)
        magnifier.current?.focus()
      }
      const submit = () => {
        if (!editing) setDraft(state.find.query)
        else if (searchCurrentSession(state.find.sessionId, draft)) finish()
        else input.current?.focus()
      }
      return h(React.Fragment, null,
        h('style', { key: 'dgs-style' }, STYLE),
        h('div', {
          className: 'dgs-find',
          'data-dgs-ui': 'find',
          role: 'search',
          style: { top: String(state.anchor.top) + 'px', right: String(state.anchor.right + 48) + 'px' },
        },
          h('button', { type: 'button', className: 'dgs-icon-btn', ref: magnifier,
            title: editing ? t.findSubmit : t.findEdit, 'aria-label': editing ? t.findSubmit : t.findEdit,
            onClick: submit }, h(SearchIcon, { size: 14 })),
          editing ? h('input', {
            ref: input, className: 'dgs-find-input', value: draft,
            'aria-label': t.findEdit, placeholder: t.findEdit, maxLength: 256,
            spellCheck: false, autoComplete: 'off',
            onChange: event => setDraft(event.target.value),
            onKeyDown: event => {
              event.stopPropagation()
              if (event.nativeEvent?.isComposing || event.keyCode === 229) return
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.preventDefault()
                if (event.key === 'Escape') finish()
                else submit()
              }
            },
          }) : h('span', { className: 'dgs-find-query', title: state.find.query }, state.find.query),
          !editing && h('span', { className: 'dgs-find-count', 'aria-live': 'polite' },
            state.find.total > 0 ? `${state.find.index}/${state.find.total}` : state.find.note === t.findNone ? '0/0' : '…'),
          !editing && state.find.note && !state.find.excerpt ? h('span', { className: 'dgs-find-note' }, state.find.note) : null,
          !editing && state.find.excerpt ? h('div', { className: 'dgs-excerpt', role: 'status' },
            h('div', { className: 'dgs-find-note' }, state.find.note),
            h(Highlight, state.find.excerpt)) : null,
          !editing && h('button', {
            className: 'dgs-icon-btn',
            type: 'button',
            disabled: !state.find.total,
            title: t.findPrev,
            'aria-label': t.findPrev,
            onClick: () => stepFind(-1),
          }, h(CaretIcon, { up: true })),
          !editing && h('button', {
            className: 'dgs-icon-btn',
            type: 'button',
            disabled: !state.find.total,
            title: t.findNext,
            'aria-label': t.findNext,
            onClick: () => stepFind(1),
          }, h(CaretIcon, {})),
          h('button', {
            className: 'dgs-icon-btn',
            type: 'button',
            title: editing ? t.findCancel : t.findClose,
            'aria-label': editing ? t.findCancel : t.findClose,
            onClick: editing ? finish : stopFind,
          }, h(CloseIcon, { size: 13 }))))
    }

    function SidebarGlyph({ size }) {
      // Return the SVG itself, like the shipped panel icons do: a wrapper with
      // percentage sizing followed the host container and drifted out of line.
      // The host owns the active colour, so the glyph inherits `currentColor`.
      const edge = typeof size === 'number' && size > 0 ? size : 16
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('circle', { cx: 11, cy: 11, r: 6.8, stroke: 'currentColor', strokeWidth: 1.9 }),
        h('path', { d: 'M16 16 20.6 20.6', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' }))
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'uiConversation'],
      apply(ctx) {
        store.set({ copy: copyOf(ctx) })
        let disposeLocale
        try {
          disposeLocale = ctx.locale?.subscribe?.(() => store.set({ copy: copyOf(ctx) }))
        } catch {
          disposeLocale = undefined
        }

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, props => h(SearchPage, { ...props, ctx })))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 60,
          label: () => copyOf(ctx).panelLabel,
        }, props => h(SidebarGlyph, props)))

        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'global-search.session-watch',
          order: 90,
        }, props => h(SessionWatcher, { sessionId: props.sessionId })))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'global-search.find',
          order: 60,
        }, () => h(FindBar, { ctx })))

        if (typeof ctx.effect === 'function') {
          ctx.effect(() => () => {
            cancelSearch()
            stopFind()
            if (typeof disposeLocale === 'function') disposeLocale()
          })
        }
      },
    }
  },
})
