import { describe, expect, it } from 'vitest'

import type { Model } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'

import { AGENT_RUNTIME_CAPABILITIES } from '../agentRuntimeCapabilities'
import { normalizePiDisabledToolId } from '../piBuiltinTools'

function makeProvider(overrides: Partial<Provider>): Provider {
  return {
    id: 'p',
    name: 'P',
    defaultChatEndpoint: 'anthropic-messages',
    endpointConfigs: { 'anthropic-messages': { adapterFamily: 'anthropic' } },
    ...overrides
  } as Provider
}

function makeModel(overrides: Partial<Model>): Model {
  return {
    id: 'p::m',
    providerId: 'p',
    name: 'M',
    capabilities: [],
    contextWindow: 128_000,
    supportsStreaming: true,
    isEnabled: true,
    isHidden: false,
    ...overrides
  }
}

describe('AGENT_RUNTIME_CAPABILITIES', () => {
  it.each(['pi', 'pi-durable'] as const)('offers PowerShell only on Windows for %s', (runtime) => {
    const tools = AGENT_RUNTIME_CAPABILITIES[runtime].builtinTools
    expect(tools('win32').map((tool) => tool.id)).toContain('powershell')
    expect(tools('darwin').map((tool) => tool.id)).not.toContain('powershell')
    expect(tools('linux').map((tool) => tool.id)).not.toContain('powershell')
    expect(normalizePiDisabledToolId('PowerShell')).toBe('powershell')
  })

  it.each(['pi', 'pi-durable'] as const)('accepts a normal pi-compatible model for %s', (runtime) => {
    expect(AGENT_RUNTIME_CAPABILITIES[runtime].isModelCompatible?.(makeProvider({}), makeModel({}))).toBe(true)
    expect(AGENT_RUNTIME_CAPABILITIES['claude-code'].isModelCompatible?.(makeProvider({}), makeModel({}))).toBe(true)
    expect(AGENT_RUNTIME_CAPABILITIES[runtime].isModelCompatible?.(undefined, makeModel({}))).toBe(false)
  })
})
