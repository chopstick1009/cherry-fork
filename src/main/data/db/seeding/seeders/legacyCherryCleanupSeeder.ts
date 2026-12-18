import { and, eq, inArray } from 'drizzle-orm'

import { ENDPOINT_TYPE } from '@cherrystudio/provider-registry'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { loggerService } from '@logger'

import type { DbType, ISeeder } from '../../types'

const logger = loggerService.withContext('LegacyCherryCleanupSeeder')

const RETIRED_PROVIDER_IDS = ['cherryai', 'cherryai-subscription'] as const
const RETIRED_DEFAULT_MODEL_ID = 'cherryai::qwen'
const DEFAULT_MODEL_PREFERENCE_KEYS = [
  'chat.default_model_id',
  'feature.quick_assistant.model_id',
  'feature.translate.model_id'
] as const

type ProviderRow = typeof userProviderTable.$inferSelect
type ModelRow = typeof userModelTable.$inferSelect

// Only rows that still match the retired seed are removed; user-edited rows stay untouched.
function isUnchangedSeededProvider(row: ProviderRow): boolean {
  if (row.providerId === 'cherryai') {
    return (
      row.presetProviderId === 'cherryai' &&
      row.name === 'CherryAI' &&
      row.logoKey == null &&
      JSON.stringify(row.endpointConfigs) ===
        JSON.stringify({
          [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://api.cherry-ai.com' }
        }) &&
      row.defaultChatEndpoint === ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS &&
      (row.apiKeys?.length ?? 0) === 0 &&
      row.authConfig == null &&
      row.providerSettings == null &&
      row.isEnabled
    )
  }
  return (
    row.providerId === 'cherryai-subscription' &&
    row.presetProviderId === 'cherryai' &&
    row.name === 'CherryAI' &&
    row.logoKey == null &&
    row.endpointConfigs == null &&
    row.defaultChatEndpoint === ENDPOINT_TYPE.ANTHROPIC_MESSAGES &&
    (row.apiKeys?.length ?? 0) === 0 &&
    row.authConfig == null &&
    row.providerSettings == null &&
    row.isEnabled
  )
}

function isUnchangedSeededDefaultModel(row: ModelRow): boolean {
  return (
    row.id === RETIRED_DEFAULT_MODEL_ID &&
    row.providerId === 'cherryai' &&
    row.modelId === 'qwen' &&
    row.presetModelId == null &&
    row.name === 'Qwen' &&
    row.description == null &&
    row.group === 'Qwen' &&
    row.capabilities?.length === 0 &&
    row.inputModalities == null &&
    row.inputModalitiesExplicit === false &&
    row.outputModalities == null &&
    row.endpointTypes == null &&
    row.contextWindow == null &&
    row.maxInputTokens == null &&
    row.maxOutputTokens == null &&
    row.supportsStreaming === true &&
    row.reasoning == null &&
    row.parameters == null &&
    row.pricing == null &&
    row.isEnabled &&
    !row.isHidden &&
    !row.isDeprecated &&
    row.notes == null
  )
}

/** Drops the retired CherryAI/Cherry Cloud seed, leaving anything the user changed in place. */
export class LegacyCherryCleanupSeeder implements ISeeder {
  readonly name = 'legacyCherryCleanup'
  readonly version = '1'
  readonly description =
    'Remove untouched CherryAI and Cherry Cloud provider rows, models and default-model preferences'

  run(db: DbType): void {
    db.transaction((tx) => {
      let removedProviders = 0
      let removedModels = 0
      let clearedPreferences = 0

      const providers = tx
        .select()
        .from(userProviderTable)
        .where(inArray(userProviderTable.providerId, [...RETIRED_PROVIDER_IDS]))
        .all()
      for (const provider of providers) {
        if (!isUnchangedSeededProvider(provider)) continue
        if (provider.providerId === 'cherryai') {
          // Keep the provider when user-owned models still depend on it.
          const models = tx
            .select()
            .from(userModelTable)
            .where(eq(userModelTable.providerId, provider.providerId))
            .all()
          if (models.some((model) => !isUnchangedSeededDefaultModel(model))) continue
        }
        tx.delete(userProviderTable).where(eq(userProviderTable.providerId, provider.providerId)).run()
        removedProviders += 1
      }

      const [seededModel] = tx
        .select()
        .from(userModelTable)
        .where(eq(userModelTable.id, RETIRED_DEFAULT_MODEL_ID))
        .limit(1)
        .all()
      if (seededModel && isUnchangedSeededDefaultModel(seededModel)) {
        tx.delete(userModelTable).where(eq(userModelTable.id, RETIRED_DEFAULT_MODEL_ID)).run()
        removedModels += 1
      }

      const [remainingDefaultModel] = tx
        .select({ id: userModelTable.id })
        .from(userModelTable)
        .where(eq(userModelTable.id, RETIRED_DEFAULT_MODEL_ID))
        .limit(1)
        .all()
      const preferences = remainingDefaultModel
        ? []
        : tx
            .select({ key: preferenceTable.key, value: preferenceTable.value })
            .from(preferenceTable)
            .where(
              and(
                eq(preferenceTable.scope, 'default'),
                inArray(preferenceTable.key, [...DEFAULT_MODEL_PREFERENCE_KEYS])
              )
            )
            .all()
      for (const preference of preferences) {
        if (preference.value !== RETIRED_DEFAULT_MODEL_ID) continue
        tx.delete(preferenceTable)
          .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, preference.key)))
          .run()
        clearedPreferences += 1
      }

      if (removedProviders > 0 || removedModels > 0 || clearedPreferences > 0) {
        logger.info('Removed retired Cherry seed rows', { removedProviders, removedModels, clearedPreferences })
      }
    })
  }
}
