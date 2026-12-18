import { beforeEach, describe, expect, it, vi } from 'vitest'

import { cacheService } from '@data/CacheService'

import type { ComposerSerializedToken } from '../../tokens'
import {
  getAgentDraftCacheKey,
  getAgentDraftTokens,
  readAgentDraftCache,
  writeAgentDraftCache
} from '../agent/agentDraftCache'

vi.mock('@data/CacheService', () => ({
  cacheService: {
    get: vi.fn(),
    set: vi.fn()
  }
}))

const knowledgeToken: ComposerSerializedToken = {
  id: 'knowledge:kb-1',
  kind: 'knowledge',
  label: 'Notes',
  promptText: 'The user attached knowledge base "Notes" (id: kb-1) — use that id with the kb_* tools.',
  index: 1,
  textOffset: 22
}

const fileToken: ComposerSerializedToken = {
  id: 'file:source-1',
  kind: 'file',
  label: 'doc.pdf',
  index: 2,
  textOffset: 0
}

const folderToken: ComposerSerializedToken = {
  id: 'folder:/workspace/project',
  kind: 'folder',
  label: 'project',
  promptText: '/workspace/project',
  index: 3,
  textOffset: 22
}

const linkToken: ComposerSerializedToken = {
  id: 'link-token-1',
  kind: 'link',
  label: 'example.com/docs',
  promptText: 'https://example.com/docs',
  index: 4,
  textOffset: 41
}

const legacyCommandToken: ComposerSerializedToken = {
  id: 'command:legacy',
  kind: 'command',
  label: 'Legacy command',
  index: 5,
  textOffset: 0
}

const file = { fileTokenSourceId: 'source-1', name: 'doc.pdf', path: '/workspace/doc.pdf' } as any
const scope = { workspaceKey: 'workspace-1\0/workspace', agentId: 'agent-1' }

describe('agentDraftCache', () => {
  beforeEach(() => {
    vi.mocked(cacheService.get).mockReset()
    vi.mocked(cacheService.set).mockReset()
  })

  it('keeps every active input token, including file and knowledge tokens', () => {
    expect(getAgentDraftTokens([knowledgeToken, fileToken, folderToken, linkToken, legacyCommandToken])).toEqual([
      knowledgeToken,
      fileToken,
      folderToken,
      linkToken
    ])
  })

  it('round-trips a complete same-workspace draft', () => {
    const draft = {
      text: 'draft text',
      tokens: [knowledgeToken, fileToken, folderToken, linkToken],
      files: [file],
      knowledgeBaseIds: ['kb-1'],
      ...scope
    }
    writeAgentDraftCache(getAgentDraftCacheKey('session-1'), draft)

    const written = vi.mocked(cacheService.set).mock.calls[0][1]
    vi.mocked(cacheService.get).mockReturnValue(written)
    expect(readAgentDraftCache(getAgentDraftCacheKey('session-1'), scope)).toEqual({
      ...draft
    })
  })

  it('does not carry a session draft across an agent change', () => {
    vi.mocked(cacheService.get).mockReturnValue({
      text: 'draft for agent one',
      tokens: [knowledgeToken],
      files: [file],
      knowledgeBaseIds: ['kb-1'],
      workspaceKey: scope.workspaceKey,
      agentId: 'agent-1'
    })

    expect(
      readAgentDraftCache(getAgentDraftCacheKey('session-1'), {
        ...scope,
        agentId: 'agent-2'
      })
    ).toEqual({
      text: '',
      tokens: [],
      files: [],
      knowledgeBaseIds: [],
      workspaceKey: scope.workspaceKey,
      agentId: 'agent-2'
    })
  })
})
