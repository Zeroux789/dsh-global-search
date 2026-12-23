/**
 * Derived, CJK-tolerant index over every logical Session (live and persisted,
 * archived included), built from the official `ctx.sessionQuery` read API.
 *
 * The shipped FTS5 backend tokenizes with `unicode61`, which turns a whole run
 * of CJK ideographs into ONE token, so `会话` does not match `全局搜索会话内容`.
 * This index therefore keeps extracted documents and matches them as literal
 * substrings, which is what Chinese queries need.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { bucket, matchDocument, sessionDocuments } from './session-find.js'
import { join } from 'node:path'
import { collapse, countOccurrences, findRanges, lower, parseQuery, recencyBonus, scoreText, buildSnippet } from './text.js'

const CACHE_VERSION = 5
const CODE_VERSION = 'session-index/v5'
const MAX_OTHER_DOCS = 4000
const DOC_CAP_BY_TYPE = {
  'user/message': 4000,
  'assistant/message': 4000,
  'tool/call': 1200,
  'tool/result': 900,
  'todo/write': 500,
}
const DEFAULT_DOC_CAP = 500
const LIVE_REBUILD_MS = 5000
const TITLE_BATCH = 200

function docCap(type) {
  return DOC_CAP_BY_TYPE[type] ?? DEFAULT_DOC_CAP
}

function compactDoc(doc) {
  const text = collapse(doc.text)
  if (text.length === 0) return null
  const cap = bucket(doc) === 'tool' ? docCap(doc.type) : Infinity
  const capped = text.length > cap ? text.slice(0, cap) : text
  return {
    seq: doc.seq,
    type: doc.type,
    time: doc.time,
    surface: doc.surface,
    text: capped,
    chat: doc.chat,
  }
}

/** One session's derived record. */
function emptyEntry(header) {
  return {
    id: header.id,
    header,
    revision: undefined,
    title: '',
    docs: [],
    builtAt: 0,
    truncated: false,
    error: undefined,
  }
}

export class SessionIndex {
  constructor(options) {
    this.sessionQuery = options.sessionQuery
    this.sessionPersistence = options.sessionPersistence
    this.workspaceRegistry = options.workspaceRegistry
    this.cacheDir = options.cacheDir
    this.logger = options.logger
    this.sessions = new Map()
    this.folded = new WeakMap()
    this.archived = new Set()
    this.phase = 'idle'
    this.progress = { done: 0, total: 0 }
    this.error = undefined
    this.loadedAt = 0
    this.syncedAt = 0
    this.syncPromise = undefined
    this.rerun = false
    this.lastError = undefined
  }

  status() {
    return {
      version: CODE_VERSION,
      phase: this.phase,
      indexed: this.sessions.size,
      docs: [...this.sessions.values()].reduce((total, entry) => total + entry.docs.length, 0),
      progress: this.progress,
      error: this.error,
      lastError: this.lastError,
      loadedAt: this.loadedAt,
      syncedAt: this.syncedAt,
    }
  }

  /** Load the on-disk cache once so a restart is instantly searchable. */
  loadCache() {
    if (!this.cachePromise) this.cachePromise = this.readCache()
    return this.cachePromise
  }

