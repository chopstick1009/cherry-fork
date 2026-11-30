import { renderAssistantEntityIcon } from '@renderer/components/chat/resourceList/base'
import { dataApiService } from '@renderer/data/DataApiService'
import { preferenceService } from '@renderer/data/PreferenceService'
import { getSidebarIconLabelKey } from '@renderer/i18n/label'
import i18n from '@renderer/i18n/resolver'
import { resolveChatEntryTopicIdForAssistant } from '@renderer/utils/conversationEntry'
import {
  getSidebarApp,
  getSidebarMenuPath,
  isSidebarAppId,
  SIDEBAR_SHORTCUT_PROVIDER_IDS,
  tabBelongsToApp
} from '@renderer/utils/sidebar'
import { createSidebarShortcutId, type SidebarShortcutTarget } from '@shared/data/preference/preferenceTypes'

import { SidebarIcon } from '../sidebarIcons'
import type { ResolvedShortcut, SidebarShortcutProvider } from './types'

const REVEAL_ACTIVATIONS = new Set<string | undefined>([undefined, 'reveal'])

function validates(providerId: string, target: SidebarShortcutTarget): boolean {
  return (
    target.kind === 'resource' &&
    target.locator.providerId === providerId &&
    target.locator.resourceId.length > 0 &&
    REVEAL_ACTIVATIONS.has(target.activationId)
  )
}

function mapRequested<T>(
  targets: readonly SidebarShortcutTarget[],
  entities: readonly T[],
  idOf: (entity: T) => string,
  resolve: (entity: T) => ResolvedShortcut
): Map<string, ResolvedShortcut> {
  const targetsByResourceId = new Map<string, SidebarShortcutTarget[]>()
  for (const target of targets) {
    const matches = targetsByResourceId.get(target.locator.resourceId) ?? []
    matches.push(target)
    targetsByResourceId.set(target.locator.resourceId, matches)
  }
  const result = new Map<string, ResolvedShortcut>()
  for (const entity of entities) {
    const matches = targetsByResourceId.get(idOf(entity))
    if (!matches) continue
    const resource = resolve(entity)
    for (const target of matches) result.set(createSidebarShortcutId(target), resource)
  }
  return result
}

function resolvePaginatedTargets<T>(
  targets: readonly SidebarShortcutTarget[],
  fetchBatch: (ids: string[]) => Promise<{ items: T[] }>,
  idOf: (entity: T) => string,
  resolve: (entity: T) => ResolvedShortcut
): Promise<Map<string, ResolvedShortcut>> {
  const ids = [...new Set(targets.map((target) => target.locator.resourceId))]
  const pages = Array.from({ length: Math.ceil(ids.length / 200) }, (_, index) =>
    fetchBatch(ids.slice(index * 200, (index + 1) * 200))
  )
  return Promise.all(pages).then((result) =>
    mapRequested(
      targets,
      result.flatMap((page) => page.items),
      idOf,
      resolve
    )
  )
}

function languageSubscription(invalidate: () => void): () => void {
  i18n.on('languageChanged', invalidate)
  return () => i18n.off('languageChanged', invalidate)
}

function localizedCollectionSubscription(
  endpoint: Parameters<typeof dataApiService.onDataChanged>[0]
): NonNullable<SidebarShortcutProvider['subscribe']> {
  return (_targets, invalidate) => {
    const unsubscribeData = dataApiService.onDataChanged(endpoint, invalidate)
    const unsubscribeLanguage = languageSubscription(invalidate)
    return () => {
      unsubscribeData()
      unsubscribeLanguage()
    }
  }
}

const appProvider: SidebarShortcutProvider = {
  id: SIDEBAR_SHORTCUT_PROVIDER_IDS.APP,
  validate: (target) =>
    validates(SIDEBAR_SHORTCUT_PROVIDER_IDS.APP, target) && isSidebarAppId(target.locator.resourceId),
  async resolveMany(targets) {
    const result = new Map<string, ResolvedShortcut>()
    for (const target of targets) {
      const id = target.locator.resourceId
      if (id !== 'assistants' || !getSidebarApp(id)) continue
      result.set(createSidebarShortcutId(target), {
        label: i18n.t(getSidebarIconLabelKey(id)),
        renderIcon: ({ glyphSize, active }) => (
          <SidebarIcon icon={id} active={active} size={glyphSize} strokeWidth={1.6} />
        ),
        supportsNewTab: true
      })
    }
    return result
  },
  activate(target, gateway) {
    if (!this.validate(target)) return
    const id = target.locator.resourceId
    if (!isSidebarAppId(id)) return
    const app = getSidebarApp(id)
    const url = getSidebarMenuPath(id, '')
    if (!url || !app) return
    gateway.openWorkspace({
      url,
      title: i18n.t(getSidebarIconLabelKey(id)),
      matchesCurrent: (currentUrl) => this.isActive!(target, { url: currentUrl }),
      matchesTab: () => false
    })
  },
  subscribe: (_targets, invalidate) => languageSubscription(invalidate),
  isActive(target, navigation) {
    const app = isSidebarAppId(target.locator.resourceId) ? getSidebarApp(target.locator.resourceId) : undefined
    return !!app && tabBelongsToApp(app, navigation.url)
  }
}

