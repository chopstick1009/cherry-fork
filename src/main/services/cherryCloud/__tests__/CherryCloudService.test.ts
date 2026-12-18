import { createHmac } from 'node:crypto'

import { MockApplicationUtils } from '@test-mocks/main/application'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  appEdition: 'global' as 'cn' | 'global',
  appIsPackaged: false,
  broadcast: vi.fn(),
  gatewayStart: vi.fn(),
  loopbackOpen: vi.fn(),
  loopbackReceiver: {
    dispose: vi.fn(),
    port: 49152,
    setExpiresAt: vi.fn()
  },
  netFetch: vi.fn(),
  openExternal: vi.fn(),
  savedDevice: null as { publicKey: string; privateKey: string } | null,
  savedSession: null as Record<string, unknown> | null,
  sessionClear: vi.fn(),
  sessionReplace: vi.fn(),
  showMainWindow: vi.fn()
}))

vi.mock('systeminformation', () => ({
  uuid: vi.fn(async () => ({ os: 'abcdef12123456789abc1234567890ab', hardware: '', macs: [] }))
}))

vi.mock('../CherryAccountCredentialStore', () => ({
  cherryAccountCredentialStore: {
    get: () =>
      mocks.savedDevice
        ? {
            version: 1,
            devicePublicKey: mocks.savedDevice.publicKey,
            devicePrivateKey: mocks.savedDevice.privateKey,
            // oxlint-disable-next-line no-restricted-globals -- Isolate synthetic fixture data from later test mutations.
            session: mocks.savedSession ? structuredClone(mocks.savedSession) : null
          }
        : null,
    replace: (credentials: {
      devicePublicKey: string
      devicePrivateKey: string
      session: Record<string, unknown> | null
    }) => {
      mocks.sessionReplace(credentials)
      mocks.savedDevice = {
        publicKey: credentials.devicePublicKey,
        privateKey: credentials.devicePrivateKey
      }
      // oxlint-disable-next-line no-restricted-globals -- Isolate synthetic fixture data from later test mutations.
      mocks.savedSession = credentials.session ? structuredClone(credentials.session) : null
    },
    clearSession: () => {
      mocks.sessionClear()
      mocks.savedSession = null
    }
  }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  const overrides = {
    ApiGatewayService: { start: mocks.gatewayStart },
    IpcApiService: { broadcast: mocks.broadcast },
    MainWindowService: { showMainWindow: mocks.showMainWindow }
  }
  return mockApplicationFactory(overrides)
})

vi.mock('@main/utils/appEdition', () => ({
  getAppEdition: () => mocks.appEdition
}))

vi.mock('electron', () => ({
  app: {
    getVersion: () => '2.1.0',
    get isPackaged() {
      return mocks.appIsPackaged
    }
  },
  net: { fetch: mocks.netFetch },
  shell: { openExternal: mocks.openExternal }
}))

vi.mock('../CherryCloudLoopbackCallback', () => ({
  CherryCloudLoopbackCallback: { open: mocks.loopbackOpen }
}))

import { uuid } from 'systeminformation'

import { CherryCloudLoginUnavailableError, CherryCloudService } from '../CherryCloudService'

const authorizationId = '00000000-0000-4000-8000-000000000001'
const sessionId = '00000000-0000-4000-8000-000000000010'
const accountId = '00000000-0000-4000-8000-000000000020'
const deviceId = '00000000-0000-4000-8000-000000000030'
const token = (character: string) => character.repeat(42) + 'A'
function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

type RouteReply = Response | Promise<Response> | ((init: RequestInit) => Response | Promise<Response>)
const routeReplies = new Map<string, RouteReply[]>()

function requestPath(input: unknown): string {
  const url = new URL(String(input))
  return `${url.pathname}${url.search}`
}

function mockCloudRoute(path: string, ...replies: RouteReply[]): void {
  const queued = routeReplies.get(path) ?? []
  queued.push(...replies)
  routeReplies.set(path, queued)
}

function installCloudRouteFixture(): void {
  routeReplies.clear()
  mocks.netFetch.mockReset()
  mocks.netFetch.mockImplementation((input: unknown, init: RequestInit = {}) => {
    const path = requestPath(input)
    const reply = routeReplies.get(path)?.shift()
    if (!reply) throw new Error(`Unexpected Cloud request: ${path}`)
    return typeof reply === 'function' ? reply(init) : reply
  })
}

function requestCalls(path: string) {
  return mocks.netFetch.mock.calls.filter(([input]) => requestPath(input) === path)
}

function authorizationRequestBody(): Record<string, unknown> {
  const request = requestCalls('/api/v1/desktop/authorizations').at(-1)
  if (!request) throw new Error('Expected a desktop authorization request')
  return JSON.parse(request[1].body as string)
}

function loopbackCallback(): (url: URL) => Promise<void> {
  const callback = mocks.loopbackOpen.mock.calls.at(-1)?.[0]
  if (!callback) throw new Error('Expected an active loopback callback')
  return callback
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => {
    resolve = accept
  })
  return { promise, resolve }
}