  async readCache() {
    if (this.phase === 'loading' || this.loadedAt > 0) return
    this.phase = 'loading'
    try {
      await mkdir(this.cacheDir, { recursive: true })
      const names = await readdir(this.cacheDir)
      const files = names.filter(name => name.endsWith('.json'))
      this.progress = { done: 0, total: files.length }
      for (const name of files) {
        try {
          const raw = await readFile(join(this.cacheDir, name), 'utf8')
          const parsed = JSON.parse(raw)
          if (parsed?.v !== CACHE_VERSION || typeof parsed.id !== 'string') continue
          // Old semantic fallbacks lacked the explicit chat classification.
          // Rebuild only those sessions, leaving normal v5 caches intact.
          if (parsed.docs?.some(row => typeof row[5] !== 'boolean')) continue
          this.sessions.set(parsed.id, {
            id: parsed.id,
            header: parsed.header,
            revision: parsed.revision,
            title: parsed.title ?? '',
            docs: Array.isArray(parsed.docs) ? parsed.docs.map(row => ({
              seq: row[0], type: row[1], time: row[2], surface: row[3], text: row[4], chat: row[5],
            })) : [],
            builtAt: parsed.builtAt ?? 0,
            truncated: Boolean(parsed.truncated),
            error: undefined,
          })
        } catch {
          // A torn cache file is disposable: the next sync rebuilds it.
        }
        this.progress.done += 1
      }
      this.loadedAt = Date.now()
    } catch (error) {
      this.error = String(error?.message ?? error)
    } finally {
      if (this.phase === 'loading') this.phase = 'idle'
    }
  }

  /** Reconcile the index with the live-preferred corpus. */
  sync(options = {}) {
    if (this.syncPromise) {
      this.rerun = this.rerun || options.force === true
      return this.syncPromise
    }
    this.syncPromise = this.runSync(options).finally(() => {
      this.syncPromise = undefined
      if (this.rerun) {
        this.rerun = false
        void this.sync({ force: true })
      }
    })
    return this.syncPromise
  }

  async runSync(options) {
    if (this.phase === 'idle' || this.phase === 'ready') this.phase = 'syncing'
    let records = []
    try {
      records = await this.sessionQuery.listSessions()
    } catch (error) {
      this.phase = 'idle'
      this.error = String(error?.message ?? error)
      return
    }
    const revisions = new Map()
    try {
      const snapshots = this.sessionPersistence ? await this.sessionPersistence.list() : []
      for (const snapshot of snapshots) revisions.set(snapshot.header.id, String(snapshot.revision))
    } catch {
      // Revisions only optimize rebuilds; absence means rebuild everything.
    }
    const seen = new Set()
    const dirty = []
    for (const record of records) {
      const id = record.header.id
      seen.add(id)
      const revision = record.live ? `live:${record.header.id}` : revisions.get(id) ?? 'unknown'
      const existing = this.sessions.get(id)
      const stale = options.force === true
        || existing === undefined
        || existing.recovered
        || revision === 'unknown'
        || existing.revision !== revision
        || (record.live && Date.now() - existing.builtAt > LIVE_REBUILD_MS)
        || existing.header?.createdAt !== record.header.createdAt
      if (stale) dirty.push({ record, revision })
    }
    for (const id of this.sessions.keys()) {
      if (!seen.has(id)) {
        this.sessions.delete(id)
        void rm(join(this.cacheDir, `${encodeURIComponent(id)}.json`), { force: true }).catch(() => {})
      }
    }

    this.progress = { done: 0, total: dirty.length }
    for (const task of dirty) {
      try {
        await this.buildOne(task.record, task.revision)
      } catch (error) {
        this.lastError = `${task.record.header.id}: ${String(error?.message ?? error)}`
        if (this.logger?.warn) this.logger.warn('global-search: session index failed for %s: %s', task.record.header.id, this.lastError)
      }
      this.progress.done += 1
      await new Promise(resolve => setImmediate(resolve))
    }

    // A rename need not change the message revision.
    const ids = [...this.sessions.keys()]
    for (let at = 0; at < ids.length; at += TITLE_BATCH) {
      await this.fillTitles(ids.slice(at, at + TITLE_BATCH))
    }
    this.syncedAt = Date.now()
    this.phase = 'ready'
    this.error = undefined
  }

