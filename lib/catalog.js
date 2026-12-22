/**
 * Catalog of configurable plugin rows plus the text their packages ship
 * (locale metadata and README), so a query can find both a setting key and the
 * prose a plugin documents it with.
 */
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildClientSettings } from './client-settings.js'
import { resolvePackageDir } from './roots.js'
import { buildSnippet, collapse, findRanges, lower, parseQuery, scoreText } from './text.js'

const README_CAP = 12000
const VALUE_PREVIEW_CAP = 160
const CODE_VERSION = 'catalog/v3'

async function readText(path, cap) {
  try {
    const text = await readFile(path, 'utf8')
    return text.length > cap ? text.slice(0, cap) : text
  } catch {
    return undefined
  }
}

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

function resolveCandidates(name, roots) {
  const segments = String(name).split('/')
  return (roots ?? []).map(root => join(root, ...segments))
}

// Redact before generating any searchable fields, snippets or detail objects.
function redact(key, value) {
  const name = key.replace(/[^a-z0-9]/gi, '').toLowerCase()
  if (/password|passwd|passphrase|secret|apikey|accesskey|privatekey|token$|^token|tokenvalue|authorization|cookie|credential|bearer|^auth$|^key$/.test(name)) return '••••'
  if (typeof value === 'string') {
    return value.replace(/(https?:\/\/)[^/\s@]+@/gi, '$1••••@')
      .replace(/([?&](?:key|api[_-]?key|token|password|secret|access_token)=)[^&\s]*/gi, '$1••••')
      .replace(/\bBearer\s+[^\s]+/gi, 'Bearer ••••')
  }
  return value
}

function previewValue(field, raw) {
  const value = redact(field, raw)
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.length > VALUE_PREVIEW_CAP ? `${value.slice(0, VALUE_PREVIEW_CAP)}…` : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const text = JSON.stringify(value, redact)
    return text.length > VALUE_PREVIEW_CAP ? `${text.slice(0, VALUE_PREVIEW_CAP)}…` : text
  } catch {
    return ''
  }
}

export class Catalog {
  constructor(options) {
    this.configEditor = options.configEditor
    this.roots = options.roots ?? []
    this.logger = options.logger
    this.items = []
    this.rawRows = 0
    this.uiCount = 0
    this.uiPackages = 0
    this.loadedAt = 0
    this.loading = undefined
    this.error = undefined
  }

  status() {
    return {
      version: CODE_VERSION,
      loadedAt: this.loadedAt,
      count: this.items.length,
      rawRows: this.rawRows,
      uiCount: this.uiCount,
      uiPackages: this.uiPackages,
      error: this.error,
    }
  }

  ensure(force = false) {
    if (this.loading !== undefined) return this.loading
    if (!force && this.loadedAt > 0) return Promise.resolve(this.items)
    this.loading = this.build(force).finally(() => {
      this.loading = undefined
    })
    return this.loading
  }

