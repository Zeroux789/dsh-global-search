import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { collectMatches, findExcerpt, findSession, matchPage } from '../lib/session-find.js'
import { SessionIndex } from '../lib/session-index.js'

const text = value => ({ type: 'text', text: value })
const user = (seq, value) => ({ seq, type: 'user/message', data: { source: { kind: 'user' }, content: [text(value)] } })

test('cards, context pages and filters agree on whole-message occurrences, excluding tools', async () => {
  const events = [
    user(1, '前文'), user(2, '鲸鱼、鲸鱼'), user(3, '后文'),
    { seq: 4, type: 'tool/call', data: { name: '鲸鱼', arguments: '鲸鱼' } },
    { seq: 5, type: 'assistant/message', data: { message: { content: [
      text('x'.repeat(4100) + '鲸鱼'.repeat(85)), { type: 'tool-call', arguments: '鲸鱼' },
    ] } } },
    { seq: 6, type: 'user/message', data: { source: { kind: 'notice' }, content: [text('鲸鱼')] } },
  ].map(event => ({ ...event, time: event.seq * 100 }))
  const sessionQuery = { readSession: async () => ({ events }) }
  const idx = new SessionIndex({ sessionQuery })
  idx.writeCache = async () => {}
  await idx.buildOne({ header: { id: 'demo' } }, '1')
  const card = idx.search('鲸鱼').sessions[0]
  assert.equal(card.matches, 87)
  assert.equal(card.otherMatches, 3)
  const all = await collectMatches(sessionQuery, 'demo', '鲸鱼')
  assert.deepEqual(all.totals, { chat: 87, other: 3 })
  const list = [0, 40, 80].flatMap(offset => matchPage(all, 'chat', offset).items)
  assert.equal(list.length, 87)
  assert.equal(list[0].before, '前文')
  assert.equal(list[0].after, '后文')
  assert.deepEqual(list[1].ranges, [[3, 5]])
  assert.equal(list[40].number, 41)
  assert.equal(list[40].seq, 5)
  assert.equal(list[40].occurrence, 38)
  for (const row of list) assert.equal(row.text.slice(...row.ranges[0]), '鲸鱼')
  for (const filters of [{ sinceMs: 300 }, { untilMs: 400 }, { eventTypes: ['assistant'] }, { eventTypes: ['tool'] }]) {
    const filtered = idx.search('鲸鱼', { filters }).sessions[0]
    const result = await collectMatches(sessionQuery, 'demo', '鲸鱼', filters)
    assert.equal(result.totals.chat, filtered.matches)
    assert.equal(result.totals.other, filtered.otherMatches)
  }
})

test('a session click opens the context page, then row 41 navigates to the selected repeat', async () => {
  const item = { kind: 'session', sessionId: 'demo', title: '模拟会话', matches: 50, otherMatches: 0 }
  const opened = []
  const ctx = { uiWorkspace: { openSession: id => opened.push(id) } }
  const api = client({ fetch: async (url, opts) => {
    const body = JSON.parse(opts.body)
    assert.equal(body.kind, 'session-matches')
    return { ok: true, json: async () => ({
      ok: true, kind: body.kind, totals: { chat: 50, other: 0 }, scope: 'chat',
      page: 1, pages: 2, positions: [{ seq: 3, count: 2, needle: '词' }, { seq: 9, count: 48, needle: '词' }],
      items: [{ number: 41, role: 'user', seq: 9, occurrence: 38, needle: '词', text: '词', ranges: [[0, 1]] }],
    }) }
  } })
  api.store.set({ query: '词', payload: { sessions: [item] } })
  api.activateItem(item, ctx, api.COPY.zh)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(opened, [])
  const detail = api.store.get().detail
  const tree = api.MatchList({ detail, ctx, t: api.COPY.zh })
  const button = tree.children.find(node => node?.props?.className === 'dgs-match-item').children[0]
  button.props.onClick()
  assert.deepEqual(opened, ['demo'])
  assert.equal(api.store.get().find.total, 50)
  assert.equal(api.store.get().find.index, 41)
  api.stepFind(1)
  assert.equal(api.store.get().find.index, 42)
  api.stopFind()
})

function nodes(tree) {
  if (!tree?.tag) return []
  return [tree, ...tree.children.flatMap(nodes)]
}

test('index completion replaces results without clearing rows, counts or the keyboard selection', async () => {
  const session = id => ({ kind: 'session', sessionId: id })
  const first = { scope: 'all', filters: { sinceMs: 100 }, status: { phase: 'syncing' },
    sessions: [session('a'), session('b')], totals: { sessions: 2 } }
  const final = { status: { phase: 'ready' }, sessions: [session('c'), ...first.sessions], totals: { sessions: 3 } }
  let release
  const delayed = new Promise(resolve => { release = resolve })
  const requests = []
  const api = client({ fetch: async (url, opts) => {
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ index: final.status }) }
    requests.push(JSON.parse(opts.body))
    await delayed
    return { ok: true, json: async () => final }
  } })
  api.store.set({ surface: 'page', query: '词', payload: first, cursor: 1, index: first.status })
  const states = []
  api.store.subscribe(() => states.push(api.store.get()))
  const refresh = api.refreshIndex(0)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(api.store.get().payload, first)
  assert.equal(api.store.get().pending, false)
  assert.deepEqual(requests[0].filters, first.filters)
  release()
  await refresh
  assert.equal(api.store.get().payload, final)
  assert.equal(api.store.get().cursor, 2)
  assert.ok(states.every(s => s.payload?.totals.sessions >= 2 && !s.pending))
  assert.equal(api.store.get().history.length, 0)
})

const sessionRows = n => Array.from({ length: n }, (_, i) => ({ kind: 'session', sessionId: String(i) }))
const readyIndex = { phase: 'ready' }
const response = data => ({ ok: true, json: async () => data })
const partial = () => ({ scope: 'all', snapshot: 'old', status: { phase: 'syncing' },
  sessions: sessionRows(12), totals: { sessions: 100 }, filters: { archived: 'no' } })

