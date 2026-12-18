import type { ComposerDraftToken } from '../tokens'
import {
  composerFileTokenId,
  composerKnowledgeBaseTokenId,
  fileToComposerToken,
  getComposerTokenIds,
  knowledgeBaseToComposerToken
} from './shared/composerTokens'

export const AGENT_MANAGED_TOKEN_KINDS = ['file', 'knowledge'] as const satisfies readonly ComposerDraftToken['kind'][]
export const AGENT_MANAGED_TOKEN_KINDS_BEFORE_KNOWLEDGE_RESTORE = [
  'file'
] as const satisfies readonly ComposerDraftToken['kind'][]

export const agentFileToComposerToken = fileToComposerToken
export const agentKnowledgeBaseToComposerToken = knowledgeBaseToComposerToken
export const getAgentComposerTokenIds = getComposerTokenIds

export const agentComposerTokenId = {
  file: composerFileTokenId,
  knowledge: composerKnowledgeBaseTokenId
}
