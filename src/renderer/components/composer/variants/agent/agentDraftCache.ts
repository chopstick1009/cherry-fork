import { cacheService } from '@data/CacheService'
import { isComposerClipboardTokenKind, isComposerInputTokenKind } from '@renderer/utils/composerTokenPolicy'
import type { CacheAgentComposerDraft } from '@shared/data/cache/cacheValueTypes'
import type { ConversationDraft } from '@shared/types/navigation'

import type { ComposerSerializedDraft, ComposerSerializedToken } from '../../tokens'

const DRAFT_CACHE_TTL = 24 * 60 * 60 * 1000

export type AgentComposerDraftCacheKey = `agent.composer_draft.session_${string}`

export const getAgentDraftCacheKey = (sessionId: string) => `agent.composer_draft.session_${sessionId}` as const

export type AgentComposerDraftCache = CacheAgentComposerDraft

export type RestoredAgentComposerDraftCache = AgentComposerDraftCache

interface AgentDraftCacheScope {
  workspaceKey: string
  agentId: string
}

const EMPTY_DRAFT_CACHE: AgentComposerDraftCache = {
  text: '',
  tokens: [],
  files: [],
  knowledgeBaseIds: [],
  workspaceKey: '',
  agentId: ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function getAgentDraftTokens(tokens: readonly ComposerSerializedToken[]) {
  return tokens.filter((token) => isComposerInputTokenKind(token.kind))
}

export function getCacheableAgentDraft(draft: ComposerSerializedDraft): ComposerSerializedDraft {
  return {
    text: draft.text,
    tokens: getAgentDraftTokens(draft.tokens)
  }
}

export function readAgentDraftCache(
  cacheKey: AgentComposerDraftCacheKey,
  scope: AgentDraftCacheScope
): RestoredAgentComposerDraftCache {
  const cached = cacheService.get(cacheKey)
  if (!isRecord(cached)) {
    return {
      ...EMPTY_DRAFT_CACHE,
      workspaceKey: scope.workspaceKey,
      agentId: scope.agentId
    }
  }

  const cachedAgentId = typeof cached.agentId === 'string' ? cached.agentId : ''
  if (cachedAgentId && cachedAgentId !== scope.agentId) {
    return {
      ...EMPTY_DRAFT_CACHE,
      workspaceKey: scope.workspaceKey,
      agentId: scope.agentId
    }
  }

  const draft = getCacheableAgentDraft({
    text: typeof cached.text === 'string' ? cached.text : '',
    tokens: Array.isArray(cached.tokens) ? cached.tokens : []
  })

  return {
    ...draft,
    files: Array.isArray(cached.files) ? cached.files : [],
    knowledgeBaseIds: Array.isArray(cached.knowledgeBaseIds)
      ? cached.knowledgeBaseIds.filter((id): id is string => typeof id === 'string')
      : [],
    workspaceKey: scope.workspaceKey,
    agentId: scope.agentId
  }
}

export function writeAgentDraftCache(cacheKey: AgentComposerDraftCacheKey, draft: AgentComposerDraftCache) {
  const cacheableDraft = getCacheableAgentDraft({ text: draft.text, tokens: [...draft.tokens] })
  cacheService.set(
    cacheKey,
    {
      ...cacheableDraft,
      files: [...draft.files],
      knowledgeBaseIds: [...draft.knowledgeBaseIds],
      workspaceKey: draft.workspaceKey,
      agentId: draft.agentId
    },
    DRAFT_CACHE_TTL
  )
}

/** Serializes a draft for another window; IPC carries in-memory attachments as bytes. */
export async function toConversationDraft(draft: AgentComposerDraftCache): Promise<ConversationDraft> {
  const files = await Promise.all(
    draft.files.map(async ({ blob, ...file }) =>
      blob ? { ...file, bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: blob.type } : file
    )
  )
  return { text: draft.text, tokens: draft.tokens, files, knowledgeBaseIds: draft.knowledgeBaseIds }
}

/** Appends a draft handed over from another window after what this composer already holds. */
export function appendConversationDraft(
  draft: RestoredAgentComposerDraftCache,
  handoff: ConversationDraft
): RestoredAgentComposerDraftCache {
  const separator = draft.text && handoff.text ? '\n' : ''
  const textOffset = draft.text.length + separator.length
  // Tokens the policy keeps in their own composer stay behind as plain text.
  const tokens = handoff.tokens.filter((token) => isComposerClipboardTokenKind(token.kind))
  return {
    ...draft,
    text: draft.text + separator + handoff.text,
    tokens: [
      ...draft.tokens,
      ...tokens.map((token) => ({
        ...token,
        index: token.index + draft.tokens.length,
        textOffset: token.textOffset + textOffset
      }))
    ],
    files: [
      ...draft.files,
      ...handoff.files.map(({ bytes, mimeType, ...file }) =>
        bytes ? { ...file, blob: new Blob([new Uint8Array(bytes)], { type: mimeType }) } : file
      )
    ],
    knowledgeBaseIds: [...new Set([...draft.knowledgeBaseIds, ...handoff.knowledgeBaseIds])]
  }
}