test('index completion is remembered until Back or returning to the sessions tab', async () => {
  for (const detail of [true, false]) {
    let queries = 0
    const api = client({ fetch: async url => {
      if (url.endsWith('/status')) return response({ index: readyIndex })
      queries++
      return response({ sessions: sessionRows(12), status: readyIndex, totals: { sessions: 150 } })
    } })
    api.store.set({ surface: 'page', tab: detail ? 'all' : 'files', query: 'demo', payload: partial(),
      detail: detail ? { item: {}, parent: { item: {} } } : undefined })
    await api.refreshIndex(0)
    if (detail) api.leaveDetail()
    assert.equal(queries, 0)
    if (detail) api.leaveDetail()
    else api.switchTab('sessions')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(queries, 1)
    assert.equal(api.store.get().payload.totals.sessions, 150)
  }
})

test('paging and index completion work in either order without losing a page', async () => {
  for (const pagingFirst of [true, false]) {
    let release
    const wait = new Promise(resolve => { release = resolve })
    const requests = []
    const api = client({ fetch: async (url, opts) => {
      if (url.endsWith('/status')) return response({ index: readyIndex })
      const body = JSON.parse(opts.body)
      requests.push(body)
      await wait
      return response(body.snapshot ? { rows: sessionRows(52).slice(12) }
        : { snapshot: 'ready', status: readyIndex, totals: { sessions: 105 }, sessions: sessionRows(body.visible.sessions) })
    } })
    api.store.set({ surface: 'page', tab: 'sessions', query: 'demo', payload: partial() })
    const first = pagingFirst ? api.loadMore('sessions') : api.refreshIndex(0)
    await new Promise(resolve => setImmediate(resolve))
    const second = pagingFirst ? api.refreshIndex(0) : api.loadMore('sessions')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(requests.length, 1)
    release()
    await Promise.all([first, second])
    assert.equal(requests.length, 2)
    assert.equal(requests.find(r => r.snapshot).snapshot, pagingFirst ? 'old' : 'ready')
    const state = api.store.get()
    assert.equal(state.payload.sessions.length, 52)
    assert.equal(state.payload.totals.sessions, 105)
    assert.equal(state.paging, false)
  }
})

test('an expired page refreshes the same filtered scope and keeps existing rows visible', async () => {
  const requests = []
  const api = client({ fetch: async (url, opts) => {
    const body = JSON.parse(opts.body)
    requests.push(body)
    if (body.snapshot) return response({ expired: true })
    return response({ sessions: sessionRows(92), status: readyIndex, snapshot: 'new' })
  } })
  const payload = { ...partial(), sessions: sessionRows(52), files: Array(12), status: readyIndex }
  api.store.set({ query: 'demo', tab: 'sessions', cursor: 37, payload })
  const lengths = []
  api.store.subscribe(() => lengths.push(api.store.get().payload?.sessions.length))
  await api.loadMore('sessions')
  assert.equal(requests[0].offset, 52)
  assert.equal(requests[1].more, 'sessions')
  assert.equal(requests[1].kinds, undefined)
  assert.deepEqual(requests[1].filters, payload.filters)
  assert.equal(requests[1].visible.sessions, 52)
  assert.equal(requests[1].visible.files, 12)
  assert.ok(lengths.every(n => n >= 52))
  assert.equal(api.store.get().payload.sessions.length, 92)
  assert.equal(api.store.get().cursor, 37)
  assert.equal(api.store.get().paging, false)
})

test('selection follows file paths and resource IDs or clears if the selected result disappears', () => {
  const api = client()
  const file = path => ({ kind: 'file', path })
  const resource = id => ({ kind: 'resource', id })
  const payload = { files: [file('a'), file('b')], resources: [resource('a')] }
  const next = { files: [file('b'), file('c')], resources: [resource('b'), resource('a')] }
  const state = { ...api.store.get(), payload }
  assert.equal(api.restoredCursor({ ...state, cursor: 1 }, next), 0)
  assert.equal(api.restoredCursor({ ...state, cursor: 2 }, next), 3)
  assert.equal(api.restoredCursor({ ...state, cursor: 0 }, next), -1)
})

test('today and a single calendar day use the same local midnight boundaries', () => {
  const now = new Date(2026, 11, 22, 10).getTime()
  const api = client({ Date: class extends Date { static now() { return now } } })
  const filters = api.store.get().filters
  const today = api.hostFilters({ ...filters, time: 'today' })
  assert.equal(today.sinceMs, new Date(2026, 11, 22).getTime())
  assert.equal(today.untilMs, new Date(2026, 11, 23).getTime() - 1)
  assert.deepEqual(today, api.hostFilters({ ...filters, from: now, to: now }))
  assert.equal(api.hostFilters({ ...filters, time: 'week' }).sinceMs, now - 7 * 86400000)
})

test('an older background query cannot overwrite a new keyword or clear its results', async () => {
  let release
  const delayed = new Promise(resolve => { release = resolve })
  const api = client({ fetch: async (url, opts) => {
    const { query } = JSON.parse(opts.body)
    if (query === 'old') await delayed
    return { ok: true, json: async () => ({ snapshot: query, sessions: [], status: { phase: 'ready' } }) }
  } })
  api.store.set({ query: 'old', payload: { scope: 'all', snapshot: 'first' } })
  const stale = api.runSearch('old', { refresh: true })
  api.store.set({ query: 'new' })
  await api.runSearch('new')
  release()
  await stale
  assert.equal(api.store.get().payload.snapshot, 'new')
})

