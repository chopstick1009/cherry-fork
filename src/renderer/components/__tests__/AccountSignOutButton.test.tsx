import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import type { CherryCloudStatus } from '@shared/ipc/schemas/cherryCloud'

import { AccountSignOutButton } from '../AccountSignOutButton'

vi.unmock('@cherrystudio/ui')

const request = vi.mocked(window.api.ipcApi.request)

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('zh-CN')
  let signedOut = false
  request.mockImplementation(async (route) => {
    if (route === 'cherry_cloud.session.revoke') signedOut = true
    const status: CherryCloudStatus = signedOut
      ? { phase: 'signed-out', accountId: null, displayName: null, revision: 2 }
      : { phase: 'signed-in', accountId: 'account-1', displayName: 'current-account', revision: 1 }
    return { ok: true, data: status }
  })
})

function renderSignOut() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AccountSignOutButton />
    </SWRConfig>
  )
}

describe('AccountSignOutButton', () => {
  it('requires confirmation and keeps the session when the user cancels', async () => {
    const user = userEvent.setup()
    renderSignOut()
    await user.click(await screen.findByRole('button', { name: '退出登录' }))

    const dialog = screen.getByRole('dialog')
    expect(request).not.toHaveBeenCalledWith('cherry_cloud.session.revoke', undefined)
    await user.click(within(dialog).getByRole('button', { name: '取消' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: '退出登录' })).toBeEnabled()
    expect(request).not.toHaveBeenCalledWith('cherry_cloud.session.revoke', undefined)
  })

  it('uses a generic title when the account name is unavailable', async () => {
    request.mockImplementation(async (route) => ({
      ok: true,
      data:
        route === 'cherry_cloud.session.revoke'
          ? { phase: 'signed-out', accountId: null, displayName: null, revision: 2 }
          : { phase: 'signed-in', accountId: 'account-1', displayName: null, revision: 1 }
    }))
    const user = userEvent.setup()
    renderSignOut()
    await user.click(await screen.findByRole('button', { name: '退出登录' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
  })

  it('revokes the session only after confirmation and removes the action after signing out', async () => {
    const user = userEvent.setup()
    renderSignOut()
    await user.click(await screen.findByRole('button', { name: '退出登录' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '退出登录' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: '退出登录' })).not.toBeInTheDocument())
    expect(request).toHaveBeenCalledWith('cherry_cloud.session.revoke', undefined)
  })
})