  async buildOne(record, revision) {
    const id = record.header.id
    const header = record.header
    const rows = []
    let truncated = false
    let others = 0
    let recovered = false
    const options = { rankSurface: true, onRecovery: () => { recovered = true } }
    for await (const doc of sessionDocuments(this.sessionQuery, id, options)) {
      if (bucket(doc) === 'tool') {
        if (++others > MAX_OTHER_DOCS) { truncated = true; continue }
        if (doc.text.length > docCap(doc.type)) truncated = true
      }
      const compact = compactDoc(doc)
      if (compact) rows.push(compact)
    }
    const entry = emptyEntry(header)
    entry.revision = revision
    entry.docs = rows
    entry.builtAt = Date.now()
    entry.truncated = truncated
    entry.recovered = recovered
    const previous = this.sessions.get(id)
    entry.title = previous?.title ?? ''
    this.sessions.set(id, entry)
    await this.writeCache(entry)
  }

  async writeCache(entry) {
    // Recovery may span several observations. Retry at the next sync and
    // never persist it, including when a later title refresh writes the entry.
    if (entry.recovered) return
    try {
      const payload = {
        v: CACHE_VERSION,
        id: entry.id,
        revision: entry.revision,
        header: entry.header,
        title: entry.title,
        builtAt: entry.builtAt,
        truncated: entry.truncated,
        docs: entry.docs.map(doc => [doc.seq, doc.type, doc.time, doc.surface, doc.text, doc.chat]),
      }
      await writeFile(join(this.cacheDir, `${encodeURIComponent(entry.id)}.json`), JSON.stringify(payload))
    } catch (error) {
      if (this.logger?.debug) this.logger.debug('global-search: cache write failed: %s', String(error?.message ?? error))
    }
  }

  async fillTitles(ids) {
    if (ids.length === 0) return
    if (typeof this.sessionQuery.readTitleSnapshots !== 'function') return
    try {
      const results = await this.sessionQuery.readTitleSnapshots(ids)
      for (const result of results) {
        if (result.status !== 'fulfilled') continue
        const title = result.value?.title?.title
        const entry = this.sessions.get(result.sessionId)
        if (entry === undefined || typeof title !== 'string' || entry.title === title) continue
        entry.title = title
        await this.writeCache(entry)
      }
    } catch {
      // Titles are cosmetic; the fallback below keeps results readable.
    }
  }

  /** Workspace rows for labeling results. */
  workspaces() {
    try {
      const list = this.workspaceRegistry?.list?.() ?? []
      return list.map(space => ({ id: space.id, path: space.path, title: space.title }))
    } catch {
      return []
    }
  }

  /** One indexed document plus its neighbours, for the detail pane. */
  event(sessionId, seq) {
    const entry = this.sessions.get(sessionId)
    if (entry === undefined) return undefined
    const at = entry.docs.findIndex(doc => doc.seq === seq)
    const doc = at >= 0 ? entry.docs[at] : undefined
    const from = Math.max(0, (at >= 0 ? at : entry.docs.length) - 3)
    const around = entry.docs.slice(from, from + 7).map(item => ({
      seq: item.seq,
      type: item.type,
      time: item.time,
      text: item.text,
    }))
    return {
      sessionId,
      title: entry.title || fallbackTitle(entry),
      createdAt: entry.header?.createdAt,
      cwd: entry.header?.cwd,
      seq,
      type: doc?.type,
      time: doc?.time,
      text: doc?.text ?? '',
      around,
    }
  }

  foldedText(doc) {
    let value = this.folded.get(doc)
    if (value === undefined) {
      value = lower(doc.text)
      this.folded.set(doc, value)
    }
    return value
  }