const assistantProvider: SidebarShortcutProvider = {
  id: SIDEBAR_SHORTCUT_PROVIDER_IDS.ASSISTANT,
  validate: (target) => validates(SIDEBAR_SHORTCUT_PROVIDER_IDS.ASSISTANT, target),
  resolveMany(targets) {
    return Promise.all([
      preferenceService.get('assistant.icon_type'),
      preferenceService.get('chat.default_model_id')
    ]).then(([iconType, defaultModelId]) =>
      resolvePaginatedTargets(
        targets,
        (ids) => dataApiService.get('/assistants', { query: { ids, limit: ids.length } }),
        (assistant) => assistant.id,
        (assistant) => ({
          label: assistant.name,
          renderIcon: ({ slotSize, glyphSize }) =>
            renderAssistantEntityIcon(
              iconType === 'none' ? 'emoji' : iconType,
              assistant,
              defaultModelId,
              slotSize,
              glyphSize
            ),
          supportsNewTab: true
        })
      )
    )
  },
  subscribe: (_targets, invalidate) => {
    const cleanups = [
      dataApiService.onDataChanged('/assistants', invalidate),
      preferenceService.subscribeChange('assistant.icon_type')(invalidate),
      preferenceService.subscribeChange('chat.default_model_id')(invalidate)
    ]
    return () => cleanups.forEach((cleanup) => cleanup())
  },
  async activate(target, gateway) {
    if (!this.validate(target)) return
    const topicId = await resolveChatEntryTopicIdForAssistant(target.locator.resourceId)
    gateway.openWorkspace({
      url: topicId
        ? getSidebarApp('assistants')!.conversationRoute!.urlForKey(topicId)
        : '/app/chat?assistantId=' + encodeURIComponent(target.locator.resourceId),
      conversation: topicId ? { conversationType: 'assistant', conversationId: topicId } : undefined,
      title: target.locator.resourceId
    })
  },
  isActive: (target, navigation) =>
    navigation.assistantId === target.locator.resourceId ||
    new URL(navigation.url, 'app://cherry').searchParams.get('assistantId') === target.locator.resourceId
}

const topicProvider: SidebarShortcutProvider = {
  id: SIDEBAR_SHORTCUT_PROVIDER_IDS.TOPIC,
  validate: (target) => validates(SIDEBAR_SHORTCUT_PROVIDER_IDS.TOPIC, target),
  resolveMany: (targets) =>
    resolvePaginatedTargets(
      targets,
      (ids) => dataApiService.get('/topics', { query: { ids, limit: ids.length } }),
      (topic) => topic.id,
      (topic) => ({
        label: topic.name.trim() || i18n.t('chat.conversation.new'),
        renderIcon: ({ glyphSize, active }) => (
          <SidebarIcon icon="topic" active={active} size={glyphSize} strokeWidth={1.6} />
        ),
        supportsNewTab: true
      })
    ),
  subscribe: localizedCollectionSubscription('/topics'),
  activate(target, gateway) {
    if (!this.validate(target)) return
    gateway.openWorkspace({
      url: '/app/chat?topicId=' + encodeURIComponent(target.locator.resourceId),
      conversation: { conversationType: 'assistant', conversationId: target.locator.resourceId },
      title: target.locator.resourceId
    })
  },
  isActive: (target, navigation) =>
    new URL(navigation.url, 'app://cherry').searchParams.get('topicId') === target.locator.resourceId
}

export const CORE_SIDEBAR_SHORTCUT_PROVIDERS: readonly SidebarShortcutProvider[] = [
  appProvider,
  assistantProvider,
  topicProvider
]
