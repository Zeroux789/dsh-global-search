import { buildSnippet, collapse, countOccurrences, lower, parseQuery, scoreText } from './text.js'

// Keep tool arguments out of assistant prose. DSH also emits a tool/call
// event for the same arguments. Count them once in the separate scope.
function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter(block => block?.type === 'text').map(block => block.text).join(' ')
}

function project(event) {
  // The chat renders append-origin events even after compaction. Replacement
  // copies belong to model context and have no corresponding chat node.
  if (event.surfaceOp?.op === 'replace') return
  const { type, data } = event
  if (type === 'user/message') {
    return { chat: !data.source || data.source.kind === 'user', text: contentText(data.content) }
  }
  if (type === 'assistant/message') return { chat: true, text: contentText(data.message.content) }
  if (type === 'tool/call') return { chat: false, text: [data.name, data.arguments].join(' ') }
  if (type === 'tool/result') {
    return { chat: false, text: [contentText(data.message.content), data.error?.name,
      data.error?.code, data.error?.message].join(' ') }
  }
  if (type === 'todo/write') return { chat: false, text: data.todos.flatMap(todo => [todo.status, todo.content]).join(' ') }
  if (type === 'turn/end' && data.reason?.kind !== 'completed') {
    return { chat: false, text: [data.reason?.kind, data.reason?.error?.message].join(' ') }
  }
}

export function positionsFor(rows) {
  return rows.map(({ seq, count, needle }) => ({ seq, count, needle }))
}

// Refresh from the same untruncated messages and matching rules as the list.
export async function findSession(queryApi, sessionId, query, filters) {
  const { groups } = await collectMatches(queryApi, sessionId, query, filters)
  return { chat: positionsFor(groups.chat), other: positionsFor(groups.other) }
}

// Only send a short excerpt on demand when the chat renderer hides a match.
export async function findExcerpt(queryApi, sessionId, query, seq, occurrence) {
  const parsed = parseQuery(query)
  if (parsed.empty || !Number.isSafeInteger(seq) || seq < 0 ||
      !Number.isSafeInteger(occurrence) || occurrence < 0) return null
  const { target } = await queryApi.readEvent({ sessionId, seq })
  const text = collapse(project(target)?.text)
  const folded = lower(text)
  const match = matchDocument(folded, parsed)
  if (!match || occurrence >= match.count) return null
  const needle = lower(match.needle)
  let from = 0
  for (let i = 0; i <= occurrence; i++) {
    const at = folded.indexOf(needle, from)
    if (at < 0) return null
    from = at + needle.length
    if (i === occurrence) return buildSnippet(text, [[at, from]], { before: 48, after: 68 })
  }
  return null
}

// Semantic documents merge tool arguments into assistant text and omit
// source/surfaceOp. Recover the raw events in bounded windows instead.
async function* recoverDocuments(api, id) {
  const records = typeof api.listEvents === 'function'
    ? await api.listEvents(id) : await api.filterEvents(id, [])
  let window = new Map()
  let after = 50
  for (const record of records) {
    if (!window.has(record.seq)) {
      const request = { sessionId: id, seq: record.seq, after }
      let page
      try {
        page = await api.readEvent(request)
      } catch (error) {
        if (error?.code !== 'SESSION_QUERY_INVALID_WINDOW') throw error
        after = 0
        page = await api.readEvent({ ...request, after })
      }
      window = new Map((page.events ?? [page.target]).map(event => [event.seq, event]))
    }
    const event = window.get(record.seq)
    if (!event || event.type !== record.type) throw new Error('Session changed during event recovery')
    const doc = eventDocument(event, record.surface)
    if (doc) yield doc
  }
}

function eventDocument(event, surface) {
  const doc = project(event)
  if (!doc?.text) return
  return { seq: event.seq, type: event.type, time: event.time, chat: doc.chat, text: doc.text,
    surface, toolName: event.type === 'tool/call' ? event.data.name : undefined }
}

// Use one projection for global counts, the occurrence list and the find bar.
export async function* sessionDocuments(api, id, { rankSurface = false, onRecovery } = {}) {
  let events
  try {
    events = (await api.readSession(id)).events
    if (!Array.isArray(events)) throw new Error('Missing session events')
  } catch (error) {
    if (typeof api.readEvent !== 'function') throw error
    onRecovery?.()
    yield* recoverDocuments(api, id)
    return
  }
  // Only sorting needs the model surface. Avoid a second read for normal
  // append-only logs and all in-session lookups. A missing label is neutral.
  const replaced = rankSurface && events.some(event => event.surfaceOp?.op === 'replace')
  let labels
  if (replaced && typeof api.listEvents === 'function') {
    try {
      const records = await api.listEvents(id)
      labels = new Map(records.map(record => [record.seq, record.surface]))
    } catch { /* Optional ranking metadata must not prevent indexing. */ }
  }
  for (const event of events) {
    const surface = labels?.get(event.seq) ?? event.surface ??
      (rankSurface && !replaced && event.surfaceOp === 'append' ? 'current' : undefined)
    const doc = eventDocument(event, surface)
    if (doc) yield doc
  }
}

