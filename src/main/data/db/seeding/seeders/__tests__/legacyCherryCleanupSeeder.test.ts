import { setupTestDatabase } from '@test-helpers/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { LegacyCherryCleanupSeeder } from '@data/db/seeding/seeders/legacyCherryCleanupSeeder'
import { generateOrderKeyBetween } from '@data/services/utils/orderKey'
import { ENDPOINT_TYPE } from '@shared/data/types/model'

const DEFAULT_MODEL_ID = 'cherryai::qwen'
const CHERRYAI_PROVIDER = {
  providerId: 'cherryai',
  presetProviderId: 'cherryai',
  name: 'CherryAI',
  endpointConfigs: { [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://api.cherry-ai.com' } },
  defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
  authConfig: null,
  providerSettings: null,
  isEnabled: true
}
const CLOUD_PROVIDER = {
  providerId: 'cherryai-subscription',
  presetProviderId: 'cherryai',
  name: 'CherryAI',
  endpointConfigs: null,
  defaultChatEndpoint: ENDPOINT_TYPE.ANTHROPIC_MESSAGES,
  authConfig: null,
  providerSettings: null,
  isEnabled: true
}
const SEEDED_MODEL = {
  id: DEFAULT_MODEL_ID,
  providerId: 'cherryai',
  modelId: 'qwen',
  presetModelId: null,
  name: 'Qwen',
  description: null,
  group: 'Qwen',
  capabilities: [],
  inputModalities: null,
  outputModalities: null,
  endpointTypes: null,
  contextWindow: null,
  maxInputTokens: null,
  maxOutputTokens: null,
  supportsStreaming: true,
  reasoning: null,
  parameters: null,
  pricing: null,
  isEnabled: true,
  isHidden: false,
  isDeprecated: false,
  notes: null
}

describe('LegacyCherryCleanupSeeder', () => {
  const dbh = setupTestDatabase()

  const providerRow = (row: typeof CHERRYAI_PROVIDER | typeof CLOUD_PROVIDER) => ({
    ...row,
    orderKey: generateOrderKeyBetween(null, null)
  })
  const modelRow = (patch: Partial<typeof SEEDED_MODEL> = {}) => ({
    ...SEEDED_MODEL,
    ...patch,
    orderKey: generateOrderKeyBetween(null, null)
  })
  const seedDefaultPreferences = async (value: string) => {
    await dbh.db.insert(preferenceTable).values(
      ['chat.default_model_id', 'feature.quick_assistant.model_id', 'feature.translate.model_id'].map((key) => ({
        scope: 'default',
        key,
        value
      }))
    )
  }

  it('removes untouched CherryAI and Cherry Cloud provider rows, the seeded model, and their default preferences', async () => {
    await dbh.db.insert(userProviderTable).values([providerRow(CHERRYAI_PROVIDER), providerRow(CLOUD_PROVIDER)])
    await dbh.db.insert(userModelTable).values(modelRow())
    await seedDefaultPreferences(DEFAULT_MODEL_ID)
    await dbh.db.insert(preferenceTable).values({ scope: 'default', key: 'app.language', value: 'en-us' })

    new LegacyCherryCleanupSeeder().run(dbh.db)

    expect(await dbh.db.select().from(userProviderTable)).toHaveLength(0)
    expect(await dbh.db.select().from(userModelTable)).toHaveLength(0)
    const preferences = await dbh.db.select().from(preferenceTable)
    expect(preferences.map((row) => row.key)).toEqual(['app.language'])
  })

  it('preserves a user-edited provider and non-Cherry default selections, and removes untouched seeded rows', async () => {
    await dbh.db.insert(userProviderTable).values({ ...providerRow(CHERRYAI_PROVIDER), name: 'My CherryAI' })
    await dbh.db.insert(userModelTable).values(modelRow())
    await dbh.db.insert(preferenceTable).values([
      { scope: 'default', key: 'chat.default_model_id', value: 'openai::gpt-4o' },
      { scope: 'default', key: 'feature.quick_assistant.model_id', value: DEFAULT_MODEL_ID }
    ])

    new LegacyCherryCleanupSeeder().run(dbh.db)

    const [provider] = await dbh.db.select().from(userProviderTable).where(eq(userProviderTable.providerId, 'cherryai'))
    expect(provider?.name).toBe('My CherryAI')
    expect(await dbh.db.select().from(userModelTable)).toHaveLength(0)
    expect(await readPreference('chat.default_model_id')).toBe('openai::gpt-4o')
    expect(await readPreference('feature.quick_assistant.model_id')).toBeNull()
  })

  it('keeps a user-edited default model, its provider, and the preference that selects it', async () => {
    await dbh.db.insert(userProviderTable).values(providerRow(CHERRYAI_PROVIDER))
    await dbh.db.insert(userModelTable).values(modelRow({ name: 'My Qwen' }))
    await seedDefaultPreferences(DEFAULT_MODEL_ID)

    new LegacyCherryCleanupSeeder().run(dbh.db)

    const [provider] = await dbh.db.select().from(userProviderTable)
    const [model] = await dbh.db.select().from(userModelTable)
    expect(provider?.providerId).toBe('cherryai')
    expect(model?.name).toBe('My Qwen')
    expect(await readPreference('chat.default_model_id')).toBe(DEFAULT_MODEL_ID)
  })

  it('keeps the provider while user-owned models depend on it', async () => {
    await dbh.db.insert(userProviderTable).values(providerRow(CHERRYAI_PROVIDER))
    await dbh.db
      .insert(userModelTable)
      .values([
        modelRow(),
        modelRow({ id: 'cherryai::custom', modelId: 'custom', name: 'Custom', presetModelId: null })
      ])

    new LegacyCherryCleanupSeeder().run(dbh.db)

    const models = await dbh.db.select().from(userModelTable).where(eq(userModelTable.providerId, 'cherryai'))
    expect(models.map((model) => model.id)).toEqual(['cherryai::custom'])
    expect(await dbh.db.select().from(userProviderTable)).toHaveLength(1)
  })

  async function readPreference(key: string) {
    const [row] = await dbh.db
      .select()
      .from(preferenceTable)
      .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, key)))
    return row?.value ?? null
  }
})
