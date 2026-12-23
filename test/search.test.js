import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Catalog } from '../lib/catalog.js'
import { SessionIndex } from '../lib/session-index.js'
import { collectMatches, findSession } from '../lib/session-find.js'
import { readPreview, searchFiles } from '../lib/file-search.js'
import { buildSnippet, parseQuery, scoreText } from '../lib/text.js'
import { apply } from '../lib/index.js'

async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dgs-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('terms must all match, literal phrase ranks higher', () => {
  const query = parseQuery('会话 西瓜')
  assert.equal(scoreText('会话内容', query).score, 0)
  assert.ok(scoreText('会话 西瓜', query).score > scoreText('西瓜和会话', query).score)
})

test('a snippet ending at the last character keeps its entire highlight', () => {
  const text = '前'.repeat(60) + '中文'
  const snippet = buildSnippet(text, [[60, 62]])
  assert.equal(snippet.text.slice(...snippet.ranges[0]), '中文')
})

test('title outranks body, respects filters and archived status', () => {
  const idx = new SessionIndex({})
  idx.archived.add('title')
  for (const [id, title, type, text] of [
    ['tool', '', 'tool/result', '项目复盘'],
    ['user', '', 'user/message', '项目复盘'],
    ['title', '项目复盘', 'assistant/message', '其他内容'],
  ]) idx.sessions.set(id, { id, title, header: {}, docs: [{ seq: 1, type, text, time: 30 }] })
  const hits = idx.search('项目复盘').sessions
  assert.deepEqual(hits.map(item => item.sessionId), ['title', 'user', 'tool'])
  assert.ok(hits[0].titleOnly && hits[0].archived)
  assert.equal(idx.search('复盘', { filters: { eventTypes: ['user'] } }).total, 1)
  assert.equal(idx.search('复盘', { filters: { sinceMs: 31 } }).total, 0)
  assert.equal(idx.search('复盘', { filters: { archived: 'no' } }).total, 2)
  assert.equal(idx.event('title', -1).around[0].text, '其他内容')
})

test('restore and re-archive are reflected in searches and file references before the next index sync', () => {
  const registry = { archivedSessionIds: ['demo'] }
  const idx = new SessionIndex({ workspaceRegistry: registry })
  idx.sessions.set('demo', { id: 'demo', header: {}, docs: [{ seq: 1, type: 'user/message', text: 'a.txt' }] })
  for (const archived of [true, false, true]) {
    registry.archivedSessionIds = archived ? ['demo'] : []
    assert.equal(idx.search('a.txt').sessions[0].archived, archived)
    assert.equal(idx.sessionsMentioning('a.txt')[0].archived, archived)
  }
})

test('rename with unchanged message revision, including beyond the first batch', async () => {
  const ids = Array.from({ length: 205 }, (_, i) => String(i))
  const idx = new SessionIndex({
    sessionPersistence: { list: () => ids.map(id => ({ header: { id }, revision: 1 })) },
    sessionQuery: {
      listSessions: () => ids.map(id => ({ header: { id } })),
      readTitleSnapshots: batch => batch.map(sessionId => ({
        sessionId, status: 'fulfilled', value: { title: { title: '新标题' + sessionId } },
      })),
    },
  })
  idx.writeCache = async () => {}
  for (const id of ids) idx.sessions.set(id, { id, revision: '1', header: {}, docs: [], title: '旧标题' })
  await idx.sync()
  assert.equal(idx.search('新标题204').total, 1)
  assert.equal(idx.search('旧标题').total, 0)
})

