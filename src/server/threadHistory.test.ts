import { describe, expect, it, vi } from 'vitest'
import { readHistoryPage, revertHistory } from './threadHistory'

function fixture(mode = 'paginated') {
  const turns = Array.from({ length: 26 }, (_, n) => ({ id: 't' + n, items: [], status: 'completed' }))
  const rpc = vi.fn(async (method: string, params: any): Promise<any> => {
    if (method === 'thread/read') return { thread: { id: 'th', historyMode: mode, turns: params.includeTurns ? turns : [] } }
    if (method === 'thread/turns/list') {
      const offset = Number(params.cursor || 0)
      const data = [...turns].reverse().slice(offset, offset + params.limit)
      return { data, nextCursor: offset + data.length < turns.length ? String(offset + data.length) : null }
    }
    if (method === 'thread/revert') {
      turns.splice(turns.findIndex(t => t.id === params.beforeTurnId))
      return { thread: { id: 'th', historyMode: mode, turns: [] } }
    }
    if (method === 'thread/rollback') return { thread: { id: 'th', turns: turns.slice(0, -params.numTurns) } }
    throw new Error('unexpected ' + method)
  })
  return { rpc }
}

describe('thread history compatibility', () => {
  it('loads a bounded page with true indexes and opaque cursors', async () => {
    const server = fixture()
    const latest = await readHistoryPage(server, 'th', 10)
    expect(latest?.threadTurnStartIndex).toBe(16)
    expect(latest?.thread.turns[0].id).toBe('t16')
    const previousCalls = server.rpc.mock.calls.length
    const older = await readHistoryPage(server, 'th', 10, 't16')
    expect(server.rpc.mock.calls.length - previousCalls).toBe(2)
    expect(older?.threadTurnStartIndex).toBe(6)
    expect(older?.thread.turns.map(t => t.id)).toEqual(Array.from({ length: 10 }, (_, n) => 't' + (n + 6)))
    expect(server.rpc.mock.calls.some(([, p]) => p.includeTurns)).toBe(false)
    expect(server.rpc.mock.calls.filter(([, p]) => p.itemsView === 'full').length).toBe(2)
  })
  it('reverts at the requested ID, rehydrates the retained page and never touches files', async () => {
    const server = fixture()
    const result = await revertHistory(server, 'th', 3, 't23')
    expect(server.rpc).toHaveBeenCalledWith('thread/revert', { threadId: 'th', beforeTurnId: 't23' })
    expect(result.thread.turns.at(-1)?.id).toBe('t22')
    expect(result.threadTurnStartIndex).toBe(13)
  })
  it('uses legacy rollback only on legacy threads', async () => {
    const server = fixture('legacy')
    await revertHistory(server, 'th', 2, 't24')
    expect(server.rpc).toHaveBeenCalledWith('thread/rollback', { threadId: 'th', numTurns: 2 })
  })
  it.each(['legacy', 'paginated'])('rejects stale %s history before any mutation', async mode => {
    const server = fixture(mode)
    await expect(revertHistory(server, 'th', 2, 't23')).rejects.toThrow(/changed/)
    expect(server.rpc.mock.calls.some(([m]) => m === 'thread/rollback' || m === 'thread/revert')).toBe(false)
  })
})