  async build() {
    const items = []
    let rows = []
    this.error = undefined
    try {
      if (typeof this.configEditor?.configuration === 'function') {
        rows = this.configEditor.configuration()
      } else if (typeof this.configEditor?.entries === 'function') {
        rows = this.configEditor.entries().map(entry => ({ entry, inherited: entry?.config ?? {}, override: {} }))
      }
    } catch (error) {
      this.error = String(error?.message ?? error)
      rows = []
    }
    if (!Array.isArray(rows)) {
      this.error = this.error ?? `configuration() returned ${typeof rows}`
      rows = []
    }
    this.rawRows = rows.length
    const seen = new Set()
    for (const row of rows) {
      // Loader entries carry their identity on `options`; a plain patch row
      // carries it directly. Support both shapes.
      const entry = row?.entry ?? row
      const options = entry?.options ?? entry
      const name = typeof options?.name === 'string' ? options.name : options?.package
      const entryId = typeof options?.id === 'string' ? options.id : name
      if (typeof name !== 'string' || name.length === 0) continue
      const key = `${name}#${entryId}`
      if (seen.has(key)) continue
      seen.add(key)
      const merged = { ...(row?.inherited ?? {}), ...(row?.override ?? {}) }
      const dir = await this.findPackageDir(name)
      const meta = await this.readMeta(dir)
      const readme = dir === undefined ? undefined : await readText(join(dir, 'README.md'), README_CAP)
      const fields = Object.entries(merged).map(([field, value]) => ({ key: field, value: previewValue(field, value) }))
      const title = meta?.title ?? name
      const description = meta?.description ?? collapse(readme?.split('\n').find(line => line.trim().length > 24) ?? '')
      // One row contributes two distinct search surfaces: the plugin as an
      // object (identity + shipped docs) and its configuration keys/values.
      items.push({
        kind: 'plugin',
        id: `plugin:${entryId}`,
        entryId,
        plugin: name,
        title,
        description,
        disabled: entry?.disabled === true || options?.disabled === true,
        fields: [],
        body: readme === undefined ? '' : collapse(readme),
        packageDir: dir,
        lowerTitle: lower(`${title} ${name}`),
        lowerDescription: lower(description),
        lowerBody: lower(readme ?? ''),
      })
      if (fields.length > 0) {
        items.push({
          kind: 'setting',
          id: `config:${entryId}`,
          entryId,
          plugin: name,
          // The Client renders the count in its own language, so the title
          // stays the plain plugin title.
          title,
          fieldCount: fields.length,
          description: fields.map(field => `${field.key}: ${field.value}`).join(' · '),
          disabled: entry?.disabled === true || options?.disabled === true,
          fields,
          body: '',
          packageDir: dir,
          lowerTitle: lower(`${title} ${name} 配置`),
          lowerDescription: lower(fields.map(field => `${field.key} ${field.value}`).join(' ')),
          lowerBody: '',
        })
      }
    }
    // Client-owned settings pages ship no Host-side enumeration, so their
    // dictionary text is read from the bundles that register settings slots.
    try {
      const uiItems = await this.buildUiEntries()
      // A bundled client package usually also has a loader row carrying the
      // same title and description; keep the richer row only.
      const rowPlugins = new Set(items.filter(item => item.kind === 'plugin').map(item => item.plugin))
      const kept = uiItems.filter(item => !(item.key === '' && rowPlugins.has(item.plugin)))
      this.uiCount = kept.length
      items.push(...kept)
    } catch (error) {
      this.uiCount = 0
      this.error = `settings text: ${String(error?.message ?? error)}`
    }

    this.items = items
    this.loadedAt = Date.now()
    return items
  }

  /** Client bundle dictionaries that describe settings pages. */
  async buildUiEntries() {
    const result = await buildClientSettings({ roots: this.roots, logger: this.logger })
    this.uiPackages = result.packages
    return result.items
  }

  async findPackageDir(name) {
    return resolvePackageDir(this.roots, name)
  }

  async readMeta(dir) {
    if (dir === undefined) return undefined
    for (const locale of ['zh', 'en']) {
      const text = await readText(join(dir, 'locale', `${locale}.json`), 20000)
      if (text === undefined) continue
      try {
        const parsed = JSON.parse(text)
        const meta = parsed?.meta
        if (meta && (typeof meta.title === 'string' || typeof meta.description === 'string')) {
          return { title: meta.title, description: meta.description }
        }
      } catch {
        // A malformed locale file just falls through to the next candidate.
      }
    }
    const manifest = await readText(join(dir, 'package.json'), 20000)
    if (manifest !== undefined) {
      try {
        const parsed = JSON.parse(manifest)
        return { title: parsed?.name, description: typeof parsed?.description === 'string' ? parsed.description : undefined }
      } catch {
        return undefined
      }
    }
    return undefined
  }

