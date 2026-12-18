import { MockApplicationUtils } from '@test-mocks/main/application'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({
  getStatus: vi.fn(),
  startLogin: vi.fn(),
  cancelLogin: vi.fn(),
  revokeCurrentSession: vi.fn()
}))
vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import {
  CherryCloudLoginUnavailableError,
  CherryCloudUpgradeRequiredError
} from '@main/services/cherryCloud/CherryCloudService'
import { cherryCloudErrorCodes } from '@shared/ipc/errors/cherryCloud'
import { IpcError } from '@shared/ipc/errors/IpcError'

import { cherryCloudHandlers } from '../cherryCloud'

describe('cherryCloudHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    MockApplicationUtils.setService('CherryCloudService', service)
  })

  it('routes the remaining account commands to the service', async () => {
    const status = { phase: 'signed-in', accountId: 'account-1', displayName: null, revision: 2 }
    service.getStatus.mockResolvedValueOnce(status)
    service.cancelLogin.mockResolvedValueOnce(status)
    service.revokeCurrentSession.mockResolvedValueOnce({ ...status, phase: 'signed-out' })
    service.startLogin.mockResolvedValueOnce({ outcome: 'signed-in', status })

    await expect(cherryCloudHandlers['cherry_cloud.status.get'](undefined, { senderId: 'w1' })).resolves.toBe(status)
    await expect(cherryCloudHandlers['cherry_cloud.login.start'](undefined, { senderId: 'w1' })).resolves.toEqual({
      outcome: 'signed-in',
      status
    })
    await expect(cherryCloudHandlers['cherry_cloud.login.cancel'](undefined, { senderId: 'w1' })).resolves.toBe(status)
    await expect(cherryCloudHandlers['cherry_cloud.session.revoke'](undefined, { senderId: 'w1' })).resolves.toEqual({
      ...status,
      phase: 'signed-out'
    })
  })

  it.each([
    [new CherryCloudLoginUnavailableError(), cherryCloudErrorCodes.LOGIN_SERVICE_UNAVAILABLE],
    [new CherryCloudUpgradeRequiredError(), cherryCloudErrorCodes.UPGRADE_REQUIRED]
  ])('preserves typed login failures across IPC: %s', async (failure, code) => {
    service.startLogin.mockRejectedValueOnce(failure)
    const error = await cherryCloudHandlers['cherry_cloud.login.start'](undefined, { senderId: 'w1' }).catch(
      (caught: unknown) => caught
    )
    expect(error).toBeInstanceOf(IpcError)
    expect(error).toHaveProperty('code', code)
  })
})