export function bucket(doc) {
  if (doc.chat === false) return 'tool'
  if (doc.type === 'user/message') return 'user'
  if (doc.type === 'assistant/message') return 'assistant'
  return 'tool'
}

export function matchDocument(folded, query) {
  const { score } = scoreText(folded, query)
  if (!score) return undefined
  // For a non-contiguous AND query navigate the first term in qualifying
  // messages. A contiguous phrase always counts as a single occurrence.
  const needle = folded.includes(query.lower) ? query.text : query.text.split(' ')[0]
  return { score, needle, count: countOccurrences(folded, lower(needle), Infinity) }
}

export async function collectMatches(api, sessionId, raw, filters = {}) {
  const query = parseQuery(raw)
  const groups = { chat: [], other: [] }
  const totals = { chat: 0, other: 0 }
  const last = {}
  const pending = {}
  if (!query.empty) {
    for await (const doc of sessionDocuments(api, sessionId)) {
      if (Number.isFinite(filters.sinceMs) && (doc.time ?? 0) < filters.sinceMs) continue
      if (Number.isFinite(filters.untilMs) && (doc.time ?? 0) > filters.untilMs) continue
      const role = bucket(doc)
      if (filters.eventTypes?.length && !filters.eventTypes.includes(role)) continue
      const scope = role === 'tool' ? 'other' : 'chat'
      const text = collapse(doc.text)
      if (!text) continue
      if (pending[scope]) {
        pending[scope].after = text.slice(0, 72)
        pending[scope] = undefined
      }
      // Filenames containing spaces must stay together, even on refresh.
      const folded = lower(text)
      if (filters.literal && !folded.includes(query.lower)) continue
      const match = matchDocument(folded, query)
      if (match) {
        // Keep one line break per whitespace run in logs. Each run still
        // occupies exactly one character, as in the normalized search text.
        const preview = scope === 'other' && /[\r\n]/.test(doc.text)
          ? doc.text.trim().replace(/\s+/g, run => /[\r\n]/.test(run) ? '\n' : ' ')
          : text
        const row = { seq: doc.seq, time: doc.time, role, text: preview, type: doc.type,
          toolName: doc.toolName, count: match.count,
          needle: match.needle, start: totals[scope] }
        if (scope === 'chat' && text.length < 72) {
          row.before = last[scope]
          pending[scope] = row
        }
        totals[scope] += match.count
        groups[scope].push(row)
      }
      last[scope] = text.slice(-72)
    }
  }
  return { groups, totals }
}

// Keep only matching messages on the host. A frequent word can occur tens
// of thousands of times, so materialize snippets for just one page.
export function matchPage(snapshot, scope = 'chat', offset = 0, limit = 40, includeContext = false) {
  const rows = snapshot.groups[scope]
  const items = []
  for (const row of rows) {
    if (row.start + row.count <= offset) continue
    if (items.length >= limit) break
    const text = lower(scope === 'other' ? row.text.replaceAll('\n', ' ') : row.text)
    const needle = lower(row.needle)
    let from = 0
    for (let occurrence = 0; occurrence < row.count && items.length < limit; occurrence++) {
      const at = text.indexOf(needle, from)
      if (at < 0) break
      from = at + needle.length
      if (row.start + occurrence < offset) continue
      const snippet = buildSnippet(row.text, [[at, from]], scope === 'other'
        ? { before: 180, after: 300 } : { before: 64, after: 94 })
      // Archived conversations cannot be opened in place. Give truncated chat
      // hits a longer, still bounded excerpt centred on this exact occurrence.
      if (includeContext && scope === 'chat' && snippet.text !== row.text) {
        snippet.context = buildSnippet(row.text, [[at, from]], { before: 400, after: 600 })
      }
      items.push({ seq: row.seq, occurrence, role: row.role, time: row.time,
        type: row.type, toolName: row.toolName,
        number: row.start + occurrence + 1, needle: row.needle,
        before: row.before, after: row.after, ...snippet })
    }
  }
  return { items, scope, totals: snapshot.totals }
}
