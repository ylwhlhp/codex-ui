import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BackendQueueProcessor, ThreadWriterCoordinator } from './codexAppServerBridge'

describe('shared queue delivery', () => {
  let dir: string
  let processor: BackendQueueProcessor
  const rpc = vi.fn()
  const add = (id: string) => processor.mutate('shared', { action: 'add', message: { id, text: id } })
  const steer = () => processor.mutate('shared', { action: 'steer', id: 'A', expectedTurnId: 'live' })
  const read = async () => JSON.parse(await readFile(join(dir, '.codex-global-state.json'), 'utf8'))
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'codexui-queue-'))
    vi.stubEnv('CODEX_HOME', dir)
    await writeFile(join(dir, '.codex-global-state.json'), JSON.stringify({ other: true }))
    rpc.mockReset().mockResolvedValue({ turnId: 'live' })
    const server = { onNotification: () => () => {}, rpc }
    processor = new BackendQueueProcessor(server as never, new ThreadWriterCoordinator(server, { hasQueuedTurns: async () => false }))
    vi.spyOn(processor, 'scheduleThreadQueueDrain').mockImplementation(() => {})
  })
  afterEach(async () => {
    processor.dispose()
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true })
  })
  it('preserves concurrent additions, deduplicates IDs and moves only the intended item', async () => {
    await Promise.all([add('A'), add('B'), add('A')])
    await processor.mutate('other', { action: 'add', message: { id: 'C', text: 'elsewhere' } })
    await processor.mutate('shared', { action: 'move', id: 'B', targetId: 'A' })
    const result = await read()
    expect(result.other).toBe(true)
    expect(result['thread-queue-state'].shared.map((m: { id: string }) => m.id)).toEqual(['B', 'A'])
    expect(result['thread-queue-state'].other[0].id).toBe('C')
  })
  it('retains failed steering and sends only once across two devices', async () => {
    await add('A')
    rpc.mockImplementationOnce(async () => { throw new Error('stale turn') })
    await expect(steer()).rejects.toThrow('stale turn')
    expect((await read())['thread-queue-state'].shared[0].id).toBe('A')
    const results = await Promise.allSettled([steer(), steer()])
    expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected'])
    expect(rpc.mock.calls.filter(([m]) => m === 'turn/steer')).toHaveLength(2)
    expect((await read())['thread-queue-state']).toBeUndefined()
  })
  it('keeps the message on disk until the automatic send is acknowledged', async () => {
    vi.stubEnv('CODEXUI_SANDBOX_MODE', '')
    vi.stubEnv('CODEXUI_APPROVAL_POLICY', '')
    await processor.mutate('shared', { action: 'add', message: { id: 'A', text: 'test', uiAccess: 'danger-full-access' } })
    let retained = false
    rpc.mockImplementation(async method => {
      if (method === 'thread/read') return { thread: { status: { type: 'idle' }, turns: [] } }
      if (method === 'turn/start') {
        retained = (await read())['thread-queue-state']?.shared[0].id === 'A'
        return { turn: { id: 'new' } }
      }
      return {}
    })
    await processor.processThreadQueue('shared')
    expect(retained).toBe(true)
    expect(rpc).toHaveBeenCalledWith('turn/start', expect.objectContaining({
      approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' },
    }))
    expect((await read())['thread-queue-state']).toBeUndefined()
  })
})
