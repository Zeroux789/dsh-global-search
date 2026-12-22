/**
 * Local resources worth finding by name or description: memories, skills,
 * scheduled tasks, and workspaces. Everything here is DSH-owned data that a
 * user knows exists but may not remember the exact name of.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { buildSnippet, collapse, findRanges, lower, parseQuery, scoreText } from './text.js'

const MAX_MEMORY_BYTES = 200_000
const MAX_BODY_CHARS = 4000
const MAX_ITEMS = 800
// Memories are written by other Sessions while this plugin runs, so the
// catalog expires instead of waiting for an explicit sync.
const TTL_MS = 30_000

/** Split `---` frontmatter from a Markdown body. */
function parseFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { data: {}, body: normalized }
  const end = normalized.indexOf('\n---', 3)
  if (end < 0) return { data: {}, body: normalized }
  const head = normalized.slice(4, end)
  const bodyStart = normalized.indexOf('\n', end + 1)
  const body = bodyStart < 0 ? '' : normalized.slice(bodyStart + 1)
  const data = {}
  for (const line of head.split('\n')) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line.trim())
    if (match === null) continue
    data[match[1]] = match[2].replace(/^["']|["']$/g, '')
  }
  return { data, body }
}

function resourceItem(fields) {
  const title = fields.title
  const subtitle = fields.subtitle ?? ''
  const description = fields.description ?? ''
  const body = fields.body ?? ''
  const head = `${title} ${subtitle} ${description}`
  // Every searchable field is lowercased once here, at build time, so a query
  // never re-allocates the same strings.
  return {
    kind: 'resource',
    id: fields.id,
    subtype: fields.subtype,
    title,
    subtitle,
    description,
    body,
    meta: fields.meta ?? {},
    link: fields.link,
    head,
    lowerTitle: lower(title),
    lowerSubtitle: lower(subtitle),
    lowerDescription: lower(description),
    headLower: lower(head),
    bodyLower: lower(body),
  }
}