test('Back and eligible filters share the bar directly below the input, above scrolling content', () => {
  const api = client({}, {
    useRef: current => ({ current }), useMemo: fn => fn(), useCallback: fn => fn,
    useLayoutEffect() {}, useEffect() {},
  })
  for (const tab of ['all', 'sessions', 'files', 'resources', 'settings']) {
    for (const detail of [undefined, { item: { title: '长标题'.repeat(90) } }, { item: {}, parent: { item: {} } }]) {
      const state = { ...api.store.get(), query: '关键词', tab, detail }
      const page = api.SearchChrome({ state, ctx: {}, t: api.COPY.zh })
      const children = page.children.filter(Boolean)
      const input = children.findIndex(node => node.props?.className === 'dgs-search')
      const nav = children[input + 1]
      assert.equal(nav.props.className, 'dgs-page-nav')
      assert.equal(nav.children[0].props.className, 'dgs-link dgs-return')
      const filters = nav.children.at(-1)
      if (!detail && ['all', 'sessions', 'files'].includes(tab)) {
        assert.equal(filters.tag.name, 'FilterRow')
        assert.equal(filters.tag(filters.props).props.className, 'dgs-filters')
      } else assert.equal(filters, null)
      assert.equal(children[input + 2].props.className, 'dgs-body')
    }
  }
})

test('Back and Escape leave details first, then clear the query without leaving search', () => {
  let escape
  const document = { body: {}, addEventListener(key, handler) { if (key === 'keydown') escape = handler } }
  const api = client({ document, fetch: async () => ({ ok: false }) }, {
    useRef: current => ({ current }), useMemo: fn => fn(), useCallback: fn => fn,
    useLayoutEffect() {}, useEffect: fn => fn(),
  })
  const filters = { ...api.store.get().filters, time: 'week' }
  const history = ['鲸鱼']
  const payload = { sessions: [], scope: 'all' }
  const detail = { item: { title: '模拟会话' } }
  const render = () => nodes(api.SearchChrome({ state: api.store.get(), ctx: {}, t: api.COPY.zh }))
  const back = tree => tree.find(node => node.props?.className?.includes('dgs-return'))
  for (const keyboard of [false, true]) {
    let focused = false
    api.store.set({ surface: 'page', query: '鲸鱼', tab: 'sessions', history, filters, payload, detail })
    const activate = tree => {
      const input = tree.find(node => node.tag === 'input')
      input.props.ref.current = {
        focus: () => { focused = true },
        closest: () => ({ getClientRects: () => [{}] }),
      }
      if (!keyboard) return back(tree).props.onClick()
      const event = { key: 'Escape', target: document.body, preventDefault() {} }
      const current = api.store.get()
      escape({ ...event, isComposing: true })
      escape({ ...event, defaultPrevented: true })
      assert.equal(api.store.get(), current)
      escape(event)
    }
    activate(render())
    assert.equal(api.store.get().detail, undefined)
    assert.equal(api.store.get().query, '鲸鱼')
    assert.equal(api.store.get().payload, payload)
    activate(render())
    const state = api.store.get()
    assert.equal(focused, true)
    assert.equal(state.surface, 'page')
    assert.equal(state.query, '')
    assert.equal(state.payload, undefined)
    assert.equal(state.tab, 'sessions')
    assert.equal(state.filters, filters)
    assert.equal(state.history, history)
    assert.equal(back(render()), undefined)
  }
})

test('archived matches expand in place and only the independent restore button opens the selected hit', async () => {
  const events = [user(1, '例子'), user(2, '例子' + '中'.repeat(320) + '例子')]
  const snapshot = await collectMatches({ readSession: async () => ({ events }) }, 'demo', '例子')
  const item = { kind: 'session', sessionId: 'demo', archived: true, otherMatches: 0 }
  const calls = []
  const ctx = { uiWorkspace: {
    unarchiveSession: id => calls.push(['restore', id]),
    openSession: id => calls.push(['open', id]),
  } }
  let expanded = null
  const api = client({ fetch: async (url, opts) => {
    const body = JSON.parse(opts.body)
    return { ok: true, json: async () => ({
      ok: true, kind: body.kind, page: 0, pages: 1,
      positions: snapshot.groups.chat.map(({ seq, count, needle }) => ({ seq, count, needle })),
      ...matchPage(snapshot, 'chat', 0, 40, body.includeContext),
    }) }
  } }, { useState: () => [expanded, value => { expanded = value }] })
  const t = api.COPY.zh
  api.store.set({ query: '例子', payload: { sessions: [item] } })
  api.activateItem(item, ctx, t)
  await new Promise(resolve => setImmediate(resolve))
  const rows = () => nodes(api.MatchList({ detail: api.store.get().detail, t, ctx }))
    .filter(node => node.tag === 'article')
  const row = () => nodes(rows()[2])
  const toggle = () => row().find(node => node.props?.['aria-expanded'] !== undefined)
  const restore = () => row().find(node => node.children.includes(t.restoreJump))
  const excerpt = () => row().find(node => node.tag.name === 'Highlight').props
  assert.equal(rows().length, 3)
  assert.ok(rows().every(node => !node.props.onClick))
  assert.equal(nodes(rows()[0]).filter(node => node.tag === 'button').length, 1)
  assert.equal(restore().props.disabled, false)
  const initial = excerpt().text
  toggle().props.onClick()
  assert.equal(toggle().props['aria-expanded'], true)
  assert.ok(excerpt().text.length > initial.length)
  assert.equal(excerpt().ranges[0][0], events[1].data.content[0].text.lastIndexOf('例子'))
  toggle().props.onClick()
  assert.equal(excerpt().text, initial)
  assert.deepEqual(calls, [])
  const click = restore().props.onClick
  const pending = click()
  assert.ok(row().some(node => node.tag === 'button' && node.props.disabled))
  await Promise.all([pending, click()])
  assert.deepEqual(calls, [['restore', 'demo'], ['open', 'demo']])
  assert.equal(api.store.get().find.index, 3)
  api.stopFind()
})