function exchangeResponse() {
  return {
    token_set: {
      token_type: 'Bearer',
      access_token: token('F'),
      expires_in: 600,
      refresh_token: token('G'),
      session_id: sessionId,
      session_expires_at: '2030-02-01T03:04:05Z'
    },
    account: {
      account: { id: accountId, display_name: 'Sora' },
      session: { id: sessionId, expires_at: '2030-02-01T03:04:05Z' },
      device: { id: deviceId }
    }
  }
}

function authorizationResponse(expiresAt = '2030-01-02T03:14:05Z') {
  return {
    authorization_id: authorizationId,
    authorization_url: `http://localhost:8084/desktop/authorize?authorization_id=${authorizationId}`,
    expires_at: expiresAt
  }
}

function mockAuthorizationFlow(authorization = authorizationResponse(), exchange = exchangeResponse()): void {
  mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorization, 201))
  mockCloudRoute(`/api/v1/desktop/authorizations/${authorizationId}/exchange`, jsonResponse(exchange))
}

async function createService(): Promise<CherryCloudService> {
  const service = new CherryCloudService()
  MockApplicationUtils.setService('CherryCloudService', service)
  await service._doInit()
  return service
}

async function startAuthorization(service: CherryCloudService) {
  void service.startLogin().catch(() => undefined)
  await vi.waitFor(async () => expect((await service.getStatus()).phase).toBe('authorizing'))
  return service.getStatus()
}