  /** Sessions whose text mentions a literal string (path, name, token). */
  sessionsMentioning(rawNeedle, limit = 5) {
    const needle = lower(collapse(rawNeedle))
    if (!needle) return []
    const archived = this.archiveIds()
    const hits = []
    for (const entry of this.sessions.values()) {
      let matches = 0
      let otherMatches = 0
      let latestChat
      let latestOther
      for (const doc of entry.docs) {
        const count = countOccurrences(this.foldedText(doc), needle, Infinity)
        if (!count) continue
        // The jump target and the find bar both refer to chat occurrences.
        // A tool-only reference opens a read-only preview instead.
        if (bucket(doc) === 'tool') {
          otherMatches += count
          if (!latestOther || (doc.time ?? 0) > (latestOther.time ?? 0)) latestOther = doc
        } else {
          matches += count
          if (!latestChat || (doc.time ?? 0) > (latestChat.time ?? 0)) latestChat = doc
        }
      }
      const target = latestChat ?? latestOther
      if (!target) continue
      hits.push({
        sessionId: entry.id,
        title: entry.title || fallbackTitle(entry),
        createdAt: entry.header?.createdAt,
        cwd: entry.header?.cwd,
        archived: archived.has(entry.id),
        matches,
        otherMatches,
        partialOther: Boolean(entry.truncated),
        previewOnly: !matches,
        seq: target.seq,
        time: target.time,
      })
    }
    hits.sort((a, b) => b.matches - a.matches || b.otherMatches - a.otherMatches || (b.time ?? 0) - (a.time ?? 0))
    return hits.slice(0, limit)
  }

  // Archiving changes independently of message revisions. Refresh membership
  // on each search, retaining the last known state if the registry is offline.
  archiveIds() {
    this.archived = readArchivedIds(this.workspaceRegistry, this.archived)
    return this.archived
  }

  /** Search sessions; returns per-session hits with their best document. */
  search(rawQuery, options = {}) {
    const query = parseQuery(rawQuery)
    if (query.empty) return { sessions: [], total: 0, workspaces: [] }
    const limit = Math.max(1, Math.min(this.sessions.size, options.limit ?? 10))
    const now = Date.now()
    const spaces = this.workspaces()
    const archived = this.archiveIds()
    const filters = options.filters ?? {}
    const workspacePath = filters.workspaceId === undefined
      ? undefined
      : spaces.find(space => space.id === filters.workspaceId)?.path
    const since = Number.isFinite(filters.sinceMs) ? Number(filters.sinceMs) : undefined
    const until = Number.isFinite(filters.untilMs) ? Number(filters.untilMs) : undefined
    const eventTypes = Array.isArray(filters.eventTypes) && filters.eventTypes.length > 0
      ? new Set(filters.eventTypes)
      : undefined
    const hits = []
    for (const entry of this.sessions.values()) {
      if (workspacePath !== undefined && !cwdWithin(entry.header?.cwd, workspacePath)) continue
      const isArchived = archived.has(entry.id)
      if (filters.archived === 'yes' && !isArchived) continue
      if (filters.archived === 'no' && isArchived) continue
      const titleLower = lower(collapse(entry.title))
      const titleHit = !eventTypes && scoreText(titleLower, query).score > 0
      let withinTime = since === undefined && until === undefined
      let best
      let matchedDocs = 0
      let chat = 0
      let other = 0
      for (const doc of entry.docs) {
        if (since !== undefined && (doc.time ?? 0) < since) continue
        if (until !== undefined && (doc.time ?? 0) > until) continue
        withinTime = true
        if (eventTypes !== undefined && !eventTypes.has(bucket(doc))) continue
        // Lowercase once, per document, from the very string that will be
        // snippet-ed, so scores, ranges, and displayed text can never diverge.
        const textLower = this.foldedText(doc)
        const result = matchDocument(textLower, query)
        if (!result) continue
        if (bucket(doc) === 'tool') other += result.count
        else chat += result.count
        matchedDocs += 1
        const weight = { user: 1.4, assistant: 1.15, tool: 0.8 }[bucket(doc)]
        const score = result.score * weight + recencyBonus(doc.time, now) + (doc.surface === 'current' ? 3 : 0)
        const prose = bucket(doc) !== 'tool'
        if (!best || (prose && !best.prose) || (prose === best.prose && score > best.score)) {
          best = { doc, textLower, score, prose }
        }
      }
      if (titleHit && withinTime) {
        const score = titleLower === query.lower ? 480 : titleLower.includes(query.lower) ? 370 : 290
        best = { ...(best ?? { doc: { text: '' }, textLower: '' }), score, titleHit: true }
      }
      if (best === undefined) continue
      const sessionScore = best.score + recencyBonus(entry.header?.createdAt, now) / 2 + Math.min(20, matchedDocs)
      hits.push({ entry, best, matchedDocs, sessionScore, chat, other })
    }
    hits.sort((a, b) => b.sessionScore - a.sessionScore)
    const sessions = hits.slice(0, limit).map((hit) => {
      const doc = hit.best.doc
      const textLower = hit.best.textLower
      const ranges = findRanges(textLower, query.lower)
      const useRanges = ranges.length > 0 ? ranges : query.lowerTerms.flatMap(term => findRanges(textLower, term)).sort((a, b) => a[0] - b[0])
      const snippet = buildSnippet(doc.text, useRanges)
      return {
        kind: 'session',
        sessionId: hit.entry.id,
        title: collapse(hit.entry.title) || fallbackTitle(hit.entry),
        titleRanges: hit.best.titleHit
          ? query.lowerTerms.flatMap(term => findRanges(lower(collapse(hit.entry.title)), term)).sort((a, b) => a[0] - b[0])
          : [],
        titleOnly: hit.matchedDocs === 0,
        findText: query.text,
        createdAt: hit.entry.header?.createdAt,
        cwd: hit.entry.header?.cwd,
        workspace: workspaceOf(hit.entry.header?.cwd, spaces),
        archived: archived.has(hit.entry.id),
        live: undefined,
        matches: hit.chat,
        otherMatches: hit.other,
        partialOther: Boolean(hit.entry.truncated),
        docCount: hit.entry.docs.length,
        seq: doc.seq,
        eventType: doc.type,
        time: doc.time,
        snippet: snippet.text,
        ranges: snippet.ranges,
        score: Math.round(hit.sessionScore),
      }
    })
    return { sessions, total: hits.length, workspaces: spaces }
  }
}

