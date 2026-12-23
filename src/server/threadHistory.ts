type Host = { rpc(method: string, params: unknown): Promise<unknown> }
type Turn = { id: string; [key: string]: unknown }
type Thread = { id: string; updatedAt?: number; historyMode?: string; status?: { type?: string }; turns: Turn[] }
type History = { thread: Thread; threadTurnStartIndex?: number }
type Page = { data: Turn[]; nextCursor?: string | null }
const changed = () => new Error('Conversation changed. Refresh before trying again.')

async function read(host: Host, threadId: string, includeTurns: boolean): Promise<History> {
  const result = await host.rpc('thread/read', { threadId, includeTurns }) as History
  if (!result?.thread || result.thread.id !== threadId) throw changed()
  return result
}

async function list(host: Host, threadId: string, limit: number, itemsView: 'full' | 'notLoaded', cursor?: string | null) {
  const result = await host.rpc('thread/turns/list', {
    threadId, sortDirection: 'desc', itemsView, limit, ...(cursor ? { cursor } : {}),
  }) as Page
  if (!Array.isArray(result?.data) || result.data.length > limit || result.data.some(t => !t?.id)
      || (result.nextCursor && (!result.data.length || result.nextCursor === cursor))) throw changed()
  return result
}

// The existing UI uses absolute turn indexes for file operations. Count only
// headers outside the visible window, never fetch older tool output to count it.
async function headers(host: Host, threadId: string, count = Infinity, cursor?: string | null) {
  const ids: string[] = []
  const seen = new Set<string>()
  do {
    const page = await list(host, threadId, Math.min(500, count - ids.length), 'notLoaded', cursor)
    ids.push(...page.data.map(t => t.id))
    cursor = page.nextCursor
    if (cursor && seen.has(cursor)) throw changed()
    if (cursor) seen.add(cursor)
  } while (cursor && ids.length < count)
  return { ids, cursor }
}

// Keep only opaque cursors and offsets. Changes to the thread invalidate the fast path.
const anchors = new WeakMap<Host, Map<string, { cursor: string; start: number }>>()

async function hydrate(host: Host, thread: Thread, limit: number, beforeId?: string): Promise<History> {
  let cursor: string | null | undefined
  let start: number | undefined
  const cache = anchors.get(host) ?? new Map<string, { cursor: string; start: number }>()
  anchors.set(host, cache)
  const key = (id: string) => JSON.stringify([thread.id, thread.updatedAt, id])
  const cached = beforeId && cache.get(key(beforeId))
  if (cached) {
    cursor = cached.cursor
    start = cached.start
  } else if (beforeId) {
    const { ids } = await headers(host, thread.id)
    const index = ids.indexOf(beforeId)
    if (index < 0) throw changed()
    if (index === ids.length - 1) return { thread: { ...thread, turns: [] }, threadTurnStartIndex: 0 }
    const prefix = await headers(host, thread.id, index + 1)
    if (prefix.ids[index] !== beforeId || !prefix.cursor) throw changed()
    cursor = prefix.cursor
    start = ids.length - index - 1
  }
  const page = await list(host, thread.id, limit, 'full', cursor)
  const offset = start !== undefined ? start - page.data.length
    : page.nextCursor ? (await headers(host, thread.id, Infinity, page.nextCursor)).ids.length : 0
  if (offset < 0) throw changed()
  const turns = [...page.data].reverse()
  if (page.nextCursor && turns.length && offset > 0) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value!)
    cache.set(key(turns[0].id), { cursor: page.nextCursor, start: offset })
  }
  return { thread: { ...thread, turns }, threadTurnStartIndex: offset }
}

export async function readHistoryPage(host: Host, threadId: string, limit: number, beforeId?: string) {
  const { thread } = await read(host, threadId, false)
  return thread.historyMode === 'paginated' ? hydrate(host, thread, limit, beforeId) : null
}

export async function revertHistory(host: Host, threadId: string, numTurns: number, targetId?: string): Promise<History> {
  if (!threadId || !Number.isSafeInteger(numTurns) || numTurns < 1) throw changed()
  const { thread } = await read(host, threadId, false)
  if (['active', 'running', 'inProgress'].includes(thread.status?.type ?? '')) throw changed()
  if (thread.historyMode !== 'paginated') {
    const history = await read(host, threadId, true)
    const target = history.thread.turns.at(-numTurns)
    if (!target || (targetId && target.id !== targetId)) throw changed()
    return await host.rpc('thread/rollback', { threadId, numTurns }) as History
  }
  const { ids } = await headers(host, threadId, numTurns)
  const beforeTurnId = ids[numTurns - 1]
  if (!beforeTurnId || (targetId && targetId !== beforeTurnId)) throw changed()
  const result = await host.rpc('thread/revert', { threadId, beforeTurnId }) as History
  if (result?.thread?.id !== threadId) throw changed()
  anchors.delete(host)
  return hydrate(host, result.thread, 10)
}
