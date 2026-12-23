import { describe, expect, it } from 'vitest'
import { buildAppServerArgs } from './appServerRuntimeConfig'

describe('app-server runtime config', () => {
  it('enables Codex memories by default for spawned app-server processes', () => {
    const args = buildAppServerArgs()
    const featureIndex = args.indexOf('features.memories=true')

    expect(featureIndex).toBeGreaterThan(0)
    expect(args[featureIndex - 1]).toBe('-c')
  })

  it('can disable Codex memories through runtime configuration', () => {
    process.env.CODEXUI_MEMORIES = 'false'
    try {
      const args = buildAppServerArgs()
      const featureIndex = args.indexOf('features.memories=false')

      expect(featureIndex).toBeGreaterThan(0)
      expect(args[featureIndex - 1]).toBe('-c')
      expect(args).not.toContain('features.memories=true')
    } finally {
      delete process.env.CODEXUI_MEMORIES
    }
  })
})

import { vi } from 'vitest'
import { applyTurnAccess, readCliVersion, resolveAppServerRuntimeConfig } from './appServerRuntimeConfig'

it('defaults to project-limited writes with approval and honors explicit host settings', () => {
  try {
    vi.stubEnv('CODEXUI_SANDBOX_MODE', '')
    vi.stubEnv('CODEXUI_APPROVAL_POLICY', '')
    expect(buildAppServerArgs()).toContain('sandbox_mode="workspace-write"')
    expect(buildAppServerArgs()).toContain('approval_policy="on-request"')
    expect(resolveAppServerRuntimeConfig().maxSandboxMode).toBe('danger-full-access')
    expect(applyTurnAccess({})).toEqual({ sandboxPolicy: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
    expect(applyTurnAccess({ uiAccess: 'danger-full-access', threadId: 't' })).toEqual({
      threadId: 't', sandboxPolicy: { type: 'dangerFullAccess' }, approvalPolicy: 'never',
    })
    expect(applyTurnAccess({ uiAccess: 'workspace-write', approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } }))
      .toEqual({ sandboxPolicy: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
    expect(applyTurnAccess({ uiAccess: 'read-only' })).toEqual({ sandboxPolicy: { type: 'readOnly' }, approvalPolicy: 'on-request' })
    vi.stubEnv('CODEXUI_SANDBOX_MODE', 'workspace-write')
    expect(resolveAppServerRuntimeConfig().maxSandboxMode).toBe('workspace-write')
    expect(() => applyTurnAccess({ uiAccess: 'danger-full-access' })).toThrow()
    vi.stubEnv('CODEXUI_SANDBOX_MODE', 'danger-full-access')
    vi.stubEnv('CODEXUI_APPROVAL_POLICY', 'untrusted')
    expect(applyTurnAccess({ uiAccess: 'danger-full-access' }).approvalPolicy).toBe('untrusted')
    vi.stubEnv('CODEXUI_SANDBOX_MODE', 'read-only')
    expect(() => applyTurnAccess({ uiAccess: 'danger-full-access' })).toThrow()
    expect(() => applyTurnAccess({ uiAccess: 'workspace-write' })).toThrow()
  } finally {
    vi.unstubAllEnvs()
  }
})

it('reads the executable version from the handshake including alpha builds', () => {
  expect(readCliVersion('codex-web-local/0.166.0-alpha.5.1 (Windows)')).toBe('0.166.0-alpha.5.1')
  expect(readCliVersion(undefined)).toBeUndefined()
})

it('does not override host defaults in the development launcher', async () => {
  const { readFile } = await import('node:fs/promises')
  const source = await readFile(new URL('../../scripts/dev.cjs', import.meta.url), 'utf8')
  expect(source).not.toMatch(/CODEXUI_(SANDBOX_MODE|APPROVAL_POLICY):/)
})
