import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { toast } from '@renderer/services/toast'
import type { CherryCloudStatus } from '@shared/ipc/schemas/cherryCloud'

import { useCherryAccountSession } from '../useCherryAccountSession'

const request = vi.mocked(window.api.ipcApi.request)
let current: CherryCloudStatus
const listeners = new Set<(status: CherryCloudStatus) => void>()

function statusOf(phase: CherryCloudStatus['phase'], revision = 1): CherryCloudStatus {
  return {
    phase,
    revision,
    accountId: phase === 'signed-in' ? 'account-1' : null,
    displayName: null
  }
}
function publish(next: CherryCloudStatus) {
  current = next
  listeners.forEach((listener) => listener(next))
}

beforeEach(() => {
  vi.clearAllMocks()
  listeners.clear()
  current = statusOf('signed-out')
  request.mockImplementation(async (route) =>
    route === 'cherry_cloud.status.get' ? { ok: true, data: current } : { ok: true, data: undefined }
  )
  vi.mocked(window.api.ipcApi.on).mockImplementation((event, listener) => {
    if (event === 'cherry_cloud.status_changed') listeners.add(listener as (status: CherryCloudStatus) => void)
    return () => {
      listeners.delete(listener as (status: CherryCloudStatus) => void)
    }
  })
})

describe('useCherryAccountSession', () => {
  it('loads the account status and exposes it as ready', async () => {
    current = statusOf('signed-in', 3)
    const { result } = renderHook(() => useCherryAccountSession())

    await waitFor(() => expect(result.current.loadState).toBe('ready'))
    expect(result.current.status).toEqual(current)
  })

  it('does not let an older status response replace a newer status event', async () => {
    const pending = Promise.withResolvers<{ ok: true; data: CherryCloudStatus }>()
    request.mockReturnValueOnce(pending.promise)
    const { result } = renderHook(() => useCherryAccountSession())

    act(() => publish(statusOf('signed-in', 2)))
    await act(async () => {
      pending.resolve({ ok: true, data: statusOf('signed-out', 1) })
    })

    expect(result.current.status?.phase).toBe('signed-in')
    expect(result.current.status?.revision).toBe(2)
  })

  it('reports a terminal login failure after normal authorizing and signed-out progress', async () => {
    const { result } = renderHook(() => useCherryAccountSession())
    await waitFor(() => expect(result.current.loadState).toBe('ready'))
    const pending = Promise.withResolvers<never>()
    request.mockImplementationOnce(() => pending.promise)
    let login!: Promise<void>
    act(() => {
      login = result.current.login()
    })
    act(() => publish(statusOf('authorizing', 2)))
    act(() => publish(statusOf('signed-out', 3)))
    await act(async () => {
      pending.reject(new Error('browser unavailable'))
      await login
    })
    expect(toast.error).toHaveBeenCalledOnce()
    expect(result.current.isAuthorizing).toBe(false)
    expect(result.current.status?.phase).toBe('signed-out')
  })

  it.each(['login', 'cancelLogin', 'revokeSession'] as const)(
    'settles %s from the owner and reloads its status',
    async (action) => {
      const { result } = renderHook(() => useCherryAccountSession())
      await waitFor(() => expect(result.current.loadState).toBe('ready'))
      request.mockImplementationOnce(async () => {
        current = statusOf(action === 'login' ? 'signed-in' : 'signed-out', 2)
        return {
          ok: true,
          data: action === 'login' ? { outcome: 'signed-in', status: current } : current
        }
      })
      await act(() => result.current[action]())
      expect(result.current.status?.phase).toBe(action === 'login' ? 'signed-in' : 'signed-out')
      expect(
        result.current.isStartingLogin || result.current.isCancellingLogin || result.current.isRevokingSession
      ).toBe(false)
      expect(request).toHaveBeenCalledWith(
        action === 'login'
          ? 'cherry_cloud.login.start'
          : action === 'cancelLogin'
            ? 'cherry_cloud.login.cancel'
            : 'cherry_cloud.session.revoke',
        undefined
      )
    }
  )

  it('does not report an abandoned component action failure', async () => {
    const pending = Promise.withResolvers<never>()
    const hook = renderHook(() => useCherryAccountSession())
    await waitFor(() => expect(hook.result.current.loadState).toBe('ready'))
    request.mockReturnValueOnce(pending.promise)
    const login = hook.result.current.login()
    hook.unmount()
    await act(async () => {
      pending.reject(new Error('late'))
      await login
    })
    expect(toast.error).not.toHaveBeenCalled()
  })
})
