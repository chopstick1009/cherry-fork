import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type PropsWithChildren, type ReactElement, useState } from 'react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import type { CherryCloudStatus } from '@shared/ipc/schemas/cherryCloud'

import { UserAccountPanel } from '../UserAccountPanel'

vi.unmock('@cherrystudio/ui')

const request = vi.mocked(window.api.ipcApi.request)
let status: CherryCloudStatus
let revision = 0

function nextStatus(patch: Partial<CherryCloudStatus>): CherryCloudStatus {
  revision += 1
  status = { ...status, ...patch, revision }
  return status
}

function publishStatus(next: CherryCloudStatus) {
  status = next
  vi.mocked(window.api.ipcApi.on)
    .mock.calls.filter(([event]) => event === 'cherry_cloud.status_changed')
    .forEach(([, listener]) => listener(next))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function renderAccount(ui: ReactElement) {
  return render(ui, {
    wrapper: ({ children }: PropsWithChildren) => (
      <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
    )
  })
}

beforeEach(async () => {
  vi.clearAllMocks()
  revision = 0
  MockUsePreferenceUtils.resetMocks()
  MockUsePreferenceUtils.setPreferenceValue('app.user.name', '')
  vi.stubGlobal('__APP_EDITION__', 'global')
  vi.stubEnv('DEV', true)
  await i18n.changeLanguage('zh-CN')

  status = { phase: 'signed-in', accountId: 'account-1', displayName: 'c***@cherry-ai.com', revision: 1 }
  request.mockImplementation(async (route) => {
    if (route === 'cherry_cloud.status.get') return { ok: true, data: status }
    if (route === 'cherry_cloud.login.start') {
      publishStatus(nextStatus({ phase: 'authorizing', accountId: null, displayName: null }))
      return new Promise(() => undefined)
    }
    if (route === 'cherry_cloud.login.cancel') {
      publishStatus(nextStatus({ phase: 'signed-out', accountId: null, displayName: null }))
      return { ok: true, data: status }
    }
    if (route === 'cherry_cloud.session.revoke') {
      publishStatus(nextStatus({ phase: 'signed-out', accountId: null, displayName: null }))
      return { ok: true, data: status }
    }
    return { ok: true, data: undefined }
  })
})

afterEach(() => vi.unstubAllEnvs())

describe('UserAccountPanel', () => {
  it('uses the sidebar avatar corner ratio in the account entry instead of a circle', async () => {
    renderAccount(<UserAccountPanel />)
    await screen.findByText('c***@cherry-ai.com')

    const header = screen.getByRole('button', { name: '用户名' })
    const avatar = header.querySelector('[data-slot="avatar"]')
    expect(avatar).toHaveClass('rounded-[33%]')
    expect(avatar).not.toHaveClass('rounded-full')
  })

  it('uses the same rounded-square shape for an emoji avatar in the account entry', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.user.avatar', '🙂')
    renderAccount(<UserAccountPanel />)
    await screen.findByText('c***@cherry-ai.com')

    expect(screen.getByText('🙂')).toHaveClass('rounded-[33%]')
  })

  it('keeps the account entry label while loading and after signing out', async () => {
    const pendingStatus = deferred<{ ok: true; data: CherryCloudStatus }>()
    request.mockImplementation(() => pendingStatus.promise)
    renderAccount(<UserAccountPanel />)

    const header = screen.getByRole('button', { name: '用户名' })
    expect(within(header).getByText('个人信息')).toBeVisible()
    await act(async () =>
      pendingStatus.resolve({
        ok: true,
        data: { phase: 'signed-out', accountId: null, displayName: null, revision: 1 }
      })
    )

    expect(within(header).getByText('个人信息')).toBeVisible()
    expect(screen.queryByRole('button', { name: '登录' })).not.toBeInTheDocument()
    expect(screen.queryByText('去订阅')).not.toBeInTheDocument()
  })

  it('keeps account status errors separate from the account entry label and lets the user retry', async () => {
    request.mockResolvedValue({ ok: false, error: { code: 'INTERNAL', message: 'failed' } })
    renderAccount(<UserAccountPanel />)

    await screen.findByRole('button', { name: '重试' })
    const header = screen.getByRole('button', { name: '用户名' })
    expect(within(header).getByText('个人信息')).toBeVisible()
    expect(within(header).getByRole('alert')).toBeVisible()

    request.mockImplementation(async (route) =>
      route === 'cherry_cloud.status.get' ? { ok: true, data: status } : { ok: true, data: undefined }
    )
    await userEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('c***@cherry-ai.com')).toBeVisible()
  })

  it('uses the account entry label when the signed-in account has no display name', async () => {
    status = { ...status, displayName: null }
    renderAccount(<UserAccountPanel />)

    expect(await screen.findByText('已登录')).toBeVisible()
    expect(within(screen.getByRole('button', { name: '用户名' })).getByText('个人信息')).toBeVisible()
  })

  it('prefers the local nickname and shows the cloud identity separately', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.user.name', 'Local nickname')
    renderAccount(<UserAccountPanel />)

    await screen.findByText(status.displayName!)
    const header = screen.getByRole('button', { name: '用户名' })
    expect(within(header).getByText('Local nickname')).toBeVisible()
    expect(within(header).getByText(status.displayName!)).toBeVisible()
  })

  it('opens the profile from the account entry and settings from the settings action', async () => {
    const user = userEvent.setup()
    renderAccount(<UserAccountPanel />)

    await user.click(screen.getByRole('button', { name: '用户名' }))
    expect(request).toHaveBeenCalledWith('navigation.open_route_in_main', { path: '/settings/profile' })

    request.mockClear()
    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(request).toHaveBeenCalledWith('navigation.open_route_in_main', {
      path: expect.stringContaining('/settings')
    })
  })

  it('closes the entire account menu after selecting an appearance mode', async () => {
    function AccountMenu() {
      const [open, setOpen] = useState(true)
      return open ? (
        <UserAccountPanel onRequestClose={() => setOpen(false)} />
      ) : (
        <button type="button">Open account menu</button>
      )
    }
    const user = userEvent.setup()
    renderAccount(<AccountMenu />)

    await user.hover(screen.getByRole('button', { name: '外观' }))
    await user.click(await screen.findByRole('button', { name: '浅色', pressed: false }))

    expect(screen.getByRole('button', { name: 'Open account menu' })).toBeVisible()
    expect(screen.queryByRole('button', { name: '用户名' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '外观' })).not.toBeInTheDocument()
  })

  it('shows the signed-in email without a name prompt in the global account menu', async () => {
    renderAccount(<UserAccountPanel />)

    expect(await screen.findByText('c***@cherry-ai.com')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '用户名' })).toHaveTextContent('c***@cherry-ai.com')
    expect(within(screen.getByRole('button', { name: '用户名' })).getByText('个人信息')).toBeVisible()
    expect(screen.queryByText('输入您的姓名')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '退出登录' })).not.toBeInTheDocument()
  })

  it('offers CN sign-in, cancel, and restores sign-in after the account signs out', async () => {
    vi.stubGlobal('__APP_EDITION__', 'cn')
    vi.stubEnv('DEV', false)
    status = { phase: 'signed-out', accountId: null, displayName: null, revision: 1 }
    const user = userEvent.setup()
    renderAccount(<UserAccountPanel />)

    const login = await screen.findByRole('button', { name: '登录' })
    await waitFor(() => expect(login).toBeEnabled())
    await user.click(login)

    expect(request).toHaveBeenCalledWith('cherry_cloud.login.start', undefined)
    expect(await screen.findByRole('button', { name: '取消' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(request).toHaveBeenCalledWith('cherry_cloud.login.cancel', undefined)
    expect(await screen.findByRole('button', { name: '登录' })).toBeEnabled()

    act(() =>
      publishStatus({ phase: 'signed-in', accountId: 'account-1', displayName: 'c***@cherry-ai.com', revision: 9 })
    )
    await screen.findByText('c***@cherry-ai.com')
    expect(screen.queryByRole('button', { name: '登录' })).not.toBeInTheDocument()

    act(() => publishStatus({ phase: 'signed-out', accountId: null, displayName: null, revision: 10 }))
    expect(await screen.findByRole('button', { name: '登录' })).toBeEnabled()
  })
})