test('archive preview survives a failed restore and going back prevents late navigation', async () => {
  const api = client()
  const t = api.COPY.zh
  const item = { kind: 'session', archived: true, titleOnly: true, sessionId: 'demo' }
  const detail = { item, result: { ok: true, kind: 'session', event: { around: [] } } }
  let opens = 0
  const ctx = { uiWorkspace: {
    unarchiveSession: async () => { throw new Error('offline') },
    openSession: () => { opens++ },
  } }
  api.store.set({ detail })
  const button = () => nodes(api.DetailPane({ detail, t, ctx })).find(node => node.tag === 'button')
  assert.equal(button().children[0], t.restore)
  await button().props.onClick()
  assert.equal(api.store.get().detail, detail)
  assert.match(api.store.get().notice, /offline/)
  assert.equal(button().props.disabled, false)
  ctx.uiWorkspace.unarchiveSession = async () => {}
  const pending = button().props.onClick()
  api.leaveDetail()
  await pending
  assert.equal(opens, 0)
  assert.equal(api.store.get().detail, undefined)
})

test('tool previews show the highlighted context without opening or restoring a conversation', async () => {
  const events = [
    user(1, '报告'),
    { type: 'tool/call', seq: 2, time: 100, data: { name: 'read', arguments: '报告.md' } },
    { type: 'tool/result', seq: 3, time: 200, data: { message: { content: [
      text('前'.repeat(240) + '状态\r\n  报告' + '后'.repeat(340)),
    ] } } },
  ]
  const snapshot = await collectMatches({ readSession: async () => ({ events }) }, 'demo', '报告')
  const result = { ...matchPage(snapshot, 'other'), page: 0, pages: 1, positions: [] }
  assert.equal(result.items[0].toolName, 'read')
  assert.equal(result.items[1].type, 'tool/result')
  assert.ok(result.items[1].text.includes('状态\n报告'))
  const phrase = await collectMatches({ readSession: async () => ({ events }) }, 'demo', '状态 报告')
  const excerpt = matchPage(phrase, 'other').items[0]
  assert.equal(excerpt.text.slice(...excerpt.ranges[0]), '状态\n报告')
  assert.ok(result.items[1].text.length > 400)
  for (const hit of result.items) assert.equal(hit.text.slice(...hit.ranges[0]), '报告')
  const api = client()
  const tool = { kind: 'tool-call', anchorSeq: 2, data: { root: { seq: 3 } } }
  assert.equal(api.targetsFor({ nodes: [tool] }, result.items).size, 0)
  const t = api.COPY.zh
  for (const archived of [false, true]) {
    const detail = { item: { kind: 'session', archived }, result }
    const list = nodes(api.MatchList({ detail, ctx: {}, t }))
    const controls = list.filter(node => node.tag === 'button')
    assert.deepEqual(controls.map(node => node.children[0]), [t.chatHits(1), t.otherHits(2)])
    assert.equal(controls[1].props['aria-pressed'], true)
    const cards = list.filter(node => node.tag.name === 'ToolPreview').map(node => node.tag(node.props))
    assert.equal(cards.length, 2)
    assert.ok(cards.every(card => card.tag === 'article'))
    const contents = cards.flatMap(nodes)
    assert.ok(contents.every(node => !node.props?.onClick && node.tag !== 'button'))
    assert.ok(contents.some(node => node.children.includes('read')))
    assert.ok(contents.some(node => node.children.includes(t.toolKinds['tool/result'])))
    assert.equal(contents.filter(node => node.tag.name === 'Highlight').length, 2)
  }
})

test('file references count literal occurrences separately and use the same filename for navigation', async () => {
  const name = 'Test notes.md'
  const tool = (seq, args) => ({ seq, type: 'tool/call', data: { name: 'read', arguments: args } })
  const events = [
    tool(1, name),
    user(2, 'test NOTES.md and src/Test notes.md'),
    user(3, 'Test the draft in notes.md'),
    user(4, name),
    tool(5, 'Test notes.md '.repeat(2) + 'x'.repeat(1300)),
  ].map(event => ({ ...event, time: event.seq * 100 }))
  const sessionQuery = { readSession: async () => ({ events }) }
  const idx = new SessionIndex({ sessionQuery })
  idx.writeCache = async () => {}
  await idx.buildOne({ header: { id: 'demo' } }, '1')
  const [hit] = idx.sessionsMentioning(name)
  assert.equal(hit.matches, 3)
  assert.equal(hit.otherMatches, 3)
  assert.equal(hit.partialOther, true)
  assert.equal(hit.seq, 4)
  const result = { ok: true, kind: 'file', file: { path: name }, sessions: [hit], relatedSessionTotal: 7 }
  const detail = { item: { kind: 'file', name }, result }
  const requests = []
  const api = client({ fetch: async (url, opts) => {
    requests.push(JSON.parse(opts.body))
    return response({ ok: true, chat: [] })
  } })
  const ctx = { uiWorkspace: { openSession: id => assert.equal(id, 'demo') } }
  const tree = nodes(api.DetailPane({ detail, ctx, t: api.COPY.zh }))
  assert.ok(tree.some(node => node.children.includes('共 7 个 · 显示前 1 个')))
  assert.ok(tree.some(node => node.children.includes('正文 3 处 · 工具等 ≥3 处')))
  tree.find(node => node.props?.className === 'dgs-related-row').props.onClick()
  const request = requests[0]
  assert.equal(request.kind, 'session-find')
  assert.equal(request.query, name)
  assert.equal(request.filters.literal, true)
  const found = await findSession(sessionQuery, 'demo', request.query, request.filters)
  assert.deepEqual(found.chat.map(row => [row.seq, row.count]), [[2, 2], [4, 1]])
  assert.equal((await collectMatches(sessionQuery, 'demo', name)).totals.chat, 4)
})

