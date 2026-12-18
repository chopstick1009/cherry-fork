import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ipcApi, useIpcOn } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { getCherryCloudSignInErrorMessage } from '@renderer/utils/cherryCloudSignIn'
import type { CherryCloudStatus } from '@shared/ipc/schemas/cherryCloud'

type CherryCloudStatusLoadState = 'error' | 'loading' | 'ready'

type CherryCloudSessionAction = 'cancel' | 'login' | 'revoke'

export function useCherryAccountSession(enabled = true) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<CherryCloudStatus | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [pendingAction, setPendingAction] = useState<CherryCloudSessionAction | null>(null)
  const readRef = useRef(0)
  const actionRef = useRef(0)
  const revisionRef = useRef(-1)

  // A status event is newer than any read that started before it, regardless of response order.
  const applyStatus = useCallback((next: CherryCloudStatus) => {
    if (next.revision < revisionRef.current) return
    revisionRef.current = next.revision
    setStatus(next)
    setError(null)
  }, [])

  const reload = useCallback(async () => {
    if (!enabled) return
    const requestId = ++readRef.current
    try {
      const next = await ipcApi.request('cherry_cloud.status.get')
      if (requestId === readRef.current) applyStatus(next)
    } catch (reason) {
      if (requestId === readRef.current) setError(reason)
    }
  }, [applyStatus, enabled])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    return () => {
      readRef.current += 1
      actionRef.current += 1
    }
  }, [enabled])

  useIpcOn('cherry_cloud.status_changed', (next) => {
    if (enabled) applyStatus(next)
  })

  const runAction = useCallback(
    async (action: CherryCloudSessionAction) => {
      const actionId = ++actionRef.current
      setPendingAction(action)
      try {
        if (action === 'login') await ipcApi.request('cherry_cloud.login.start')
        else await ipcApi.request(action === 'cancel' ? 'cherry_cloud.login.cancel' : 'cherry_cloud.session.revoke')
        if (actionId === actionRef.current) await reload()
      } catch (reason) {
        if (actionId !== actionRef.current) return
        toast.error(
          action === 'login'
            ? getCherryCloudSignInErrorMessage(reason, t)
            : t(
                action === 'revoke'
                  ? 'settings.provider.cherry_cloud.logout_failed'
                  : 'settings.provider.cherry_cloud.sign_in_failed'
              )
        )
      } finally {
        if (actionId === actionRef.current) setPendingAction(null)
      }
    },
    [reload, t]
  )

  const login = useCallback(() => runAction('login'), [runAction])
  const cancelLogin = useCallback(() => runAction('cancel'), [runAction])
  const revokeSession = useCallback(() => runAction('revoke'), [runAction])

  return {
    status,
    loadState: (status ? 'ready' : error ? 'error' : 'loading') as CherryCloudStatusLoadState,
    reload,
    login,
    cancelLogin,
    revokeSession,
    isStartingLogin: pendingAction === 'login',
    isCancellingLogin: pendingAction === 'cancel',
    isRevokingSession: pendingAction === 'revoke',
    isAuthorizing: status?.phase === 'authorizing' || pendingAction === 'login'
  }
}
