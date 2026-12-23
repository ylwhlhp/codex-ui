import { modelOptionsFor, resolveEffort } from '../modelCapabilities'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getAppServerHealth,
  getAvailableModelIds,
  getThreadDetail,
  getWorkspaceRootsState,
  listDirectoryComposioConnectors,
  releaseThreadWriter,
  resumeThread,
  startThreadTurn,
  subscribeCodexNotifications,
} from './codexGateway'

const rpcClientMocks = vi.hoisted(() => ({
  subscribeRpcNotifications: vi.fn(),
}))

vi.mock('./codexRpcClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('./codexRpcClient')>(),
  subscribeRpcNotifications: rpcClientMocks.subscribeRpcNotifications,
}))

function mockRpcFetch(): { requests: Array<{ method: string, params: Record<string, unknown> }> } {
  const requests: Array<{ method: string, params: Record<string, unknown> }> = []

  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string'
      ? JSON.parse(init.body) as { method: string, params: Record<string, unknown> }
      : { method: '', params: {} }

    requests.push(body)

    return new Response(JSON.stringify({
      result: {
        turn: {
          id: `turn-${requests.length}`,
        },
      },
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
      },
    })
  }))

  return { requests }
}

describe('workspace roots state cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    rpcClientMocks.subscribeRpcNotifications.mockReset()
  })

  it('reloads Desktop project metadata after a realtime projects invalidation', async () => {
    let notificationHandler: ((notification: { method: string; params?: unknown }) => void) | undefined
    rpcClientMocks.subscribeRpcNotifications.mockImplementation((handler) => {
      notificationHandler = handler
      return vi.fn()
    })
    let requestCount = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      requestCount += 1
      const projectName = requestCount === 1 ? 'Alpha' : 'Beta'
      return new Response(JSON.stringify({
        data: {
          order: [],
          labels: {},
          active: [],
          projectOrder: ['local-project'],
          remoteProjects: [],
          localProjects: [{ id: 'local-project', name: projectName, rootPaths: ['/tmp/project'] }],
          threadProjectAssignments: {},
          projectlessThreadIds: [],
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    subscribeCodexNotifications(vi.fn())
    expect((await getWorkspaceRootsState()).localProjects?.[0]?.name).toBe('Alpha')
    notificationHandler?.({
      method: 'codex-ui/state-invalidated',
      params: { scopes: ['projects'], reason: 'filesystem', revision: 1 },
    })

    expect((await getWorkspaceRootsState()).localProjects?.[0]?.name).toBe('Beta')
    expect(requestCount).toBe(2)
  })
})

describe('startThreadTurn collaboration mode payloads', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends default collaboration mode explicitly after a plan turn', async () => {
    const { requests } = mockRpcFetch()

    await startThreadTurn('thread-1', 'make a plan', [], 'gpt-5.4', 'medium', undefined, [], 'plan')
    await startThreadTurn('thread-1', 'implement it', [], 'gpt-5.4', 'medium', undefined, [], 'default')

    expect(requests).toHaveLength(2)
    expect(requests[0].method).toBe('codex-ui/turn/start')
    expect(requests[0].params.collaborationMode).toEqual({
      mode: 'plan',
      settings: {
        model: 'gpt-5.4',
        reasoning_effort: 'medium',
        developer_instructions: null,
      },
    })
    expect(requests[1].method).toBe('codex-ui/turn/start')
    expect(requests[1].params.collaborationMode).toEqual({
      mode: 'default',
      settings: {
        model: 'gpt-5.4',
        reasoning_effort: 'medium',
        developer_instructions: null,
      },
    })
  })
})

describe('listDirectoryComposioConnectors', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends search queries as query params expected by the server', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input))
      return new Response(JSON.stringify({
        data: [],
        nextCursor: null,
        total: 0,
      }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      })
    }))

    await listDirectoryComposioConnectors('instagram', '50', 25)

    expect(requests).toEqual(['/codex-api/composio/connectors?query=instagram&cursor=50&limit=25'])
  })
})