/** `~/.dsh/memory/<bucket>/*.md`, frontmatter plus body. */
async function readMemories(home) {
  const root = join(home, 'memory')
  let buckets = []
  try {
    buckets = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  const items = []
  for (const bucket of buckets) {
    if (!bucket.isDirectory()) continue
    const dir = join(root, bucket.name)
    let files = []
    try {
      files = await readdir(dir)
    } catch {
      continue
    }
    for (const file of files) {
      if (!file.endsWith('.md') || file.toLowerCase() === 'memory.md') continue
      const path = join(dir, file)
      try {
        const info = await stat(path)
        if (!info.isFile() || info.size > MAX_MEMORY_BYTES) continue
        const text = await readFile(path, 'utf8')
        const { data, body } = parseFrontmatter(text)
        const name = data.name ?? basename(file, '.md')
        const description = collapse(data.description ?? '')
        items.push(resourceItem({
          id: `memory:${path}`,
          subtype: 'memory',
          title: description.length > 0 ? description : name,
          subtitle: name,
          description: collapse(body).slice(0, 600),
          body: collapse(body).slice(0, MAX_BODY_CHARS),
          meta: {
            workspace: bucket.name.replace(/^--|--$/g, ''),
            type: data.type ?? '',
            updated: Number(data.updated) || undefined,
            path,
            name,
          },
        }))
      } catch {
        // One unreadable memory must not stop the rest.
      }
    }
  }
  return items
}

/** Skills exposed by the Host registry (all providers: dsh, claude, codex, …). */
async function readSkills(ctx) {
  let service
  try {
    service = ctx.get?.('skills') ?? ctx.skills
  } catch {
    service = undefined
  }
  if (service === undefined || typeof service.list !== 'function') return []
  let list = []
  try {
    list = await service.list({})
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list.map((skill) => resourceItem({
    id: `skill:${skill.name}`,
    subtype: 'skill',
    title: skill.description || skill.name,
    subtitle: skill.name,
    description: collapse(skill.whenToUse ?? ''),
    body: '',
    meta: {
      name: skill.name,
      source: skill.source ?? '',
      provider: skill.provider ?? '',
      path: skill.path ?? '',
    },
  }))
}

/** Scheduled tasks from the shared schedule service. */
async function readSchedules(ctx) {
  let service
  try {
    service = ctx.get?.('schedule') ?? ctx.schedule
  } catch {
    service = undefined
  }
  if (service === undefined) return []
  let entries = []
  try {
    entries = typeof service.catalog === 'function'
      ? await service.catalog()
      : (await service.list({})).items ?? []
  } catch {
    return []
  }
  if (!Array.isArray(entries)) return []
  return entries.map((entry) => {
    const schedule = entry.kind === 'every'
      ? `每 ${entry.everySeconds ?? '?'} 秒`
      : entry.kind === 'at'
        ? String(entry.scheduledAt ?? '')
        : entry.kind === 'after'
          ? `延后 ${entry.afterSeconds ?? '?'} 秒`
          : String(entry.kind ?? '')
    return resourceItem({
      id: `schedule:${entry.id}`,
      subtype: 'schedule',
      title: entry.title || String(entry.prompt ?? '').slice(0, 60) || entry.id,
      subtitle: schedule,
      description: collapse(entry.prompt ?? ''),
      body: '',
      meta: {
        status: entry.status ?? '',
        kind: entry.kind ?? '',
        schedule,
        nextRunAt: entry.nextRunAt ?? '',
        updatedAt: entry.updatedAt ?? '',
      },
      link: { type: 'panel', value: 'schedules' },
    })
  })
}

/** Registered workspaces: the fastest way to switch projects. */
function readWorkspaces(ctx) {
  const registry = ctx.workspaceRegistry
  if (registry === undefined || typeof registry.list !== 'function') return []
  let list = []
  try {
    list = registry.list()
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list.map((space) => resourceItem({
    id: `workspace:${space.id}`,
    subtype: 'workspace',
    title: space.title || space.path,
    subtitle: space.path ?? '',
    description: '',
    body: '',
    meta: { workspaceId: space.id, path: space.path ?? '' },
    link: { type: 'workspace', value: space.id },
  }))
}

export class ResourceCatalog {
  constructor(options) {
    this.ctx = options.ctx
    this.home = options.home
    this.logger = options.logger
    this.items = []
    this.counts = { memory: 0, skill: 0, schedule: 0, workspace: 0 }
    this.loadedAt = 0
    this.loading = undefined
    this.error = undefined
  }

  status() {
    return { loadedAt: this.loadedAt, count: this.items.length, counts: this.counts, error: this.error }
  }

  ensure(force = false) {
    if (this.loading !== undefined) return this.loading
    const fresh = this.loadedAt > 0 && Date.now() - this.loadedAt < TTL_MS
    if (!force && fresh) return Promise.resolve(this.items)
    this.loading = this.build().finally(() => {
      this.loading = undefined
    })
    return this.loading
  }

  async build() {
    const [memories, skills, schedules] = await Promise.all([
      readMemories(this.home).catch(() => []),
      readSkills(this.ctx).catch(() => []),
      readSchedules(this.ctx).catch(() => []),
    ])
    const workspaces = readWorkspaces(this.ctx)
    const items = [...workspaces, ...schedules, ...skills, ...memories].slice(0, MAX_ITEMS)
    this.counts = {
      memory: memories.length,
      skill: skills.length,
      schedule: schedules.length,
      workspace: workspaces.length,
    }
    this.items = items
    this.loadedAt = Date.now()
    this.error = undefined
    return items
  }

  search(rawQuery, options = {}) {
    const query = parseQuery(rawQuery)
    if (query.empty) return { resources: [] }
    const limit = Math.max(1, Math.min(this.items.length, options.limit ?? 12))
    const hits = []
    for (const item of this.items) {
      const titleScore = scoreText(item.lowerTitle, query).score * 1.6
      const metaScore = Math.max(
        scoreText(item.lowerSubtitle, query).score,
        scoreText(item.lowerDescription, query).score,
      )
      const bodyScore = item.bodyLower.length > 0 ? scoreText(item.bodyLower, query).score * 0.8 : 0
      const score = Math.max(titleScore, metaScore, bodyScore)
      if (score <= 0) continue
      const fromBody = bodyScore >= Math.max(titleScore, metaScore) && item.body.length > 0
      const source = fromBody ? item.body : item.head
      const sourceLower = fromBody ? item.bodyLower : item.headLower
      const ranges = findRanges(sourceLower, query.lower, 8)
      const useRanges = ranges.length > 0
        ? ranges
        : query.lowerTerms.flatMap(term => findRanges(sourceLower, term, 4)).sort((a, b) => a[0] - b[0])
      const snippet = buildSnippet(source, useRanges, { before: 36, after: 150 })
      hits.push({
        kind: 'resource',
        id: item.id,
        subtype: item.subtype,
        title: item.title,
        subtitle: item.subtitle,
        description: item.description,
        meta: item.meta,
        link: item.link,
        snippet: snippet.text,
        ranges: snippet.ranges,
        score: Math.round(score),
      })
    }
    hits.sort((a, b) => b.score - a.score)
    return { resources: hits.slice(0, limit) }
  }

  detail(id) {
    const item = this.items.find(candidate => candidate.id === id)
    if (item === undefined) return undefined
    return {
      id: item.id,
      subtype: item.subtype,
      title: item.title,
      subtitle: item.subtitle,
      description: item.description,
      meta: item.meta,
      link: item.link,
      body: item.body,
    }
  }
}