test('file references prefer chat, with a reversible preview for tool-only matches', async () => {
  const events = [
    user(1, 'chat.txt'),
    { seq: 2, type: 'tool/call', time: 200, data: { name: 'read', arguments: 'chat.txt tool.txt' } },
  ]
  const sessionQuery = { readSession: async () => ({ events }) }
  const idx = new SessionIndex({ sessionQuery })
  idx.writeCache = async () => {}
  await idx.buildOne({ header: { id: 'demo' } }, '1')
  const chat = idx.sessionsMentioning('chat.txt')[0]
  assert.equal(chat.previewOnly, false)
  assert.equal(chat.seq, 1)
  const item = idx.sessionsMentioning('tool.txt')[0]
  assert.equal(item.previewOnly, true)
  assert.equal(item.matches, 0)
  assert.equal(item.otherMatches, 1)
  const requests = []
  const api = client({ fetch: async (url, opts) => {
    requests.push(JSON.parse(opts.body))
    return { ok: true, json: async () => ({ ok: true, scope: 'other', totals: { chat: 0, other: 1 } }) }
  } })
  const parent = { item: { kind: 'file', name: 'tool.txt' }, result: {
    ok: true, kind: 'file', file: { path: 'tool.txt' }, sessions: [{ ...item, archived: true }],
  } }
  const payload = { sessions: [] }
  api.store.set({ detail: parent, query: 'txt', payload })
  const tree = nodes(api.DetailPane({ detail: parent, ctx: {}, t: api.COPY.zh }))
  assert.ok(tree.some(node => node.children.includes('工具等 1 处 · 仅预览')))
  tree.find(node => node.props?.className === 'dgs-related-row').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(requests[0].query, 'tool.txt')
  assert.equal(requests[0].scope, 'other')
  assert.deepEqual(requests[0].filters.eventTypes, ['tool'])
  assert.equal(requests[0].filters.literal, true)
  assert.equal(api.store.get().detail.result.scope, 'other')
  assert.equal(api.store.get().payload, payload)
  api.leaveDetail()
  assert.equal(api.store.get().detail, parent)
})

test('model replacements never hide original chat or supply extra navigation targets', async () => {
  const assistant = seq => ({ seq, type: 'assistant/message', data: { message: { content: [text('原文')] } } })
  const replace = (startSeq, endSeq) => ({ op: 'replace', startSeq, endSeq })
  const events = [
    { ...user(1, '原文'), surfaceOp: 'append' },
    { ...assistant(2), surfaceOp: 'append' },
    { ...user(3, '原文摘要'), surfaceOp: replace(1, 2) },
    { ...assistant(4), surfaceOp: replace(3, 3) },
    { ...user(5, '原文'), surfaceOp: 'append' },
  ]
  let classifications = 0
  const api = {
    readSession: async () => ({ events }),
    readEvent: async ({ seq }) => ({ target: events[seq - 1] }),
    listEvents: async () => {
      classifications++
      return events.map(({ seq }) => ({ seq, surface: seq < 4 ? 'shadowed' : 'current' }))
    },
  }
  const idx = new SessionIndex({ sessionQuery: api })
  idx.writeCache = async () => {}
  await idx.buildOne({ header: { id: 'demo' } }, '1')
  const card = idx.search('原文').sessions[0]
  assert.equal(card.matches, 3)
  assert.equal(card.seq, 5)
  assert.equal(idx.search('原文摘要').total, 0)
  assert.deepEqual(idx.sessions.get('demo').docs.map(doc => doc.surface), ['shadowed', 'shadowed', 'current'])
  const snapshot = await collectMatches(api, 'demo', '原文')
  assert.deepEqual(matchPage(snapshot).items.map(hit => hit.seq), [1, 2, 5])
  assert.deepEqual((await findSession(api, 'demo', '原文')).chat.map(hit => hit.seq), [1, 2, 5])
  assert.equal(await findExcerpt(api, 'demo', '原文', 4, 0), null)
  assert.equal(classifications, 1)
  api.listEvents = async () => { throw new Error('offline') }
  await idx.buildOne({ header: { id: 'demo' } }, '2')
  assert.equal(idx.search('原文').sessions[0].matches, 3)
})

test('count occurrences beyond both global caps, omitting reasoning and duplicate tool arguments', async () => {
  const events = [
    user(1, 'a'.repeat(4100) + '鲸鱼 鲸鱼'),
    { seq: 2, type: 'assistant/message', data: { message: { content: [
      text('鲸鱼'), { type: 'reasoning', text: '鲸鱼' }, { type: 'tool-call', arguments: '鲸鱼' },
    ] } } },
    { seq: 3, type: 'tool/call', data: { name: 'demo', arguments: '鲸鱼' } },
    ...Array.from({ length: 4000 }, (_, i) => user(4 + i, '无关')),
    user(4004, '鲸鱼'.repeat(100)),
  ]
  const api = { readSession: async () => ({ events }), readEvent: async () => ({ target: events.at(-1) }) }
  const result = await findSession(api, 'demo', '鲸鱼')
  assert.deepEqual(result.chat, [
    { seq: 1, count: 2, needle: '鲸鱼' }, { seq: 2, count: 1, needle: '鲸鱼' },
    { seq: 4004, count: 100, needle: '鲸鱼' },
  ])
  assert.deepEqual(result.other, [{ seq: 3, count: 1, needle: '鲸鱼' }])
  const last = await findExcerpt(api, 'demo', '鲸鱼', 4004, 99)
  assert.equal(last.text.slice(...last.ranges[0]), '鲸鱼')
  assert.equal(await findExcerpt(api, 'demo', '鲸鱼', 4004, 100), null)
})