test('raw recovery keeps tool arguments out of chat and retries without caching degraded data', async t => {
  const cacheDir = await temp(t)
  const header = { id: 'demo' }
  const events = [
    { type: 'assistant/message', data: { message: { content: [
      { type: 'text', text: 'reply' }, { type: 'tool-call', name: 'read', arguments: 'needle' },
    ] } } },
    { type: 'tool/call', data: { name: 'read', arguments: 'needle' } },
    { type: 'user/message', data: { source: { kind: 'notice' }, content: 'needle' } },
    { type: 'user/message', surfaceOp: { op: 'replace' }, data: { content: 'needle' } },
    { type: 'user/message', data: { content: 'needle' } },
  ].map((event, seq) => ({ ...event, seq }))
  const records = events.map(({ type, seq }) => ({ type, seq, surface: 'current' }))
  let recover = true
  let reads = 0
  const sessionQuery = {
    listSessions: () => [{ header }],
    readSession() {
      if (recover) throw new Error('replay failed')
      return { events }
    },
    listEvents: () => records,
    readEvent({ seq }) {
      reads++
      return { target: events[seq], events: events.slice(seq, seq + 3) }
    },
    readTitleSnapshots: () => [{ sessionId: 'demo', status: 'fulfilled', value: { title: { title: 'renamed' } } }],
  }
  const idx = new SessionIndex({ sessionQuery, cacheDir, sessionPersistence: { list: () => [{ header, revision: 1 }] } })
  await idx.sync()
  assert.equal(reads, 2)
  const hit = idx.search('needle').sessions[0]
  assert.equal(hit.matches, 1)
  assert.equal(hit.otherMatches, 2)
  assert.deepEqual(await readdir(cacheDir), [])
  const recovered = await findSession(sessionQuery, 'demo', 'needle')
  assert.deepEqual(recovered.chat.map(row => row.seq), [4])
  const semantic = { ...sessionQuery, listEvents: undefined,
    filterEvents: () => records.map(record => ({ ...record, text: 'needle' })) }
  assert.deepEqual((await collectMatches(semantic, 'demo', 'needle')).totals, { chat: 1, other: 2 })
  const original = idx.sessions.get('demo')
  const read = sessionQuery.readEvent
  sessionQuery.readEvent = req => {
    if (req.seq >= 3) throw new Error('window failed')
    return read(req)
  }
  await idx.sync()
  assert.equal(idx.sessions.get('demo'), original)
  assert.deepEqual(await readdir(cacheDir), [])
  recover = false
  await idx.sync()
  assert.deepEqual(await readdir(cacheDir), ['demo.json'])
  assert.deepEqual(await findSession(sessionQuery, 'demo', 'needle'), recovered)
})

test('only unclassified v5 cache entries need rebuilding', async t => {
  const cacheDir = await temp(t)
  for (const [id, chat] of [['valid', true], ['tool', false], ['stale', null]]) {
    await writeFile(join(cacheDir, id + '.json'), JSON.stringify({
      v: 5, id, header: { id }, docs: [[1, 'assistant/message', 0, 'current', 'needle', chat]],
    }))
  }
  const idx = new SessionIndex({ cacheDir })
  await idx.loadCache()
  assert.deepEqual([...idx.sessions.keys()].sort(), ['tool', 'valid'])
})

test('UI settings survive filtering, secrets never enter config search or detail', async () => {
  const cat = new Catalog({ configEditor: { configuration: () => [{
    name: 'theme-demo', id: 'demo', override: {
      apiKey: 'sensitive-test', authData: [{ password: 'sensitive-test', region: '华东' }],
      headers: { Authorization: 'sensitive-test' }, request: 'https://example.test/?token=sensitive-test',
    },
  }] } })
  cat.buildUiEntries = async () => [{ id: 'ui:demo', kind: 'setting-ui', title: '暗色主题',
    fields: [], lowerTitle: '暗色主题', lowerBody: 'dark', lowerDescription: 'theme', english: 'Dark', description: 'theme' }]
  await cat.ensure()
  assert.equal(cat.search('暗色主题').settings[0].id, 'ui:demo')
  assert.equal(cat.search('dark').settings[0].id, 'ui:demo')
  assert.equal(cat.search('华东').settings.length, 1)
  assert.equal(cat.search('sensitive-test').settings.length, 0)
  assert.doesNotMatch(JSON.stringify(cat.detail('config:demo')), /sensitive-test/)
})

test('exact filename after 24 body matches wins, multi-word file terms must all match', async t => {
  const dir = await temp(t)
  const roots = [{ id: 'w', path: dir }]
  for (let i = 0; i < 24; i++) await writeFile(join(dir, 'a' + i + '.txt'), 'target.txt')
  await writeFile(join(dir, 'target.txt'), '西瓜\n会话')
  const result = await searchFiles(roots, 'target.txt', { limit: 12, deadlineMs: 10000 })
  assert.equal(result.total, 25)
  assert.equal(result.files[0].name, 'target.txt')
  assert.equal(result.files.length, 12)
  assert.equal((await searchFiles(roots, '会话 香蕉')).files.length, 0)
  assert.equal((await searchFiles(roots, '会话 西瓜')).files.length, 1)
  assert.equal((await searchFiles(roots, '会话', { deadlineMs: -1 })).truncated, true)
  assert.equal(await readPreview(roots, join(dir, '..', 'outside.txt')), undefined)
  assert.equal((await readPreview(roots, join(dir, 'target.txt'), 2)).text, '西瓜\n…')
})