describe('getAvailableModelIds', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses provider models without waiting for model/list when provider models are required', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input))
      if (String(input) === '/codex-api/provider-models') {
        return new Response(JSON.stringify({
          data: ['big-pickle', 'deepseek-v4-flash-free'],
          exclusive: true,
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      throw new Error(`unexpected request ${String(input)}`)
    }))

    await expect(getAvailableModelIds({
      includeProviderModels: true,
      requireProviderModels: true,
    })).resolves.toEqual(['big-pickle', 'deepseek-v4-flash-free'])
    expect(requests).toEqual(['/codex-api/provider-models'])
  })

  it('requests models for an explicit thread provider', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input))
      if (String(input) === '/codex-api/provider-models?provider=opencode-zen') {
        return new Response(JSON.stringify({
          data: ['big-pickle', 'ring-2.6-1t-free'],
          exclusive: true,
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      throw new Error(`unexpected request ${String(input)}`)
    }))

    await expect(getAvailableModelIds({
      includeProviderModels: true,
      requireProviderModels: true,
      providerId: 'opencode-zen',
    })).resolves.toEqual(['big-pickle', 'ring-2.6-1t-free'])
    expect(requests).toEqual(['/codex-api/provider-models?provider=opencode-zen'])
  })

  it('falls back to model/list when provider models are optional and unavailable', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(String(input))
      if (String(input) === '/codex-api/provider-models') {
        return new Response(JSON.stringify({ data: [] }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string }
        : { method: '' }
      expect(body.method).toBe('model/list')
      return new Response(JSON.stringify({
        result: {
          data: [
            { id: 'gpt-5.5' },
            { model: 'gpt-5.4-mini' },
          ],
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    await expect(getAvailableModelIds({
      includeProviderModels: true,
    })).resolves.toEqual(['gpt-5.5', 'gpt-5.4-mini'])
    expect(requests).toEqual(['/codex-api/provider-models', '/codex-api/rpc'])
  })
})

describe('getThreadDetail', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads modelProvider from nested thread payloads returned by thread/read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string; params: Record<string, unknown> }
        : { method: '', params: {} }
      expect(body.method).toBe('thread/read')
      return new Response(JSON.stringify({
        result: {
          thread: {
            id: body.params.threadId,
            modelProvider: 'opencode_zen',
            turns: [],
          },
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    await expect(getThreadDetail('legacy-thread')).resolves.toMatchObject({
      modelProvider: 'opencode_zen',
    })
  })
})

describe('getAppServerHealth', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the authenticated managed process health endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/codex-api/health')
      return new Response(JSON.stringify({
        data: {
          state: 'restarting',
          commandSource: 'path',
          codexHome: 'C:\\Users\\me\\.codex',
          startedAtIso: null,
          lastReadyAtIso: null,
          restartAttempts: 2,
          lastExitCode: 1,
          lastError: 'exited',
          stderr: [],
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))

    await expect(getAppServerHealth()).resolves.toMatchObject({ state: 'restarting', restartAttempts: 2 })
  })
})

describe('resumeThread', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('coalesces repeated resume failures for the same thread', async () => {
    const requests: Array<{ method: string; params: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string; params: Record<string, unknown> }
        : { method: '', params: {} }
      requests.push(body)
      return new Response(JSON.stringify({ error: 'no rollout found for thread id missing-thread' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    const results = await Promise.allSettled([
      resumeThread('missing-thread'),
      resumeThread('missing-thread'),
    ])

    expect(results.every((result) => result.status === 'rejected')).toBe(true)
    expect(requests).toEqual([
      { method: 'thread/resume', params: { threadId: 'missing-thread' } },
    ])
  })

  it('surfaces an active writer conflict without falling back to a passive read', async () => {
    const requests: Array<{ method: string; params: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string; params: Record<string, unknown> }
        : { method: '', params: {} }
      requests.push(body)

      if (body.method === 'thread/resume') {
        return new Response(JSON.stringify({
          error: 'thread shared-thread already has an active writer',
        }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      return new Response(JSON.stringify({
        result: {
          thread: {
            id: 'shared-thread',
            model: 'gpt-5.6-sol',
            modelProvider: 'openai',
            turns: [],
          },
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    await expect(resumeThread('shared-thread')).rejects.toThrow('already has an active writer')
    expect(requests).toEqual([
      { method: 'thread/resume', params: { threadId: 'shared-thread' } },
    ])
  })

  it('evicts a stalled resume so later resume attempts are not pinned forever', async () => {
    vi.useFakeTimers()
    const requests: Array<{ method: string; params: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string; params: Record<string, unknown> }
        : { method: '', params: {} }
      requests.push(body)
      return new Promise<Response>(() => undefined)
    }))

    const first = resumeThread('stalled-thread')
    void resumeThread('stalled-thread')
    expect(requests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(30_000)

    const retried = resumeThread('stalled-thread')
    expect(retried).not.toBe(first)
    expect(requests).toEqual([
      { method: 'thread/resume', params: { threadId: 'stalled-thread' } },
      { method: 'thread/resume', params: { threadId: 'stalled-thread' } },
    ])
  })

  it('releases the writer through the bridge coordinator and reacquires it on the next resume', async () => {
    const requests: Array<{ method: string; params: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { method: string; params: Record<string, unknown> }
        : { method: '', params: {} }
      requests.push(body)
      return new Response(JSON.stringify({
        result: body.method === 'codex-ui/thread/release'
          ? { status: 'unsubscribed' }
          : { thread: { id: 'handoff-thread', turns: [] } },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }))

    await resumeThread('handoff-thread')
    await releaseThreadWriter('handoff-thread')
    await resumeThread('handoff-thread')

    expect(requests).toEqual([
      { method: 'thread/resume', params: { threadId: 'handoff-thread' } },
      { method: 'codex-ui/thread/release', params: { threadId: 'handoff-thread' } },
      { method: 'thread/resume', params: { threadId: 'handoff-thread' } },
    ])
  })
})

describe('live message routing', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('steers the exact running turn with the same text, images and skills, never starting another turn', async () => {
    const sent: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      sent.push(JSON.parse(init.body))
      return Response.json({ result: { turnId: 'active' } })
    }))
    expect(await startThreadTurn('th', 'more', ['https://example.test/img'], 'model', 'high',
      [{ name: 'demo', path: '/demo' }], [], 'plan', 'active')).toBe('active')
    expect(sent).toHaveLength(1)
    expect(sent[0].method).toBe('turn/steer')
    expect(sent[0].params).toMatchObject({ threadId: 'th', expectedTurnId: 'active' })
    expect(sent[0].params.input.map((i: any) => i.type)).toEqual(['text', 'image', 'skill'])
    expect(sent[0].params.model).toBeUndefined()
  })
  it('does not restart on a stale or mismatched reply', async () => {
    const fetcher = vi.fn(async () => Response.json({ result: { turnId: 'different' } }))
    vi.stubGlobal('fetch', fetcher)
    await expect(startThreadTurn('t', 'more', [], undefined, undefined, [], [], undefined, 'active')).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

it('uses the model catalogue for new effort levels, defaults and fast capability', async () => {
  const data = [{ id: 'test-new', defaultReasoningEffort: 'max', additionalSpeedTiers: ['fast'],
    supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'max' }, { reasoningEffort: 'max' }] }]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ result: { data } })))
  try {
    await getAvailableModelIds({ includeProviderModels: false })
    expect(modelOptionsFor('test-new')).toMatchObject({ efforts: ['high', 'max'], fast: true })
    expect(resolveEffort('test-new', 'medium')).toBe('max')
    expect(resolveEffort('test-new', 'high')).toBe('high')
    expect(resolveEffort('unknown', 'medium')).toBe('medium')
  } finally { vi.unstubAllGlobals() }
})
