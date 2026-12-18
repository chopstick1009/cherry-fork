import { LOCAL_EMBEDDING_PROVIDER_ID } from '@shared/data/presets/localEmbedding'
import { isVisibleProviderPresetId } from '@shared/data/presets/providerAllowlist'
import type { Provider } from '@shared/data/types/provider'

export function isProviderSettingsListVisibleProvider(provider: Provider): boolean {
  // The local embedding provider is download-managed, so exposing generic
  // edit/disable/delete controls would bypass its weight lifecycle checks.
  if (provider.id === LOCAL_EMBEDDING_PROVIDER_ID) return false
  // Preset providers are limited to the kept platform list; user-created custom
  // providers (no preset) always stay visible.
  return !provider.presetProviderId || isVisibleProviderPresetId(provider.presetProviderId)
}