test('host serves every match once across pages and expires old result sets', async t => {
  const dir = await temp(t)
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  t.after(() => { if (old === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = old })
  const routes = new Map()
  const records = Array.from({ length: 95 }, (_, i) => ({ header: { id: String(i) } }))
  await mkdir(join(dir, 'memory'))
  await apply({
    webServer: { register(route) { routes.set(route.path.split('/').pop(), route.handler); return () => {} } },
    effect: fn => t.after(fn()),
    sessionQuery: { listSessions: () => records, readSession: () => ({ events: [
      { data: { content: '分页测试'.repeat(43) }, type: 'user/message', seq: 1 },
      { data: { message: { content: '分页工具' } }, type: 'tool/result', seq: 2 },
    ] }) },
    workspaceRegistry: { list: () => [{ id: 'demo', title: 'Demo', path: dir }] },
  })
  async function call(path, body) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      socket: { remoteAddress: '127.0.0.1' }, method: 'POST', headers: { 'x-dsh-global-search': '1' },
    })
    let result
    await routes.get(path)(req, { writeHead(code) { assert.equal(code, 200) }, end(data) { result = JSON.parse(data) } })
    return result
  }
  for (let i = 0; i < 500 && (await call('status', {})).index.phase !== 'ready'; i++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  const status = await call('status', {})
  assert.equal(status.index.indexed, 95)
  assert.equal(status.workspaces[0].id, 'demo')
  const target = join(dir, '分页测试')
  await writeFile(target, 'demo')
  const related = await call('detail', { kind: 'file', path: target })
  assert.equal(related.relatedSessionTotal, 95)
  assert.equal(related.sessions.length, 5)
  assert.ok(related.sessions.every(row => row.matches === 43 && row.otherMatches === 0))
  const first = await call('query', { query: '分页', kinds: ['sessions'] })
  assert.equal(first.scanned, 0)
  assert.equal(first.totals.sessions, 95)
  assert.equal(first.sessions.length, 12)
  assert.equal(first.sessions[0].matches, 43)
  const matchRequest = { kind: 'session-matches', sessionId: first.sessions[0].sessionId, query: '分页' }
  const page = await call('detail', matchRequest)
  assert.deepEqual(page.totals, { chat: 43, other: 1 })
  assert.equal(page.items.length, 40)
  assert.equal(page.items[0].context, undefined)
  const preview = await call('detail', { ...matchRequest, token: page.token, includeContext: true })
  assert.ok(preview.items[0].context.text.length > page.items[0].text.length)
  const last = await call('detail', { ...matchRequest, page: 1, token: page.token })
  assert.equal(last.token, page.token)
  assert.deepEqual(last.items.map(row => row.number), [41, 42, 43])
  assert.equal(last.items[0].occurrence, 40)
  assert.equal(last.positions[0].count, 43)
  const refresh = await call('detail', { ...matchRequest, kind: 'session-find' })
  assert.deepEqual(refresh.chat, last.positions)
  const filtered = await call('detail', { ...matchRequest, kind: 'session-find', filters: { eventTypes: ['assistant'] } })
  assert.deepEqual(filtered.chat, [])
  const tools = await call('detail', { ...matchRequest, scope: 'other', token: page.token })
  assert.equal(tools.items[0].seq, 2)
  assert.equal(tools.items[0].type, 'tool/result')
  assert.deepEqual(tools.positions, [])
  const all = [...first.sessions]
  const next = { group: 'sessions', snapshot: first.snapshot }
  for (const offset of [12, 52, 92]) all.push(...(await call('query', { ...next, offset })).rows)
  assert.equal(new Set(all.map(item => item.sessionId)).size, 95)
  await call('query', { query: '其他', kinds: ['sessions'] })
  assert.ok((await call('query', next)).expired)
  const resume = { query: '分页', kinds: ['sessions'], visible: { sessions: 52 } }
  assert.equal((await call('query', resume)).sessions.length, 52)
  const resumed = await call('query', { ...resume, more: 'sessions' })
  assert.deepEqual(resumed.sessions, all.slice(0, 92))
  const tail = await call('query', { ...next, snapshot: resumed.snapshot, offset: 92 })
  assert.deepEqual(tail.rows, all.slice(92))
})
