import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { findExcerpt, findSession } from '../lib/session-find.js'

const text = value => ({ type: 'text', text: value })
const user = (seq, value) => ({ seq, type: 'user/message', data: { source: { kind: 'user' }, content: [text(value)] } })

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
  assert.deepEqual(result.chat, [{ seq: 1, count: 2 }, { seq: 2, count: 1 }, { seq: 4004, count: 100 }])
  assert.deepEqual(result.other, [{ seq: 3, count: 1 }])
  const last = await findExcerpt(api, 'demo', '鲸鱼', 4004, 99)
  assert.equal(last.text.slice(...last.ranges[0]), '鲸鱼')
  assert.equal(await findExcerpt(api, 'demo', '鲸鱼', 4004, 100), null)
})

// Exercise the real Web module factory with simulated DSH services, without
// registering a panel, opening a desktop app or reading a user's sessions.
function client(extra = {}) {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let api
  const mock = {
    window: { __ModuleLoader__: { load(module) { api = module.factory(() => ({})) } } },
    AbortController, setTimeout, clearTimeout, ...extra,
  }
  runInNewContext(source.replace('    // ---------- rendering ----------',
    `    return { ensureLoaded, targetsFor, rangesIn, startFind, stepFind, stopFind,
        searchCurrentSession, centerMatch, mainFlow, store, mount: id => { mountedSession = id } }`), mock)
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