  /** Search titles, descriptions, field keys, and shipped docs. */
  search(rawQuery, options = {}) {
    const query = parseQuery(rawQuery)
    if (query.empty) return { settings: [], plugins: [] }
    const limit = Math.max(1, Math.min(this.items.length, options.limit ?? 14))
    const hits = []
    for (const item of this.items) {
      // Settings-page text outranks incidental strings from packages that only
      // contribute one row to a settings page.
      const namespace = typeof item.namespace === 'string' ? item.namespace : ''
      const plugin = typeof item.plugin === 'string' ? item.plugin : ''
      const settingsLike = /(^|\.)settings(\.|$)/.test(namespace)
        || /settings|theme|shortcuts|permission|locale/.test(plugin)
      const weight = item.key === '' ? 1.6 : settingsLike ? 1.35 : 1
      const metaScore = Math.max(
        scoreText(item.lowerTitle, query).score * 1.6,
        scoreText(item.lowerDescription, query).score,
      ) * weight
      const docScore = item.lowerBody.length > 0 ? scoreText(item.lowerBody, query).score * 0.9 : 0
      const total = metaScore + docScore
      if (total <= 0) continue
      const fromDocs = docScore > metaScore
      const source = item.kind === 'setting-ui' && item.english
        ? item.english + ' · ' + item.description
        : item.kind === 'plugin' && fromDocs
          ? item.body
          : `${item.title} ${item.description}${item.fields.length > 0 ? ` ${item.fields.map(field => `${field.key} ${field.value}`).join(' ')}` : ''}`
      const sourceLower = lower(source)
      const ranges = findRanges(sourceLower, query.lower, 8)
      const useRanges = ranges.length > 0
        ? ranges
        : query.lowerTerms.flatMap(term => findRanges(sourceLower, term, 4)).sort((a, b) => a[0] - b[0])
      const snippet = buildSnippet(source, useRanges, { before: 40, after: 170 })
      hits.push({
        kind: item.kind,
        id: item.id,
        entryId: item.entryId,
        plugin: item.plugin,
        title: item.title,
        description: item.description,
        disabled: item.disabled,
        fields: item.fields,
        fieldCount: item.fieldCount,
        packageDir: item.packageDir,
        hasDocs: item.lowerBody.length > 0,
        snippet: snippet.text,
        ranges: snippet.ranges,
        score: Math.round(total),
      })
    }
    hits.sort((a, b) => b.score - a.score)
    return {
      settings: hits.filter(hit => hit.kind === 'setting' || hit.kind === 'setting-ui').slice(0, limit),
      plugins: hits.filter(hit => hit.kind === 'plugin').slice(0, limit),
    }
  }

  detail(id) {
    const raw = String(id)
    const key = raw.replace(/^(plugin|config):/, '')
    // A row contributes two items: `plugin` carries the identity and README,
    // `config` carries the fields. Resolve the one the caller asked for, then
    // borrow the other's halves so a detail view never renders half-empty.
    const wanted = raw.startsWith('config:') ? 'setting' : 'plugin'
    const own = this.items.find(candidate => candidate.entryId === key && candidate.kind === wanted)
      ?? this.items.find(candidate => candidate.id === raw)
    if (own === undefined) return undefined
    const sibling = this.items.find(candidate => candidate.entryId === key && candidate !== own)
    const item = wanted === 'setting' && sibling !== undefined
      ? { ...own, title: sibling.title, description: sibling.description && own.fields.length === 0 ? sibling.description : own.description, body: sibling.body }
      : own
    return {
      id: item.id,
      kind: item.kind,
      entryId: item.entryId,
      plugin: item.plugin,
      namespace: item.namespace,
      key: item.key,
      english: item.english,
      title: item.title,
      description: item.description,
      disabled: item.disabled,
      fields: wanted === 'setting' ? own.fields : item.fields,
      packageDir: item.packageDir,
      readme: item.kind === 'setting-ui' ? '' : item.body,
    }
  }
}