// Exercise the real Web module factory with simulated DSH services, without
// registering a panel, opening a desktop app or reading a user's sessions.
function client(extra = {}, hooks = {}) {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let api
  const mock = {
    window: { __ModuleLoader__: { load(module) { api = module.factory(() => ({
      Fragment: 'fragment',
      createElement: (tag, props, ...children) => ({ tag, props, children: children.flat() }),
      useState: initial => [initial, () => {}], ...hooks,
    })) } } },
    AbortController, setTimeout, clearTimeout, ...extra,
  }
  runInNewContext(source.replace('    // ---------- rendering ----------',
    `    return { ensureLoaded, targetsFor, rangesIn, startFind, stepFind, stopFind, refreshIndex, runSearch, verifyLanding,
        loadMore, switchTab, hostFilters, restoredCursor, searchCurrentSession, centerMatch, mainFlow, store,
        activateItem, leaveDetail, SearchChrome, MatchList, DetailPane, COPY,
        mount: id => { mountedSession = id } }`), mock)
  return api
}

test('loadThrough handles a pending prepend, skips loaded history and reports a soft failure', async () => {
  const { ensureLoaded } = client()
  const calls = []
  let first = 300
  const state = { openState: 'open', hasMore: true, loadingOlder: true, historyLoadStatus: 'pendingConsumption' }
  const binding = {
    eventSource: { getSnapshot: () => ({ entries: [{ event: { seq: first } }] }) },
    session: {
      getSnapshot: () => state,
      consumeOlder() { state.loadingOlder = false; state.historyLoadStatus = 'idle'; first = 200 },
      async loadThrough(seq) { calls.push(seq); if (seq > 10) first = 50 },
    },
  }
  assert.equal(await ensureLoaded(binding, 90, () => true), true)
  assert.equal(await ensureLoaded(binding, 170, () => true), true)
  assert.equal(await ensureLoaded(binding, 9, () => true), false)
  assert.equal(await ensureLoaded(binding, 3, () => false), false)
  assert.deepEqual(calls, [90, 9])
})

test('settled assistant uses the final seq and the query can span inline Markdown nodes', () => {
  const wrapper = {}
  const nodes = ['找 A+', 'B 和 a+b'].map(nodeValue => ({ nodeValue, parentElement: {
    closest: selector => selector === '[data-chat-node-key]' ? wrapper : null,
  } }))
  const api = client({
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] } },
      createRange: () => ({
        setStart(node, offset) { this.from = [nodes.indexOf(node), offset] },
        setEnd(node, offset) { this.to = [nodes.indexOf(node), offset] },
      }),
    },
  })
  const chat = { nodes: [{ key: 'assistant', anchorSeq: 20, data: { finalNode: { seq: 30 } } }] }
  assert.equal(api.targetsFor(chat, [{ seq: 30 }]).get('assistant')[0].seq, 30)
  const ranges = api.rangesIn(wrapper, 'A+B')
  assert.equal(ranges.length, 2)
  assert.deepEqual(ranges[0].from, [0, 2])
  assert.deepEqual(ranges[0].to, [1, 1])
})

test('mixed phrase and AND matches keep the query, highlights, filters and current occurrence on refresh', async () => {
  const query = 'foo bar'
  const messages = ['foo x bar foo', 'bar plus foo', 'foo bar and foo', 'foo', 'foo bar']
  const events = messages.map((value, i) => ({ ...user(i + 1, value), time: i === 4 ? 1 : 100 }))
  const sessionQuery = {
    readSession: async () => ({ events }),
    readEvent: async ({ seq }) => ({ target: events[seq - 1] }),
  }
  const filters = { sinceMs: 50, eventTypes: ['user'] }
  const idx = new SessionIndex({ sessionQuery })
  idx.writeCache = async () => {}
  await idx.buildOne({ header: { id: 'demo' } }, '1')
  const item = idx.search(query, { filters }).sessions[0]
  assert.equal(item.matches, 4)
  const snapshot = await collectMatches(sessionQuery, 'demo', query, filters)
  assert.equal(snapshot.totals.chat, 4)
  const snippet = await findExcerpt(sessionQuery, 'demo', query, 1, 1)
  assert.deepEqual(snippet.ranges, [[10, 13]])
  assert.equal(await findExcerpt(sessionQuery, 'demo', query, 4, 0), null)

  const highlights = new Map()
  const elements = messages.map((value, i) => ({
    dataset: { chatNodeKey: String(i + 1) }, value,
    closest(selector) { return selector === '[data-chat-node-key]' ? this : null },
    scrollIntoView() {},
  }))
  const flow = { closest: () => null, getClientRects: () => [{}], querySelectorAll: () => elements }
  const chat = { nodes: events.map(({ seq }) => ({ key: String(seq), anchorSeq: seq })) }
  const binding = { session: { getSnapshot: () => ({ openState: 'open', hasMore: false }) } }
  const ctx = {
    uiWorkspace: { openSession() {} },
    sessions: { binding: () => binding },
    uiConversation: { binding: () => ({ target: () => ({ getSnapshot: () => chat }) }) },
  }
  const requests = []
  const api = client({
    fetch: async (url, opts) => {
      const body = JSON.parse(opts.body)
      requests.push(body)
      const positions = await findSession(sessionQuery, 'demo', body.query, body.filters)
      const result = body.kind === 'session-matches'
        ? { ...matchPage(snapshot), positions: positions.chat, page: 0, pages: 1 } : positions
      return { ok: true, json: async () => ({ ok: true, ...result }) }
    },
    CSS: { highlights }, Highlight: class extends Set { constructor(...items) { super(items) } },
    NodeFilter: { SHOW_TEXT: 4 }, setTimeout: fn => setImmediate(fn),
    document: {
      querySelectorAll: () => [flow],
      createTreeWalker(element) {
        const parts = [{ nodeValue: element.value, parentElement: element, isConnected: true }]
        return { nextNode: () => parts.shift() }
      },
      createRange: () => ({
        setStart(node, from) { this.startContainer = node; this.from = from },
        setEnd(node, to) { this.value = node.nodeValue.slice(this.from, to) },
        getBoundingClientRect: () => ({}), getClientRects: () => [{}],
      }),
    },
  })
  const flush = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)) }
  const state = () => api.store.get().find
  const check = (index, total) => {
    assert.deepEqual([state().query, state().index, state().total], [query, index, total])
    assert.deepEqual([...highlights.get('dgs-find')].map(range => range.value).sort(),
      ['foo', 'foo', 'foo', 'foo bar'])
  }
  api.mount('demo')
  api.store.set({ query, payload: { sessions: [item], filters } })
  api.activateItem(item, ctx, api.COPY.zh)
  await flush()
  const list = api.MatchList({ detail: api.store.get().detail, t: api.COPY.zh, ctx })
  nodes(list).filter(node => node.props?.className === 'dgs-match-row')[1].props.onClick()
  await flush()
  check(2, 4)
  assert.equal(api.searchCurrentSession('demo', state().query), true)
  await flush()
  check(2, 4)
  api.stepFind(2)
  await flush()
  check(4, 4)
  events.push({ ...user(6, 'bar then foo'), time: 110 })
  api.searchCurrentSession('demo', 'foo   bar')
  await flush()
  check(4, 5)
  assert.deepEqual(requests.at(-1).filters, filters)
  api.searchCurrentSession('demo', 'foo')
  await flush()
  assert.equal(requests.at(-1).filters, undefined)
  assert.deepEqual([state().query, state().index, state().total], ['foo', 1, 8])
  api.stopFind()
})