function cwdWithin(cwd, workspacePath) {
  if (typeof cwd !== 'string' || cwd.length === 0) return false
  const normalized = cwd.replace(/[\\/]+$/, '').toLowerCase()
  const base = workspacePath.replace(/[\\/]+$/, '').toLowerCase()
  return normalized === base || normalized.startsWith(`${base}\\`) || normalized.startsWith(`${base}/`)
}

function fallbackTitle(entry) {
  const first = entry.docs.find(doc => doc.type === 'user/message')
  const text = collapse(first?.text ?? '')
  if (text.length > 0) return text.slice(0, 48)
  return `Session ${String(entry.id).slice(-8)}`
}

function workspaceOf(cwd, spaces) {
  if (typeof cwd !== 'string' || cwd.length === 0) return undefined
  const normalized = cwd.replace(/[\\/]+$/, '').toLowerCase()
  let best
  for (const space of spaces) {
    if (typeof space.path !== 'string') continue
    const path = space.path.replace(/[\\/]+$/, '').toLowerCase()
    if (normalized === path || normalized.startsWith(`${path}\\`) || normalized.startsWith(`${path}/`)) {
      if (best === undefined || path.length > best.path.length) best = space
    }
  }
  return best === undefined ? undefined : { id: best.id, title: best.title }
}

function readArchivedIds(registry, fallback) {
  const ids = new Set()
  if (registry === undefined || registry === null) return fallback
  try {
    const direct = registry.archivedSessionIds
    if (Array.isArray(direct)) {
      for (const id of direct) ids.add(String(id))
      return ids
    }
  } catch {
    // Fall through to the per-workspace probe.
  }
  try {
    const list = registry.list?.()
    if (!list) return fallback
    for (const space of list) {
      const value = space?.archivedSessionIds
      if (!Array.isArray(value)) continue
      for (const id of value) ids.add(String(id))
    }
  } catch {
    return fallback
  }
  return ids
}
