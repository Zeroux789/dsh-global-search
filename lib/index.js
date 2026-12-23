/**
 * Host half of the global search plugin.
 *
 * Owns four derived read models — session content (CJK-tolerant, archived
 * included), workspace files, DSH-local resources, and the plugin/config
 * catalog — and serves them to the Client half over read-only loopback routes.
 */
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { Catalog } from './catalog.js'
import { isInsideRoots, readPreview, searchFiles } from './file-search.js'
import { dshHome, packageRoots } from './roots.js'
import { ResourceCatalog } from './resources.js'
import { SessionIndex } from './session-index.js'
import { collectMatches, findExcerpt, findSession, matchPage, positionsFor } from './session-find.js'
import { collapse } from './text.js'

const ROUTE_PREFIX = '/api/dsh-global-search'
const TRUST_HEADER = 'x-dsh-global-search'
const BODY_LIMIT = 256 * 1024
const ROUTES = Symbol.for('dsh-global-search.routes')
const SYNC_IDLE_MS = 15_000

export const inject = ['webServer', 'sessionQuery', 'sessionPersistence', 'configEditor', 'workspaceRegistry']

function isLoopback(address) {
  if (typeof address !== 'string') return false
  const value = address.toLowerCase().replace(/^\[|\]$/g, '')
  return value === 'localhost'
    || value === 'localhost.'
    || value === '::1'
    || value.startsWith('127.')
    || value.startsWith('::ffff:127.')
}

function headerOf(request, name) {
  const value = request.headers?.[name]
  return Array.isArray(value) ? value[0] : value
}

/** Loopback + same-origin + our own marker header: no cross-site reads. */
function isTrusted(request) {
  if (headerOf(request, TRUST_HEADER) !== '1') return false
  if (!isLoopback(request.socket?.remoteAddress)) return false
  const site = headerOf(request, 'sec-fetch-site')
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false
  return true
}

/** Reveal one workspace file in the platform file manager. */
function revealInSystem(absolute) {
  const command = process.platform === 'win32'
    ? { file: 'explorer.exe', args: [`/select,${absolute}`] }
    : process.platform === 'darwin'
      ? { file: 'open', args: ['-R', absolute] }
      : { file: 'xdg-open', args: [dirname(absolute)] }
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore' })
    child.unref()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) }
  }
}

/** Shape one plugin hit as a resource-group entry. */
function pluginAsResource(hit) {
  return {
    kind: 'resource',
    subtype: 'plugin',
    id: hit.id,
    title: hit.title,
    subtitle: hit.plugin,
    description: hit.description ?? '',
    meta: { plugin: hit.plugin, entryId: hit.entryId, path: hit.packageDir ?? '' },
    link: { type: 'plugin', value: hit.plugin },
    snippet: hit.snippet,
    ranges: hit.ranges,
    score: hit.score,
  }
}

function sendJson(response, statusCode, value) {
  const body = JSON.stringify(value)
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function readBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    let bytes = 0
    request.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > BODY_LIMIT) return
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (bytes === 0) {
        resolve({})
        return
      }
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
      } catch {
        resolve({})
      }
    })
    request.on('error', () => resolve({}))
  })
}

/**
 * Register one route, replacing a registration a previous generation of this
 * plugin left behind on the same server object (HMR reloads).
 */
function mountRoute(server, route) {
  let table = server[ROUTES]
  if (!(table instanceof Map)) {
    table = new Map()
    Object.defineProperty(server, ROUTES, { value: table, enumerable: false, configurable: true })
  }
  table.get(route.path)?.()
  const dispose = server.register(route)
  table.set(route.path, dispose)
  return () => {
    if (table.get(route.path) === dispose) {
      table.delete(route.path)
      dispose()
    }
  }
}