test('a late history page highlights the exact occurrence inside the selected message', async () => {
  const highlights = new Map()
  const jumps = []
  let base = 100
  const element = {
    dataset: { chatNodeKey: 'answer' },
    closest: selector => selector === '[data-chat-node-key]' ? element : null,
    scrollIntoView: options => jumps.push(options.behavior),
  }
  const flow = { closest: () => null, getClientRects: () => [{}], querySelectorAll: () => [element] }
  const api = client({
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, chat: [{ seq: 4, count: 2 }], other: [] }) }),
    CSS: { highlights }, Highlight: class extends Set { constructor(...items) { super(items) } },
    NodeFilter: { SHOW_TEXT: 4 },
    setTimeout: fn => setImmediate(fn),
    document: {
      querySelectorAll: () => [flow],
      createTreeWalker() {
        const nodes = [{ nodeValue: '目标和目标', parentElement: element, isConnected: true }]
        return { nextNode: () => nodes.shift() }
      },
      createRange: () => ({
        setStart(node, pos) { this.startContainer = node; this.offset = pos },
        setEnd() {}, getBoundingClientRect: () => ({}), getClientRects: () => [{}],
      }),
    },
  })
  const binding = {
    eventSource: { getSnapshot: () => ({ entries: [{ event: { seq: base } }] }) },
    session: {
      getSnapshot: () => ({ openState: 'open', hasMore: true }),
      async loadThrough(seq) { jumps.push(seq); base = 1 },
    },
  }
  const chat = { nodes: [{ key: 'answer', anchorSeq: 4 }] }
  const ctx = {
    sessions: { binding: () => binding },
    uiConversation: { binding: () => ({ target: () => ({ getSnapshot: () => chat }) }) },
  }
  api.mount('demo')
  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve))
  }
  await api.startFind(ctx, { sessionId: 'demo', seq: 4 }, '目标')
  await flush()
  assert.equal(highlights.get('dgs-find').size, 2)
  assert.equal([...highlights.get('dgs-find-current')][0].offset, 0)
  api.stepFind(1)
  await flush()
  assert.equal([...highlights.get('dgs-find-current')][0].offset, 3)
  assert.deepEqual(jumps, [4, 'smooth', 'smooth'])
  api.stopFind()
  assert.equal(highlights.size, 0)
})

test('a folded target goes straight to the matching excerpt without polling the DOM', async () => {
  let probes = 0
  const element = { dataset: { chatNodeKey: 'answer' }, closest: selector => selector.includes('data-turn-process-hidden') ? {} : null }
  const root = { closest: () => null, getClientRects: () => [{}], querySelectorAll: () => { probes++; return [element] } }
  const api = client({
    setTimeout: fn => setImmediate(fn), clearTimeout: clearImmediate,
    document: { querySelectorAll: () => [root] },
    fetch: async (url, opts) => {
      const { query, seq, occurrence } = JSON.parse(opts.body)
      return { ok: true, json: async () => ({ ok: true, excerpt: { query, seq, occurrence } }) }
    },
  })
  const binding = { session: { getSnapshot: () => ({ openState: 'open', hasMore: false }) } }
  const ctx = {
    sessions: { binding: () => binding },
    uiConversation: { binding: () => ({ target: () => ({
      getSnapshot: () => ({ nodes: [{ key: 'answer', anchorSeq: 5 }] }),
    }) }) },
  }
  api.mount('demo')
  await api.startFind(ctx, { sessionId: 'demo', seq: 5, occurrence: 1,
    positions: [{ seq: 5, count: 2, needle: 'foo' }] }, 'foo bar')
  for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve))
  assert.equal(probes, 1)
  assert.deepEqual(api.store.get().find.excerpt, { query: 'foo bar', seq: 5, occurrence: 1 })
  api.stopFind()
})

test('binding and a stalled history load share a deadline and late completion cannot scroll', async () => {
  let now = 0
  let finish
  const stuck = new Promise(resolve => { finish = resolve })
  const binding = {
    eventSource: { getSnapshot: () => ({ entries: [{ event: { seq: 100 } }] }) },
    session: { getSnapshot: () => ({ openState: 'open', hasMore: true }), loadThrough: () => stuck },
  }
  let lateReads = 0
  const ctx = {
    sessions: { binding: () => now < 1200 ? undefined : binding },
    uiConversation: { binding: () => { lateReads++ } },
  }
  const api = client({
    Date: { now: () => now },
    setTimeout: (fn, ms) => setImmediate(() => { now += ms; fn() }),
    clearTimeout: clearImmediate,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, excerpt: { text: '目标' } }) }),
  })
  api.mount('demo')
  await api.startFind(ctx, { sessionId: 'demo', seq: 1, positions: [{ seq: 1, count: 1 }] }, '目标')
  for (let i = 0; i < 100 && !api.store.get().find.excerpt; i++) await new Promise(resolve => setImmediate(resolve))
  assert.equal(now, 4500)
  assert.equal(api.store.get().find.excerpt.text, '目标')
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(lateReads, 0)
  api.stopFind()
})

