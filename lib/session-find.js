import { buildSnippet, collapse, countOccurrences, lower } from './text.js'

// Keep tool arguments out of assistant prose. DSH also emits a tool/call
// event for the same arguments. Count them once in the separate scope.
function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter(block => block?.type === 'text').map(block => block.text).join(' ')
}

function project(event) {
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

// One row per matching event. Neither the global index caps nor the size of
// the mounted transcript should affect the count for the opened conversation.
export async function findSession(queryApi, sessionId, query) {
  const needle = lower(collapse(query))
  const result = { chat: [], other: [] }
  if (!needle) return result
  const { events } = await queryApi.readSession(sessionId)
  for (const event of events) {
    const doc = project(event)
    if (!doc) continue
    const count = countOccurrences(lower(collapse(doc.text)), needle, Infinity)
    if (count) {
      const rows = doc.chat ? result.chat : result.other
      rows.push({ seq: event.seq, count })
    }
  }
  return result
}

// Only send a short excerpt on demand when the chat renderer hides a match.
export async function findExcerpt(queryApi, sessionId, query, seq, occurrence) {
  const needle = lower(collapse(query))
  if (!needle || !Number.isSafeInteger(seq) || seq < 0 ||
      !Number.isSafeInteger(occurrence) || occurrence < 0) return null
  const { target } = await queryApi.readEvent({ sessionId, seq })
  const text = collapse(project(target)?.text)
  const folded = lower(text)
  let from = 0
  for (let i = 0; i <= occurrence; i++) {
    const at = folded.indexOf(needle, from)
    if (at < 0) return null
    from = at + needle.length
    if (i === occurrence) return buildSnippet(text, [[at, from]], { before: 48, after: 68 })
  }
  return null
}