export async function apply(ctx, config) {
  const logger = ctx.logger?.('global-search') ?? ctx.logger
  const cacheDir = join(dshHome(), 'cache', 'dsh-global-search')
  await mkdir(cacheDir, { recursive: true }).catch(() => {})

  const index = new SessionIndex({
    sessionQuery: ctx.sessionQuery,
    sessionPersistence: ctx.sessionPersistence,
    workspaceRegistry: ctx.workspaceRegistry,
    cacheDir,
    logger,
  })
  const roots = await packageRoots()
  const catalog = new Catalog({
    configEditor: ctx.configEditor,
    roots,
    logger,
  })
  const resources = new ResourceCatalog({ ctx, home: dshHome(), logger })

  const workspaces = () => index.workspaces()
  const defaultLimit = Number.isFinite(config?.limit) ? Number(config.limit) : 12

  // Warm both models in the background so the first open is not the first read.
  void index.loadCache().then(() => index.sync()).catch(() => {})
  void catalog.ensure().catch(() => {})
  void resources.ensure().catch(() => {})

  async function querySessions(raw, limit, filters) {
    await index.loadCache()
    // Never race the on-disk load; otherwise refresh when the index has never
    // synced or has gone stale.
    if (index.phase !== 'loading' && (index.syncedAt === 0 || Date.now() - index.syncedAt > SYNC_IDLE_MS)) {
      void index.sync()
    }
    return { ...index.search(raw, { limit, filters }), status: index.status() }
  }

  // Keep the last sorted result briefly so pagination does not repeat disk I/O.
  let snapshot
  let expiry
  let generation = 0
  const resultPageSize = 40
  async function handleQuery(body, signal) {
    if (body.snapshot) {
      const key = body.group
      if (snapshot?.id !== body.snapshot || !Object.hasOwn(snapshot.rows, key)) {
        return { expired: true }
      }
      const offset = Number.isSafeInteger(body.offset) && body.offset >= 0 ? body.offset : 0
      return { rows: snapshot.rows[key].slice(offset, offset + resultPageSize) }
    }
    const current = ++generation
    const started = Date.now()
    // A single query string never needs more than this; capping it keeps a
    // pathological caller from making every doc comparison expensive.
    const query = typeof body.query === 'string' ? body.query.slice(0, 256) : ''
    const limit = Number.isFinite(body.limit) ? Math.max(1, Math.min(30, Number(body.limit))) : defaultLimit
    const kinds = Array.isArray(body.kinds) && body.kinds.length > 0
      ? new Set(body.kinds.map(String))
      : new Set(['sessions', 'files', 'resources', 'settings'])
    const empty = { sessions: [], resources: [], files: [], settings: [], plugins: [] }
    if (query.trim().length === 0) {
      return { ...empty, status: index.status(), elapsed: 0 }
    }
    const filters = body.filters !== null && typeof body.filters === 'object' ? body.filters : {}
    const roots = workspaces()
    // The four sources are independent and the file walk is I/O bound, so run
    // them together: wall time is the slowest one, not their sum.
    const needCatalog = kinds.has('resources') || kinds.has('settings')
    const [initialSessions, fileHits, catalogHits, resourceHits] = await Promise.all([
      kinds.has('sessions')
        ? querySessions(query, Infinity, filters)
        : Promise.resolve({ sessions: [], total: 0, workspaces: [] }),
      kinds.has('files') && query.trim().length >= 2
        ? searchFiles(roots, query, { limit: Infinity, signal, filters }).catch(() => ({ files: [], truncated: true, scanned: 0 }))
        : Promise.resolve({ files: [], truncated: false, scanned: 0 }),
      needCatalog
        ? catalog.ensure().catch(() => {}).then(() => catalog.search(query, { limit: Infinity }))
        : Promise.resolve({ settings: [], plugins: [] }),
      kinds.has('resources')
        ? resources.ensure().catch(() => {}).then(() => resources.search(query, { limit: Infinity }))
        : Promise.resolve({ resources: [] }),
    ])
    // The session index often finishes while the file walk is still running.
    // Publish the completed hits now instead of sending a partial page and
    // making the client repeat the entire search (including that file walk).
    const sessionHits = initialSessions.status?.phase === 'syncing' && index.phase === 'ready'
      ? { ...index.search(query, { limit: Infinity, filters }), status: index.status() }
      : initialSessions
    // A plugin is a local object like a skill or a workspace, so its identity
    // and shipped docs join the resource group; only config keys stay in
    // Settings.
    const pluginResources = kinds.has('resources')
      ? catalogHits.plugins.map(pluginAsResource)
      : []
    const mergedResources = [...resourceHits.resources, ...pluginResources]
      .sort((a, b) => b.score - a.score)
    const rows = {
      sessions: sessionHits.sessions,
      files: fileHits.files,
      resources: mergedResources,
      settings: kinds.has('settings') ? catalogHits.settings : [],
    }
    const id = randomUUID()
    if (current === generation && !signal?.aborted) {
      snapshot = { id, rows }
      clearTimeout(expiry)
      expiry = setTimeout(() => { snapshot = undefined }, 180_000)
      expiry.unref?.()
    }
    const totals = Object.fromEntries(Object.entries(rows).map(([key, hits]) => [key, hits.length]))
    // Rebuild visible prefixes from one newly sorted snapshot. Appending a
    // page from a different snapshot can skip or duplicate reordered hits.
    const visibleRows = key => {
      const count = body.visible?.[key]
      const size = Number.isSafeInteger(count) && count > 0
        ? Math.max(limit, count + (body.more === key ? resultPageSize : 0)) : limit
      return rows[key].slice(0, size)
    }
    return {
      snapshot: id,
      totals,
      sessions: visibleRows('sessions'),
      sessionTotal: sessionHits.total,
      workspaces: Array.isArray(sessionHits.workspaces) && sessionHits.workspaces.length > 0
        ? sessionHits.workspaces
        : roots,
      files: visibleRows('files'),
      filesTruncated: fileHits.truncated === true,
      scanned: fileHits.scanned,
      resources: visibleRows('resources'),
      settings: visibleRows('settings'),
      plugins: [],
      status: sessionHits.status ?? index.status(),
      catalog: catalog.status(),
      resourceCatalog: resources.status(),
      elapsed: Date.now() - started,
    }
  }

  // Retain a single, short-lived context list independently of global search.
  let contextList
  let contextExpiry
  let contextRequest = 0
  async function sessionMatches(body) {
    const id = String(body.sessionId ?? '')
    const query = typeof body.query === 'string' ? body.query.slice(0, 256) : ''
    if (!id || !query.trim()) return { ok: false, error: 'invalid-query' }
    const filters = body.filters ?? {}
    const key = JSON.stringify([id, query, filters])
    const request = ++contextRequest
    let data = contextList
    if (!data || data.key !== key || data.token !== body.token) {
      data = { ...await collectMatches(ctx.sessionQuery, id, query, filters), key, token: randomUUID() }
    }
    if (request === contextRequest) {
      contextList = data
      clearTimeout(contextExpiry)
      contextExpiry = setTimeout(() => { contextList = undefined }, 180_000)
      contextExpiry.unref?.()
    }
    const scope = data.totals.other && (body.scope === 'other' || !data.totals.chat) ? 'other' : 'chat'
    const pageSize = 40
    const pages = Math.max(1, Math.ceil(data.totals[scope] / pageSize))
    const page = Number.isSafeInteger(body.page) ? Math.min(pages - 1, Math.max(0, body.page)) : 0
    const positions = scope === 'chat' ? positionsFor(data.groups.chat) : []
    return { ok: true, kind: 'session-matches', token: data.token, page, pages, positions,
      ...matchPage(data, scope, page * pageSize, pageSize, body.includeContext === true) }
  }

  async function handleDetail(body) {
    const kind = body.kind
    if (kind === 'session-matches') return sessionMatches(body)
    if (kind === 'session-find' || kind === 'session-excerpt') {
      const sessionId = String(body.sessionId ?? '')
      const query = typeof body.query === 'string' ? body.query.slice(0, 256) : ''
      if (!sessionId || !query.trim()) return { ok: false, error: 'invalid-query' }
      if (kind === 'session-find') {
        return { ok: true, kind, ...await findSession(ctx.sessionQuery, sessionId, query, body.filters ?? {}) }
      }
      const excerpt = await findExcerpt(ctx.sessionQuery, sessionId, query, body.seq, body.occurrence)
      return { ok: true, kind, excerpt }
    }
    if (kind === 'file') {
      const roots = workspaces()
      const target = String(body.path ?? '')
      const preview = await readPreview(roots, target)
      if (preview === undefined) return { ok: false, error: 'file-not-found' }
      const related = index.sessionsMentioning(basename(target), Infinity)
      return {
        ok: true,
        kind,
        file: preview,
        relatedSessionTotal: related.length,
        sessions: related.slice(0, 5),
      }
    }
    if (kind === 'resource') {
      const id = String(body.id ?? '')
      const detail = resources.detail(id)
      if (detail !== undefined) return { ok: true, kind, resource: detail }
      if (id.startsWith('plugin:')) {
        const plugin = catalog.detail(id)
        if (plugin !== undefined) {
          return {
            ok: true,
            kind,
            resource: {
              id: plugin.id,
              subtype: 'plugin',
              title: plugin.title,
              subtitle: plugin.plugin,
              description: plugin.description,
              meta: { plugin: plugin.plugin, entryId: plugin.entryId, path: plugin.packageDir ?? '' },
              link: { type: 'plugin', value: plugin.plugin },
              body: plugin.readme ?? '',
            },
          }
        }
      }
      return { ok: false, error: 'not-found' }
    }
    if (kind === 'setting' || kind === 'plugin' || kind === 'setting-ui') {
      const detail = catalog.detail(String(body.id ?? ''))
      if (detail === undefined) return { ok: false, error: 'not-found' }
      return { ok: true, kind, setting: detail }
    }
    if (kind === 'session') {
      const event = index.event(String(body.sessionId ?? ''), body.seq == null ? -1 : Number(body.seq))
      if (event === undefined) return { ok: false, error: 'not-found' }
      return { ok: true, kind, event }
    }
    return { ok: false, error: 'unsupported-kind' }
  }

  function handleReveal(body) {
    const target = String(body.path ?? '')
    if (target.length === 0) return { ok: false, error: 'missing-path' }
    if (!isInsideRoots(workspaces(), target)) return { ok: false, error: 'outside-workspace' }
    return revealInSystem(target)
  }

  const disposers = []
  disposers.push(mountRoute(ctx.webServer, {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/query`,
    handler: async (request, response) => {
      if (!isTrusted(request)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      try {
        const controller = new AbortController()
        response.once?.('close', () => controller.abort())
        const result = await handleQuery(await readBody(request), controller.signal)
        if (!controller.signal.aborted) sendJson(response, 200, { ok: true, ...result })
      } catch (error) {
        sendJson(response, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  }))
  disposers.push(mountRoute(ctx.webServer, {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/detail`,
    handler: async (request, response) => {
      if (!isTrusted(request)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      try {
        sendJson(response, 200, await handleDetail(await readBody(request)))
      } catch (error) {
        sendJson(response, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  }))
  disposers.push(mountRoute(ctx.webServer, {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/status`,
    handler: async (request, response) => {
      if (!isTrusted(request)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      sendJson(response, 200, { ok: true, index: index.status(), workspaces: workspaces(), catalog: catalog.status(), resources: resources.status() })
    },
  }))
  disposers.push(mountRoute(ctx.webServer, {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/sync`,
    handler: async (request, response) => {
      if (!isTrusted(request)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      const body = await readBody(request)
      const force = body.force === true
      void index.loadCache().then(() => index.sync({ force })).catch(() => {})
      void catalog.ensure(force).catch(() => {})
      void resources.ensure(force).catch(() => {})
      sendJson(response, 200, { ok: true, index: index.status() })
    },
  }))
  disposers.push(mountRoute(ctx.webServer, {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/reveal`,
    handler: async (request, response) => {
      if (!isTrusted(request)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      try {
        sendJson(response, 200, handleReveal(await readBody(request)))
      } catch (error) {
        sendJson(response, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  }))

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      clearTimeout(expiry)
      snapshot = undefined
      clearTimeout(contextExpiry)
      contextList = undefined
      contextRequest++
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // A disposed server already removed the route.
        }
      }
    })
  }
  if (logger?.debug) {
    logger.debug('global-search: routes mounted under %s (cache %s, roots %j)', ROUTE_PREFIX, collapse(cacheDir), roots)
  }
}