test('navigation wraps by occurrence and ignores a superseded history load', async () => {
  const requests = []
  let finish
  const delayed = new Promise(resolve => { finish = resolve })
  const api = client({ fetch: async (url, opts) => {
    const body = JSON.parse(opts.body)
    if (body.kind === 'session-excerpt') requests.push([body.seq, body.occurrence])
    return { ok: true, json: async () => ({
      ok: true, chat: [{ seq: 10, count: 2 }, { seq: 80, count: 1 }], other: [{ seq: 90, count: 1 }],
      excerpt: { text: '测试', ranges: [[0, 2]] },
    }) }
  } })
  const binding = {
    eventSource: { getSnapshot: () => ({ entries: [{ event: { seq: 60 } }] }) },
    session: { getSnapshot: () => ({ openState: 'open', hasMore: true }), loadThrough: () => delayed },
  }
  api.mount('demo')
  await api.startFind({ sessions: { binding: () => binding } }, { sessionId: 'demo', seq: 10 }, '测试')
  const state = () => api.store.get().find
  assert.equal(state().total, 3)
  api.stepFind(1)
  assert.equal(state().index, 2)
  api.stepFind(1)
  assert.equal(state().index, 3)
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests, [[80, 0]])
  assert.equal(state().excerpt.text, '测试')
  api.stepFind(1)
  assert.equal(state().index, 1)
  api.stepFind(-1)
  assert.equal(state().index, 3)
  api.stopFind()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(state().active, false)
})

test('after history prepends, only a settled and displaced match is recentered once', () => {
  const callbacks = new Map()
  const listeners = new Map()
  const scrolls = []
  const root = { closest: () => null, getClientRects: () => [{}] }
  const api = client({
    setTimeout(fn) { callbacks.set(fn, fn); return fn },
    clearTimeout(fn) { callbacks.delete(fn) },
    document: {
      querySelectorAll: () => [root],
      addEventListener(type, fn) { listeners.set(type, fn) },
      removeEventListener(type) { listeners.delete(type) },
    },
  })
  const tick = () => {
    const fn = callbacks.values().next().value
    if (fn) { callbacks.delete(fn); fn() }
  }
  const scroller = {
    isConnected: true, scrollHeight: 2400, clientHeight: 600, scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0 }),
    scrollTo({ top }) { scrolls.push(top); this.scrollTop = top },
  }
  const range = {
    startContainer: { isConnected: true }, getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 1090 - scroller.scrollTop, height: 20 }),
  }
  api.mount('demo')
  const start = () => {
    const f = { id: 'demo', controller: new AbortController() }
    api.verifyLanding(f, scroller, range, () => true)
    return f
  }
  start()
  for (const top of [150, 490, 800, 800]) {
    scroller.scrollTop = top
    tick()
  }
  assert.deepEqual(scrolls, [])
  scroller.scrollTop = 90 // host restores the old anchor after a successful jump
  tick()
  tick()
  assert.deepEqual(scrolls, [800])
  assert.equal(callbacks.size, 0)
  assert.equal(listeners.size, 0)
  start()
  for (let i = 0; i < 10; i++) tick()
  assert.equal(callbacks.size, 0)
  assert.equal(listeners.size, 0)
  for (const action of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'next']) {
    const f = start()
    scroller.scrollTop = 100
    tick()
    if (action === 'next') f.controller.abort()
    else listeners.get(action)()
    tick()
    assert.equal(callbacks.size, 0)
    assert.equal(listeners.size, 0)
  }
  assert.deepEqual(scrolls, [800])
})

test('scrolls once to the match inside a long message and respects reduced motion', () => {
  const calls = []
  let reduced = false
  const api = client({
    matchMedia: () => ({ matches: reduced }),
    getComputedStyle: () => ({ overflowY: 'auto' }),
  })
  const root = { parentElement: {
    scrollTop: 100, scrollHeight: 3000, clientHeight: 600,
    getBoundingClientRect: () => ({ top: 50 }),
    scrollTo: ({ top, behavior }) => calls.push([top, behavior]),
  } }
  const range = { getBoundingClientRect: () => ({ top: 950, height: 20 }) }
  api.centerMatch(root, range)
  reduced = true
  api.centerMatch(root, range)
  assert.deepEqual(calls, [[710, 'smooth'], [710, 'instant']])
})

test('magnifier stays in the mounted main conversation and refreshes the keyword', async () => {
  let hidden = false
  const queries = []
  const flow = { closest: () => null, getClientRects: () => [{}], checkVisibility: () => !hidden }
  const api = client({
    document: { querySelectorAll: () => [flow] },
    fetch: async (url, opts) => {
      const { sessionId, query, kind } = JSON.parse(opts.body)
      queries.push([sessionId, query, kind])
      return { ok: true, json: async () => ({ ok: true, chat: [], other: [{ seq: 5, count: 8 }] }) }
    },
  })
  api.mount('demo')
  await api.startFind({}, { sessionId: 'demo' }, '旧词')
  assert.equal(api.searchCurrentSession('demo', '  '), false)
  assert.equal(api.searchCurrentSession('other', '新词'), false)
  hidden = true
  assert.equal(api.mainFlow(), undefined)
  assert.equal(api.searchCurrentSession('demo', '新词'), false)
  hidden = false
  assert.equal(api.searchCurrentSession('demo', ' 新词 '), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(queries, [['demo', '旧词', 'session-find'], ['demo', '新词', 'session-find']])
  assert.equal(api.store.get().find.query, '新词')
  assert.equal(api.store.get().find.total, 0)
  api.stopFind()
})
