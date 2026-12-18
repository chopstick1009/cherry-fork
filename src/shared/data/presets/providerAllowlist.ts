/**
 * Providers this fork keeps in Settings → Model Services.
 * The rest of the upstream registry stays hidden and is no longer seeded.
 */
export const VISIBLE_PROVIDER_PRESET_IDS = ['anthropic', 'gemini', 'deepseek', 'openai', 'new-api'] as const

export type VisibleProviderPresetId = (typeof VISIBLE_PROVIDER_PRESET_IDS)[number]

const VISIBLE_PROVIDER_PRESET_ID_SET: ReadonlySet<string> = new Set(VISIBLE_PROVIDER_PRESET_IDS)

export function isVisibleProviderPresetId(id: string): boolean {
  return VISIBLE_PROVIDER_PRESET_ID_SET.has(id)
}