async function createSignedInServiceOn(service: CherryCloudService): Promise<CherryCloudService> {
  mockAuthorizationFlow()
  await startAuthorization(service)
  const createBody = authorizationRequestBody()
  await loopbackCallback()(
    new URL(
      `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
    )
  )
  mocks.netFetch.mockClear()
  mocks.broadcast.mockClear()
  return service
}

async function createSignedInService(): Promise<CherryCloudService> {
  return createSignedInServiceOn(await createService())
}

describe('CherryCloudService', () => {
  beforeEach(() => {
    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_CLIENT_SECRET', 'cloud-login-test-secret')
    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', '')
    CherryCloudService.resetInstances()
    vi.clearAllMocks()
    installCloudRouteFixture()
    mocks.appEdition = 'global'
    mocks.appIsPackaged = false
    mocks.savedDevice = null
    mocks.savedSession = null
    mocks.gatewayStart.mockResolvedValue(undefined)
    mocks.openExternal.mockResolvedValue(undefined)
    mocks.loopbackOpen.mockResolvedValue(mocks.loopbackReceiver)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('authenticates both login requests with the cloud secret and their transmitted bodies', async () => {
    vi.stubEnv('MAIN_VITE_CHERRYAI_CLIENT_SECRET', 'different-qwen-secret')
    const createPath = '/api/v1/desktop/authorizations'
    const exchangePath = `${createPath}/${authorizationId}/exchange`
    const verifyRequest = (path: string, response: Response) => (init: RequestInit) => {
      const headers = new Headers(init.headers)
      const timestamp = headers.get('X-Timestamp')
      expect(init.method).toBe('POST')
      expect(headers.get('X-Client-ID')).toBe('cherry-studio')
      expect(timestamp).toMatch(/^\d+$/)
      expect(Math.abs(Date.now() / 1000 - Number(timestamp))).toBeLessThan(5)
      const expected = createHmac('sha256', 'cloud-login-test-secret')
        .update(`POST\n${path}\n\ncherry-studio\n${timestamp}\n${init.body}`)
        .digest('hex')
      expect(headers.get('X-Signature')).toBe(expected)
      return response
    }
    mockCloudRoute(createPath, verifyRequest(createPath, jsonResponse(authorizationResponse(), 201)))
    mockCloudRoute(exchangePath, verifyRequest(exchangePath, jsonResponse(exchangeResponse())))
    const service = await createService()

    await startAuthorization(service)
    await loopbackCallback()(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${authorizationRequestBody().state}`
      )
    )

    expect(await service.getStatus()).toMatchObject({ phase: 'signed-in', accountId, displayName: 'Sora' })
    await service._doStop()
  })

  it.each(['', undefined])('does not send an unsigned login request when the cloud secret is %s', async (secret) => {
    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_CLIENT_SECRET', secret)
    vi.stubEnv('MAIN_VITE_CHERRYAI_CLIENT_SECRET', 'available-qwen-secret')
    const service = await createService()

    await expect(service.startLogin()).rejects.toBeInstanceOf(CherryCloudLoginUnavailableError)

    expect(mocks.netFetch).not.toHaveBeenCalled()
    expect(mocks.openExternal).not.toHaveBeenCalled()
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.savedSession).toBeNull()
    await service._doStop()
  })

  it.each(['create', 'exchange'])('stays signed out when the server rejects the %s signature', async (step) => {
    const createPath = '/api/v1/desktop/authorizations'
    const exchangePath = `${createPath}/${authorizationId}/exchange`
    mockCloudRoute(
      createPath,
      step === 'create' ? new Response(null, { status: 401 }) : jsonResponse(authorizationResponse(), 201)
    )
    mockCloudRoute(exchangePath, new Response(null, { status: 401 }))
    const service = await createService()

    if (step === 'create') {
      await expect(service.startLogin()).rejects.toThrow('Cherry Cloud login request failed (401)')
    } else {
      await startAuthorization(service)
      await expect(
        loopbackCallback()(
          new URL(
            `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${authorizationRequestBody().state}`
          )
        )
      ).rejects.toThrow('Cherry Cloud login request failed (401)')
    }

    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.savedSession).toBeNull()
    expect(requestCalls(createPath)).toHaveLength(1)
    expect(requestCalls(exchangePath)).toHaveLength(step === 'exchange' ? 1 : 0)
    await service._doStop()
  })

  it('persists the signed-in account across service restarts', async () => {
    const service = await createService()
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    await createSignedInServiceOn(service)

    CherryCloudService.resetInstances()
    const restarted = await createService()
    expect(await restarted.getStatus()).toMatchObject({ phase: 'signed-in', accountId, displayName: 'Sora' })
    expect(mocks.netFetch).not.toHaveBeenCalled()
  })

  it.each([
    ['another production region', 'https://cloud.cherryai.com.cn'],
    ['a development server', 'http://localhost:9084'],
    ['credentials without a recorded origin', undefined]
  ] as const)('requires login without sending saved credentials when using %s', async (_label, nextOrigin) => {
    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', 'https://cloud.cherryai.com')
    const service = await createSignedInService()
    await service._doStop()
    if (nextOrigin) {
      vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', nextOrigin)
    } else {
      delete mocks.savedSession!.apiOrigin
    }
    CherryCloudService.resetInstances()

    const restarted = await createService()

    expect(await restarted.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.netFetch).not.toHaveBeenCalled()
  })

  it('reuses the device key after logout and a service restart', async () => {
    const service = await createSignedInService()
    const firstDevicePublicKey = mocks.savedDevice?.publicKey
    expect(firstDevicePublicKey).toMatch(/^[A-Za-z0-9_-]{43}$/)

    mockCloudRoute('/api/v1/product-sessions/current', new Response(null, { status: 204 }))
    await service.revokeCurrentSession()
    await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledOnce())
    expect(mocks.savedSession).toBeNull()

    await service._doStop()
    CherryCloudService.resetInstances()
    const restarted = await createService()
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    await startAuthorization(restarted)

    const createBody = authorizationRequestBody()
    expect(createBody.device_public_key).toBe(firstDevicePublicKey)
  })

  it('sends the same machine code after local credentials are deleted and a new device key is generated', async () => {
    const service = await createService()
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    await startAuthorization(service)
    const first = authorizationRequestBody()
    await service._doStop()
    CherryCloudService.resetInstances()
    mocks.savedDevice = null
    mocks.savedSession = null
    mocks.netFetch.mockClear()
    const restarted = await createService()
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    await startAuthorization(restarted)
    const second = authorizationRequestBody()
    expect(second.device_public_key).not.toBe(first.device_public_key)
    expect(second.machine_code).toBe(first.machine_code)
    expect(second.machine_code).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('does not start cloud authorization when the system machine ID is missing', async () => {
    vi.mocked(uuid).mockResolvedValueOnce({ os: '', hardware: '', macs: [] })
    const service = await createService()
    await expect(service.startLogin()).rejects.toThrow('valid system machine ID is required')
    expect(mocks.netFetch).not.toHaveBeenCalled()
    expect(mocks.savedDevice).toBeNull()
  })

  it('keeps the Session when automatic Gateway startup fails', async () => {
    mocks.gatewayStart.mockRejectedValueOnce(new Error('port is already in use'))

    const service = await createSignedInService()

    expect(mocks.gatewayStart).toHaveBeenCalledOnce()
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-in', accountId, displayName: 'Sora' })
  })

  it('does not install a Session when login persistence fails', async () => {
    mockAuthorizationFlow()
    mocks.sessionReplace
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new Error('database is read-only')
      })
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    await expect(
      loopbackCallback()(
        new URL(
          `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
        )
      )
    ).rejects.toThrow('database is read-only')

    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.savedSession).toBeNull()
    expect(mocks.showMainWindow).not.toHaveBeenCalled()
  })

  it.each([
    ['global packaged', 'global', true, '', 'https://cloud.cherryai.com'],
    ['global development', 'global', false, '', 'https://cloud.cherryai.com'],
    ['CN packaged', 'cn', true, '', 'https://cloud.cherryai.com.cn'],
    ['CN development', 'cn', false, '   ', 'https://cloud.cherryai.com.cn'],
    ['configured packaged', 'global', true, 'http://127.0.0.1:8084/', 'http://127.0.0.1:8084'],
    ['configured development', 'cn', false, 'http://127.0.0.1:8084/', 'http://127.0.0.1:8084']
  ] as const)(
    'uses the %s origin for login requests',
    async (_label, edition, isPackaged, configuredOrigin, expectedOrigin) => {
      mocks.appEdition = edition
      mocks.appIsPackaged = isPackaged
      vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', configuredOrigin)
      mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
      const service = await createService()

      await startAuthorization(service)

      const request = mocks.netFetch.mock.calls.find(
        ([input]) => requestPath(input) === '/api/v1/desktop/authorizations'
      )
      expect(request?.[0]).toBe(`${expectedOrigin}/api/v1/desktop/authorizations`)
      expect(authorizationRequestBody().callback_port).toBe(49152)
      expect(mocks.loopbackOpen).toHaveBeenCalledWith(expect.any(Function), expectedOrigin)
    }
  )

  it('returns to signed out when browser authorization expires without a callback', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2030-01-02T03:00:00Z'))
      mocks.appIsPackaged = true
      mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse('2030-01-02T03:00:05Z'), 201))
      const service = await createService()
      await startAuthorization(service)

      await vi.advanceTimersByTimeAsync(5_000)

      expect(mocks.broadcast).toHaveBeenCalledWith(
        'cherry_cloud.status_changed',
        expect.objectContaining({
          phase: 'signed-out',
          accountId: null,
          displayName: null
        })
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not install a Session when authorization expires during exchange', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2030-01-02T03:00:00Z'))
      mocks.appIsPackaged = true
      const pendingExchange = deferred<Response>()
      mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse('2030-01-02T03:00:05Z'), 201))
      mockCloudRoute(`/api/v1/desktop/authorizations/${authorizationId}/exchange`, pendingExchange.promise)
      const service = await createService()
      await startAuthorization(service)
      const createBody = authorizationRequestBody()

      const callback = loopbackCallback()(
        new URL(
          `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
        )
      )
      await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledTimes(2))
      vi.setSystemTime(new Date('2030-01-02T03:00:06Z'))
      pendingExchange.resolve(jsonResponse(exchangeResponse()))

      await expect(callback).rejects.toThrow('no longer active')
      expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
      expect(mocks.savedSession).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops a pending authorization when the service restarts', async () => {
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    const service = await createService()
    await startAuthorization(service)

    await service._doStop()
    await service._doInit()

    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.loopbackReceiver.dispose).toHaveBeenCalledOnce()
  })

  it('does not finish a login request after the service stops', async () => {
    mocks.appIsPackaged = true
    const pendingAuthorization = deferred<Response>()
    mockCloudRoute('/api/v1/desktop/authorizations', pendingAuthorization.promise)
    const service = await createService()

    const login = service.startLogin()
    await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledOnce())
    await service._doStop()
    pendingAuthorization.resolve(jsonResponse(authorizationResponse(), 201))

    await expect(login).resolves.toMatchObject({ outcome: 'stopped' })
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.openExternal).not.toHaveBeenCalled()
  })

  it('does not let an older loopback open replace the restarted login receiver', async () => {
    const oldOpen = deferred<typeof mocks.loopbackReceiver>()
    const newOpen = deferred<typeof mocks.loopbackReceiver>()
    const oldReceiver = { dispose: vi.fn(), port: 49152, setExpiresAt: vi.fn() }
    const newReceiver = { dispose: vi.fn(), port: 49153, setExpiresAt: vi.fn() }
    mocks.loopbackOpen.mockReset()
    mocks.loopbackOpen.mockReturnValueOnce(oldOpen.promise).mockReturnValueOnce(newOpen.promise)
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    const service = await createService()

    const oldLogin = service.startLogin()
    await vi.waitFor(() => expect(mocks.loopbackOpen).toHaveBeenCalledOnce())
    await service._doStop()
    await service._doInit()
    const newLogin = service.startLogin()
    await vi.waitFor(() => expect(mocks.loopbackOpen).toHaveBeenCalledTimes(2))
    newOpen.resolve(newReceiver)
    await vi.waitFor(async () => expect((await service.getStatus()).phase).toBe('authorizing'))
    await service.cancelLogin()
    await expect(newLogin).resolves.toMatchObject({ outcome: 'cancelled' })
    oldOpen.resolve(oldReceiver)

    await expect(oldLogin).resolves.toMatchObject({ outcome: 'stopped' })
    await service._doStop()
    expect(oldReceiver.dispose).toHaveBeenCalledOnce()
    expect(newReceiver.dispose).toHaveBeenCalledOnce()
  })

  it('reports an upgrade requirement without opening a browser or leaving login pending', async () => {
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse({ error: { code: 'CLIENT_UPGRADE_REQUIRED' } }, 426))
    const service = await createService()

    await expect(service.startLogin()).rejects.toHaveProperty('name', 'CherryCloudUpgradeRequiredError')
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.openExternal).not.toHaveBeenCalled()
    expect(mocks.loopbackReceiver.dispose).toHaveBeenCalled()

    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    await expect(startAuthorization(service)).resolves.toMatchObject({
      phase: 'authorizing',
      accountId: null,
      displayName: null
    })
  })

  it('reports an unavailable login service when the backend cannot be reached', async () => {
    mockCloudRoute('/api/v1/desktop/authorizations', () => Promise.reject(new TypeError('fetch failed')))
    const service = await createService()

    await expect(service.startLogin()).rejects.toBeInstanceOf(CherryCloudLoginUnavailableError)
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
  })

  it('clears a matching pending authorization when the user denies access', async () => {
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    await loopbackCallback()(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&state=${createBody.state}&error=access_denied`
      )
    )

    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.netFetch).toHaveBeenCalledTimes(1)
    expect(mocks.savedSession).toBeNull()
    expect(mocks.broadcast).toHaveBeenCalledWith(
      'cherry_cloud.status_changed',
      expect.objectContaining({
        phase: 'signed-out',
        accountId: null,
        displayName: null
      })
    )
  })

  it('settles login successfully when exchange completes before browser opening', async () => {
    mockAuthorizationFlow()
    const opened = deferred<void>()
    mocks.openExternal.mockReturnValueOnce(opened.promise)
    const service = await createService()
    const login = service.startLogin()
    await vi.waitFor(() => expect(mocks.openExternal).toHaveBeenCalledOnce())
    await loopbackCallback()(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${authorizationRequestBody().state}`
      )
    )
    await expect(login).resolves.toMatchObject({ outcome: 'signed-in', status: { phase: 'signed-in' } })
    opened.resolve()
    expect((await service.getStatus()).phase).toBe('signed-in')
  })

  it('coalesces concurrent login starts into one authorization and browser launch', async () => {
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    const service = await createService()

    const first = service.startLogin()
    const second = service.startLogin()
    await vi.waitFor(async () => expect((await service.getStatus()).phase).toBe('authorizing'))
    await service.cancelLogin()
    await expect(Promise.all([first, second])).resolves.toMatchObject([
      { outcome: 'cancelled' },
      { outcome: 'cancelled' }
    ])

    expect(mocks.netFetch).toHaveBeenCalledTimes(1)
    expect(mocks.openExternal).toHaveBeenCalledTimes(1)
  })

  it('cancels an in-flight authorization request and allows a fresh login', async () => {
    mockCloudRoute(
      '/api/v1/desktop/authorizations',
      (init) => {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
      },
      jsonResponse(authorizationResponse(), 201)
    )
    const service = await createService()

    const login = service.startLogin()
    await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledOnce())
    const requestSignal = requestCalls('/api/v1/desktop/authorizations')[0][1].signal
    expect(requestSignal).toBeInstanceOf(AbortSignal)
    const cancellation = service.cancelLogin()

    expect(requestSignal?.aborted).toBe(true)
    await expect(login).resolves.toMatchObject({ outcome: 'cancelled', status: { phase: 'signed-out' } })
    await expect(cancellation).resolves.toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.loopbackReceiver.dispose).toHaveBeenCalled()

    await expect(startAuthorization(service)).resolves.toMatchObject({
      phase: 'authorizing',
      accountId: null,
      displayName: null
    })
    expect(mocks.netFetch).toHaveBeenCalledTimes(2)
    expect(mocks.openExternal).toHaveBeenCalledOnce()
  })

  it('does not install a Session when a cancelled exchange responds late', async () => {
    mocks.appIsPackaged = true
    const pendingExchange = deferred<Response>()
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    mockCloudRoute(`/api/v1/desktop/authorizations/${authorizationId}/exchange`, pendingExchange.promise)
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    const callback = loopbackCallback()(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
      )
    )
    await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledTimes(2))
    const cancellation = service.cancelLogin()
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })

    pendingExchange.resolve(jsonResponse(exchangeResponse()))
    await expect(callback).resolves.toBeUndefined()
    await expect(cancellation).resolves.toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })
    expect(mocks.savedSession).toBeNull()
  })

  it('bounds an authorization request without expiring the browser authorization early', async () => {
    mocks.appIsPackaged = true
    const timeoutController = new AbortController()
    const retryTimeoutController = new AbortController()
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValueOnce(timeoutController.signal)
      .mockReturnValueOnce(retryTimeoutController.signal)
    try {
      mockCloudRoute(
        '/api/v1/desktop/authorizations',
        (init) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
          }),
        jsonResponse(authorizationResponse(), 201)
      )
      const service = await createService()

      const login = service.startLogin()
      const loginFailure = expect(login).rejects.toBeInstanceOf(CherryCloudLoginUnavailableError)
      await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledOnce())
      expect(timeout).toHaveBeenCalledWith(30_000)
      expect(requestCalls('/api/v1/desktop/authorizations')[0][1]).toMatchObject({ redirect: 'error' })
      timeoutController.abort(new DOMException('The operation timed out', 'TimeoutError'))

      await loginFailure
      await expect(startAuthorization(service)).resolves.toMatchObject({
        phase: 'authorizing',
        accountId: null,
        displayName: null
      })
    } finally {
      timeout.mockRestore()
    }
  })

  it('does not let an invalid callback block the matching callback exchange', async () => {
    mockAuthorizationFlow()
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    const callback = loopbackCallback()
    const invalidCallback = callback(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=wrong-state`
      )
    )
    const validCallback = callback(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
      )
    )

    await expect(invalidCallback).rejects.toThrow('does not match')
    await expect(validCallback).resolves.toBeUndefined()
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-in', accountId, displayName: 'Sora' })
  })

  it('does not let a matching error callback clear an exchange in progress', async () => {
    const pendingExchange = deferred<Response>()
    mockCloudRoute('/api/v1/desktop/authorizations', jsonResponse(authorizationResponse(), 201))
    mockCloudRoute(`/api/v1/desktop/authorizations/${authorizationId}/exchange`, pendingExchange.promise)
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    const callback = loopbackCallback()
    const validCallback = callback(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&handoff_code=${token('D')}&state=${createBody.state}`
      )
    )
    await vi.waitFor(() => expect(mocks.netFetch).toHaveBeenCalledTimes(2))
    const errorCallback = callback(
      new URL(
        `http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&state=${createBody.state}&error=access_denied`
      )
    )

    expect(await service.getStatus()).toMatchObject({ phase: 'authorizing', accountId: null, displayName: null })
    pendingExchange.resolve(jsonResponse(exchangeResponse()))
    await expect(Promise.all([validCallback, errorCallback])).resolves.toEqual([undefined, undefined])
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-in', accountId, displayName: 'Sora' })
  })

  it('clears a matching malformed callback so login can be started again', async () => {
    mockCloudRoute(
      '/api/v1/desktop/authorizations',
      jsonResponse(authorizationResponse(), 201),
      jsonResponse(authorizationResponse(), 201)
    )
    const service = await createService()
    await startAuthorization(service)
    const createBody = authorizationRequestBody()

    await expect(
      loopbackCallback()(
        new URL(`http://127.0.0.1/cloud-auth/callback?authorization_id=${authorizationId}&state=${createBody.state}`)
      )
    ).rejects.toThrow('missing the handoff code')
    expect(await service.getStatus()).toMatchObject({ phase: 'signed-out', accountId: null, displayName: null })

    await expect(startAuthorization(service)).resolves.toMatchObject({
      phase: 'authorizing',
      accountId: null,
      displayName: null
    })
    expect(mocks.netFetch).toHaveBeenCalledTimes(2)
    expect(mocks.openExternal).toHaveBeenCalledTimes(2)
  })

  it('clears the local login before waiting for remote Product Session revocation', async () => {
    const service = await createSignedInService()
    const pending = deferred<Response>()
    mockCloudRoute('/api/v1/product-sessions/current', pending.promise)

    const revoke = service.revokeCurrentSession()

    await vi.waitFor(() => expect(mocks.savedSession).toBeNull())
    expect((await service.getStatus()).phase).toBe('signed-out')
    pending.resolve(new Response(null, { status: 204 }))
    await expect(revoke).resolves.toMatchObject({ phase: 'signed-out' })
  })
})
