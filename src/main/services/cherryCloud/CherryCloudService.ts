import { app, net, shell } from 'electron'
import type { ZodType } from 'zod'

import { application } from '@application'
import { loggerService } from '@logger'
import { SignatureClient, type SignatureHeaders, type SignatureOptions } from '@main/ai/provider/cherryai'
import { BaseService, Injectable, Phase, ServicePhase, Signal } from '@main/core/lifecycle'
import { getAppEdition } from '@main/utils/appEdition'
import type { CherryCloudLoginResult, CherryCloudStatus } from '@shared/ipc/schemas/cherryCloud'

import { cherryAccountCredentialStore } from './CherryAccountCredentialStore'
import { CherryCloudLoopbackCallback } from './CherryCloudLoopbackCallback'
import { createDesktopAuthorizationResponseSchema, exchangeDesktopAuthorizationResponseSchema } from './contracts'
import { createAuthorizationSecrets, createDeviceKeyPair, createDeviceSignature } from './crypto'
import { getMachineCode } from './machineCode'

const logger = loggerService.withContext('CherryCloudService')
const PRODUCTION_API_ORIGINS = {
  cn: 'https://cloud.cherryai.com.cn',
  global: 'https://cloud.cherryai.com'
} as const
const CLOUD_CONTROL_REQUEST_TIMEOUT_MS = 30_000

type CherryCloudRequestInit = Omit<RequestInit, 'body'> & { body?: string }

type CherryCloudDevice = ReturnType<typeof createDeviceKeyPair>
type AuthorizationOperation = {
  controller: AbortController
  cancelled: boolean
  completion: Signal<LoginSettlement>
}
type LoginSettlement = CherryCloudLoginResult | { outcome: 'failed'; error: unknown }
type PendingAuthorization = {
  authorizationId: string
  state: string
  codeVerifier: string
  expiresAt: string
  operation: AuthorizationOperation
}
type ProductSession = {
  accessToken: string
  accessExpiresAt: number
  refreshToken: string
  sessionId: string
  sessionExpiresAt: number
  deviceId: string
  accountId: string
  displayName: string | null
}
type CherryCloudState = {
  device: CherryCloudDevice | null
  pending: PendingAuthorization | null
  session: ProductSession | null
}
function emptyState(): CherryCloudState {
  return { device: null, pending: null, session: null }
}

export function resolveCherryCloudApiOrigin(): string {
  const configuredOrigin = import.meta.env.MAIN_VITE_CHERRY_CLOUD_API_ORIGIN?.trim()
  if (configuredOrigin) return new URL(configuredOrigin).origin
  return PRODUCTION_API_ORIGINS[getAppEdition()]
}

function platformName(): 'darwin' | 'windows' | 'linux' {
  if (process.platform === 'darwin' || process.platform === 'linux') return process.platform
  if (process.platform === 'win32') return 'windows'
  throw new Error(`Cherry Cloud login is not supported on ${process.platform}`)
}

function accessExpiresAt(expiresIn: number): number {
  return Date.now() + expiresIn * 1000
}

/** The server refused a browser sign-in: expired, already used, or the account cannot sign in. */
class CherryCloudAuthorizationRejectedError extends Error {
  constructor() {
    super('Cherry Cloud rejected the desktop authorization')
    this.name = 'CherryCloudAuthorizationRejectedError'
  }
}

export class CherryCloudLoginUnavailableError extends Error {
  constructor() {
    super('Cherry Cloud login service is unavailable')
    this.name = 'CherryCloudLoginUnavailableError'
  }
}

export class CherryCloudUpgradeRequiredError extends Error {
  constructor() {
    super('Update Cherry Studio to sign in to Cherry Cloud')
    this.name = 'CherryCloudUpgradeRequiredError'
  }
}

function isAccountDisabled(response: Response): boolean {
  return response.headers.get('Cherry-Error-Code') === 'ACCOUNT_DISABLED'
}

@Injectable('CherryCloudService')
@ServicePhase(Phase.WhenReady)
export class CherryCloudService extends BaseService {
  private cloudState = emptyState()
  private machineCode: string | null = null
  private lifecycleGeneration = 0
  private authorizationOperation: AuthorizationOperation | null = null
  private loginPromise: { operation: AuthorizationOperation; promise: Promise<CherryCloudLoginResult> } | null = null
  private revision = 0
  private loopbackCallback: CherryCloudLoopbackCallback | null = null
  private pendingExpiryTimer: ReturnType<typeof setTimeout> | null = null
  private sessionExpiryTimer: ReturnType<typeof setTimeout> | null = null
  private exchangePromise: {
    authorizationId: string
    state: string
    promise: Promise<void>
  } | null = null

  protected async onInit(): Promise<void> {
    this.lifecycleGeneration += 1
    this.registerDisposable(() => {
      this.authorizationOperation?.controller.abort()
      this.authorizationOperation = null
      this.loopbackCallback?.dispose()
      this.loopbackCallback = null
      this.clearPendingExpiryTimer()
      this.clearSessionExpiryTimer()
    })
    await this.restoreSession()
  }

  protected onStop(): void {
    const operation = this.authorizationOperation
    if (operation) operation.cancelled = true
    this.lifecycleGeneration += 1
    this.exchangePromise = null
    this.clearPendingExpiryTimer()
    this.clearSessionExpiryTimer()
    this.loopbackCallback?.dispose()
    this.loopbackCallback = null
    this.cloudState = emptyState()
    this.machineCode = null
    if (operation) {
      this.settleAuthorization(operation, { outcome: 'stopped', status: this.currentStatus() })
      operation.controller.abort()
    }
    this.authorizationOperation = null
    this.loginPromise = null
  }

  protected async onDestroy(): Promise<void> {
    this.settleActiveAuthorization('stopped')
  }

  public async getStatus(): Promise<CherryCloudStatus> {
    await this.pruneExpiredState()
    return this.currentStatus()
  }

  public getApiOrigin(): string {
    return resolveCherryCloudApiOrigin()
  }

  public startLogin(): Promise<CherryCloudLoginResult> {
    if (this.loginPromise) return this.loginPromise.promise
    const operation: AuthorizationOperation = {
      controller: new AbortController(),
      cancelled: false,
      completion: new Signal<LoginSettlement>()
    }
    this.authorizationOperation = operation
    const login = Promise.resolve(operation.completion)
      .then((result) => {
        if (result.outcome === 'failed') throw result.error
        return result
      })
      .finally(() => {
        if (this.loginPromise?.promise === login) this.loginPromise = null
        operation.completion.dispose()
      })
    this.loginPromise = { operation, promise: login }
    void this.createLogin(operation)
      .then((status) => {
        if (status.phase === 'signed-in') this.settleAuthorization(operation, { outcome: 'signed-in', status })
      })
      .catch((error) => this.settleAuthorization(operation, { outcome: 'failed', error }))
    return login
  }

  public async cancelLogin(): Promise<CherryCloudStatus> {
    const operation = this.authorizationOperation
    if (!operation) return this.getStatus()
    operation.cancelled = true
    const pending = this.cloudState.pending
    if (pending?.operation === operation) this.clearPendingAuthorization(pending, 'cancelled')
    else {
      this.authorizationOperation = null
      operation.controller.abort()
      this.settleAuthorization(operation, { outcome: 'cancelled', status: this.currentStatus() })
    }
    this.loopbackCallback?.dispose()
    this.loopbackCallback = null
    return this.currentStatus()
  }

  private settleAuthorization(operation: AuthorizationOperation, result: LoginSettlement): void {
    if (operation.completion.isResolved) return
    if (this.loginPromise?.operation === operation) this.loginPromise = null
    operation.completion.resolve(result)
    if (this.authorizationOperation === operation) this.authorizationOperation = null
  }

  private settleActiveAuthorization(outcome: 'stopped'): void {
    const operation = this.authorizationOperation
    if (!operation) return
    operation.cancelled = true
    this.settleAuthorization(operation, { outcome, status: this.currentStatus() })
    operation.controller.abort()
  }

  private async createLogin(operation: AuthorizationOperation): Promise<CherryCloudStatus> {
    const lifecycleGeneration = this.lifecycleGeneration
    const current = await this.getStatus()
    this.assertLifecycleGeneration(lifecycleGeneration)
    this.assertAuthorizationOperation(operation)
    if (current.phase !== 'signed-out') return current

    const machineCode = await getMachineCode()
    this.assertLifecycleGeneration(lifecycleGeneration)
    this.assertAuthorizationOperation(operation)
    this.machineCode = machineCode
    const device = this.getOrCreateDevice()
    const secrets = createAuthorizationSecrets()
    const loopbackCallback = await this.openLoopbackCallback(lifecycleGeneration, operation)
    if (this.lifecycleGeneration !== lifecycleGeneration) {
      loopbackCallback.dispose()
      if (this.loopbackCallback === loopbackCallback) this.loopbackCallback = null
      this.assertLifecycleGeneration(lifecycleGeneration)
    }
    let pending: PendingAuthorization | null = null

    try {
      const created = await this.postJson(
        '/api/v1/desktop/authorizations',
        {
          state: secrets.state,
          code_challenge: secrets.codeChallenge,
          code_challenge_method: 'S256',
          device_public_key: device.publicKey,
          machine_code: machineCode,
          platform: platformName(),
          client_version: app.getVersion().replace(/^v/, ''),
          ...(loopbackCallback ? { callback_port: loopbackCallback.port } : {})
        },
        createDesktopAuthorizationResponseSchema,
        operation.controller.signal
      )
      this.assertLifecycleGeneration(lifecycleGeneration)
      this.assertAuthorizationOperation(operation)
      loopbackCallback.setExpiresAt(created.expires_at)
      pending = {
        authorizationId: created.authorization_id,
        state: secrets.state,
        codeVerifier: secrets.codeVerifier,
        expiresAt: created.expires_at,
        operation
      }
      this.cloudState = { ...this.cloudState, device, pending }
      this.schedulePendingExpiry(pending)
      this.emitStatus()

      await shell.openExternal(created.authorization_url)
      this.assertLifecycleGeneration(lifecycleGeneration)
      if (!operation.completion.isResolved) this.assertAuthorizationOperation(operation)
    } catch (error) {
      if (operation.completion.isResolved) return this.currentStatus()
      loopbackCallback.dispose()
      if (this.loopbackCallback === loopbackCallback) this.loopbackCallback = null
      if (pending) this.clearPendingAuthorization(pending, null)
      else {
        operation.controller.abort()
        if (this.authorizationOperation === operation) this.authorizationOperation = null
      }
      this.assertLifecycleGeneration(lifecycleGeneration)
      throw error
    }

    return this.currentStatus()
  }

  private async openLoopbackCallback(
    lifecycleGeneration: number,
    operation: AuthorizationOperation
  ): Promise<CherryCloudLoopbackCallback> {
    this.loopbackCallback?.dispose()
    const receiver = await CherryCloudLoopbackCallback.open(async (url) => {
      await this.handleCallback(url)
      if (this.loopbackCallback === receiver) this.loopbackCallback = null
    }, resolveCherryCloudApiOrigin())
    if (this.lifecycleGeneration !== lifecycleGeneration) {
      receiver.dispose()
      this.assertLifecycleGeneration(lifecycleGeneration)
    }
    if (!this.isAuthorizationOperationActive(operation)) {
      receiver.dispose()
      throw new Error('Cherry Cloud authorization is no longer active')
    }
    this.loopbackCallback = receiver
    return receiver
  }

  private getOrCreateDevice(): CherryCloudDevice {
    if (this.cloudState.device) return this.cloudState.device

    const stored = cherryAccountCredentialStore.get()
    if (stored) {
      const device = { publicKey: stored.devicePublicKey, privateKey: stored.devicePrivateKey }
      this.cloudState = { ...this.cloudState, device }
      return device
    }

    const device = createDeviceKeyPair()
    cherryAccountCredentialStore.replace({
      version: 1,
      devicePublicKey: device.publicKey,
      devicePrivateKey: device.privateKey,
      session: null
    })
    this.cloudState = { ...this.cloudState, device }
    return device
  }

  private async handleCallback(url: URL): Promise<void> {
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/cloud-auth/callback') {
      throw new Error('Invalid Cherry Cloud callback')
    }

    const pending = this.cloudState.pending
    const authorizationId = url.searchParams.get('authorization_id')
    const callbackState = url.searchParams.get('state')
    if (!pending || authorizationId !== pending.authorizationId || callbackState !== pending.state) {
      throw new Error('Cherry Cloud callback does not match an active authorization')
    }

    if (
      this.exchangePromise?.authorizationId === pending.authorizationId &&
      this.exchangePromise.state === pending.state
    ) {
      return this.exchangePromise.promise
    }

    if (Date.parse(pending.expiresAt) <= Date.now()) {
      this.clearPendingAuthorization(pending, 'expired')
      throw new Error('Cherry Cloud authorization has expired')
    }

    if (url.searchParams.has('error')) {
      this.clearPendingAuthorization(pending)
      return
    }

    const handoffCode = url.searchParams.get('handoff_code')
    if (!handoffCode) {
      this.clearPendingAuthorization(pending)
      throw new Error('Cherry Cloud callback is missing the handoff code')
    }

    const exchange = this.exchangeCallback(pending, handoffCode).finally(() => {
      if (this.exchangePromise?.promise === exchange) this.exchangePromise = null
    })
    this.exchangePromise = {
      authorizationId: pending.authorizationId,
      state: pending.state,
      promise: exchange
    }
    return exchange
  }

  private async exchangeCallback(pending: PendingAuthorization, handoffCode: string) {
    try {
      const exchanged = await this.postJson(
        `/api/v1/desktop/authorizations/${encodeURIComponent(pending.authorizationId)}/exchange`,
        {
          state: pending.state,
          handoff_code: handoffCode,
          code_verifier: pending.codeVerifier
        },
        exchangeDesktopAuthorizationResponseSchema,
        pending.operation.controller.signal
      )
      if (
        !this.isAuthorizationOperationActive(pending.operation) ||
        this.cloudState.pending !== pending ||
        Date.parse(pending.expiresAt) <= Date.now()
      ) {
        throw new Error('Cherry Cloud authorization is no longer active')
      }

      const tokenSet = exchanged.token_set
      const session = {
        accessToken: tokenSet.access_token,
        accessExpiresAt: accessExpiresAt(tokenSet.expires_in),
        refreshToken: tokenSet.refresh_token,
        sessionId: tokenSet.session_id,
        sessionExpiresAt: Date.parse(tokenSet.session_expires_at),
        deviceId: exchanged.account.device.id,
        accountId: exchanged.account.account.id,
        displayName: exchanged.account.account.display_name ?? null
      }
      const device = this.cloudState.device
      if (!device) throw new Error('Cherry Cloud device credentials are unavailable')

      this.persistSession(device, session)
      this.clearPendingExpiryTimer()
      if (this.authorizationOperation === pending.operation) this.authorizationOperation = null
      this.cloudState = {
        ...this.cloudState,
        pending: null,
        session
      }
      this.scheduleSessionExpiry(session)
      this.emitStatus()
      this.settleAuthorization(pending.operation, { outcome: 'signed-in', status: this.currentStatus() })
      application.get('MainWindowService').showMainWindow()
      void application
        .get('ApiGatewayService')
        .start()
        .catch((error) => {
          logger.warn('API Gateway did not start after Cherry Cloud login', {
            reason: error instanceof Error ? error.message : String(error)
          })
        })
    } catch (error) {
      this.clearPendingAuthorization(pending, null)
      if (pending.operation.cancelled) return
      this.settleAuthorization(
        pending.operation,
        error instanceof CherryCloudAuthorizationRejectedError
          ? { outcome: 'rejected', status: this.currentStatus() }
          : { outcome: 'failed', error }
      )
      throw error
    }
  }

  private clearPendingAuthorization(
    pending: PendingAuthorization,
    outcome: 'cancelled' | 'expired' | 'rejected' | null = 'rejected'
  ): void {
    const current = this.cloudState.pending
    if (!current || current.authorizationId !== pending.authorizationId || current.state !== pending.state) return

    this.clearPendingExpiryTimer()
    current.operation.controller.abort()
    if (this.authorizationOperation === current.operation) this.authorizationOperation = null
    this.cloudState = { ...this.cloudState, pending: null }
    this.emitStatus()
    if (outcome) this.settleAuthorization(current.operation, { outcome, status: this.currentStatus() })
  }

  private schedulePendingExpiry(pending: PendingAuthorization): void {
    this.clearPendingExpiryTimer()
    const remaining = Date.parse(pending.expiresAt) - Date.now()
    const timer = setTimeout(
      () => {
        if (this.cloudState.pending !== pending) return
        if (Date.parse(pending.expiresAt) > Date.now()) {
          this.schedulePendingExpiry(pending)
          return
        }
        this.loopbackCallback?.dispose()
        this.loopbackCallback = null
        this.clearPendingAuthorization(pending, 'expired')
      },
      Math.max(0, Math.min(remaining, 2_147_483_647))
    )
    timer.unref()
    this.pendingExpiryTimer = timer
  }

  private clearPendingExpiryTimer(): void {
    if (!this.pendingExpiryTimer) return
    clearTimeout(this.pendingExpiryTimer)
    this.pendingExpiryTimer = null
  }

  private scheduleSessionExpiry(session: ProductSession): void {
    this.clearSessionExpiryTimer()
    const remaining = session.sessionExpiresAt - Date.now()
    const timer = setTimeout(
      () => {
        if (this.cloudState.session !== session) return
        if (session.sessionExpiresAt > Date.now()) {
          this.scheduleSessionExpiry(session)
          return
        }
        void this.clearSession(session).catch((error) => {
          logger.warn('Cherry Cloud Session expiry cleanup failed', {
            reason: error instanceof Error ? error.message : String(error)
          })
        })
      },
      Math.max(0, Math.min(remaining, 2_147_483_647))
    )
    timer.unref()
    this.sessionExpiryTimer = timer
  }

  private clearSessionExpiryTimer(): void {
    if (!this.sessionExpiryTimer) return
    clearTimeout(this.sessionExpiryTimer)
    this.sessionExpiryTimer = null
  }

  private assertLifecycleGeneration(expected: number): void {
    if (this.lifecycleGeneration !== expected) throw new Error('Cherry Cloud service stopped during login')
  }

  private isAuthorizationOperationActive(operation: AuthorizationOperation): boolean {
    return this.authorizationOperation === operation && !operation.controller.signal.aborted
  }

  private assertAuthorizationOperation(operation: AuthorizationOperation): void {
    if (!this.isAuthorizationOperationActive(operation)) {
      throw new Error('Cherry Cloud authorization is no longer active')
    }
  }

  private currentStatus(): CherryCloudStatus {
    const scope = { revision: this.revision }
    if (this.cloudState.session) {
      const { accountId, displayName } = this.cloudState.session
      return { ...scope, phase: 'signed-in', accountId, displayName }
    }
    if (this.cloudState.pending) {
      return { ...scope, phase: 'authorizing', accountId: null, displayName: null }
    }
    return { ...scope, phase: 'signed-out', accountId: null, displayName: null }
  }

  private emitStatus(): void {
    this.revision += 1
    const status = this.currentStatus()
    application.get('IpcApiService').broadcast('cherry_cloud.status_changed', status)
  }

  public async revokeCurrentSession(): Promise<CherryCloudStatus> {
    await this.pruneExpiredState()
    const session = this.cloudState.session
    if (!session) return this.currentStatus()
    await this.clearSession(session)

    const url = this.resolveRequestUrl('/api/v1/product-sessions/current')
    void this.signedFetch(
      url,
      {
        method: 'DELETE',
        signal: AbortSignal.timeout(CLOUD_CONTROL_REQUEST_TIMEOUT_MS)
      },
      session,
      { bearer: true }
    )
      .then((response) => {
        if (response.ok || response.status === 401) return
        logger.warn('Cherry Cloud remote Session revocation failed after local logout', {
          reason: `Cherry Cloud logout failed (${response.status})`
        })
      })
      .catch((error) => {
        logger.warn('Cherry Cloud remote Session revocation failed after local logout', {
          reason: error instanceof Error ? error.message : String(error)
        })
      })

    return this.currentStatus()
  }

  private async clearSession(expectedSession?: ProductSession): Promise<void> {
    const currentSession = this.cloudState.session
    if (!currentSession || (expectedSession && currentSession !== expectedSession)) return

    cherryAccountCredentialStore.clearSession()
    this.cloudState = { ...this.cloudState, session: null }
    this.clearSessionExpiryTimer()
    this.finishSessionCleanup()
  }

  private finishSessionCleanup(): void {
    try {
      this.emitStatus()
    } catch (error) {
      logger.warn('Cherry Cloud status broadcast failed after Session removal', {
        reason: error instanceof Error ? error.message : String(error)
      })
    }
  }

  private resolveRequestUrl(path: string): URL {
    const url = new URL(path, `${resolveCherryCloudApiOrigin()}/`)
    if (url.origin !== new URL(resolveCherryCloudApiOrigin()).origin) {
      throw new Error('Cherry Cloud signed requests must stay on the configured API origin')
    }
    return url
  }

  private async signedFetch(
    url: URL,
    init: CherryCloudRequestInit | undefined,
    session: ProductSession,
    options: { bearer: boolean }
  ): Promise<Response> {
    init?.signal?.throwIfAborted()
    const device = this.cloudState.device
    if (!device) throw new Error('Cherry Cloud device credentials are unavailable')
    const machineCode = this.machineCode ?? (await getMachineCode())
    init?.signal?.throwIfAborted()
    if (this.cloudState.device !== device) throw new Error('Cherry Cloud device credentials changed')
    this.machineCode = machineCode
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = Buffer.from(init?.body ?? '', 'utf8')
    const headers = new Headers(init?.headers)
    for (const name of [
      'Cherry-Device-ID',
      'Cherry-Machine-Code',
      'Cherry-Request-ID',
      'Cherry-Timestamp',
      'Cherry-Body-SHA256',
      'Cherry-Signature-Version',
      'Cherry-Signature'
    ]) {
      headers.delete(name)
    }
    headers.delete('Content-Encoding')
    headers.set('Cherry-Device-ID', session.deviceId)
    if (options.bearer) headers.set('Authorization', `Bearer ${session.accessToken}`)
    else headers.delete('Authorization')
    const requestTarget = `${url.pathname}${url.search}`
    const signature = createDeviceSignature({
      privateKey: device.privateKey,
      machineCode,
      method,
      requestTarget,
      body
    })
    for (const [name, value] of Object.entries(signature)) headers.set(name, value)

    return net.fetch(url.toString(), {
      ...init,
      method,
      redirect: 'error',
      headers,
      body: body.byteLength > 0 ? Buffer.from(body) : undefined
    })
  }

  private async pruneExpiredState(): Promise<void> {
    const now = Date.now()
    const pending = this.cloudState.pending
    const session = this.cloudState.session
    if (pending && Date.parse(pending.expiresAt) <= now) this.clearPendingAuthorization(pending, 'expired')
    if (session && session.sessionExpiresAt <= now) await this.clearSession(session)
  }

  private async restoreSession(): Promise<void> {
    const stored = cherryAccountCredentialStore.get()
    if (!stored) return

    const device = { publicKey: stored.devicePublicKey, privateKey: stored.devicePrivateKey }
    const session = stored.session?.apiOrigin === resolveCherryCloudApiOrigin() ? stored.session : null

    this.cloudState = {
      device,
      pending: null,
      session: session
        ? {
            accessToken: '',
            accessExpiresAt: 0,
            refreshToken: session.refreshToken,
            sessionId: session.sessionId,
            sessionExpiresAt: session.sessionExpiresAt,
            deviceId: session.deviceId,
            accountId: session.accountId,
            displayName: session.displayName
          }
        : null
    }
    if (this.cloudState.session) this.scheduleSessionExpiry(this.cloudState.session)
    await this.pruneExpiredState()
  }

  private persistSession(device: CherryCloudDevice, session: ProductSession): void {
    cherryAccountCredentialStore.replace({
      version: 1,
      devicePublicKey: device.publicKey,
      devicePrivateKey: device.privateKey,
      session: {
        apiOrigin: resolveCherryCloudApiOrigin(),
        refreshToken: session.refreshToken,
        sessionId: session.sessionId,
        sessionExpiresAt: session.sessionExpiresAt,
        deviceId: session.deviceId,
        accountId: session.accountId,
        displayName: session.displayName
      }
    })
  }

  /** The pre-login client HMAC; it gates unauthenticated requests but never identifies a user. */
  private clientSignature(options: SignatureOptions): SignatureHeaders {
    const clientSecret = import.meta.env.MAIN_VITE_CHERRY_CLOUD_CLIENT_SECRET
    if (!clientSecret) {
      logger.warn('Cherry Cloud client secret is not configured')
      throw new CherryCloudLoginUnavailableError()
    }
    return new SignatureClient('cherry-studio', clientSecret).generateSignature(options)
  }

  private async postJson<T>(path: string, body: unknown, schema: ZodType<T>, signal?: AbortSignal): Promise<T> {
    const bodyString = JSON.stringify(body)
    const signature = this.clientSignature({ method: 'POST', path, body: bodyString })
    let response: Response
    try {
      const timeoutSignal = AbortSignal.timeout(CLOUD_CONTROL_REQUEST_TIMEOUT_MS)
      response = await net.fetch(`${resolveCherryCloudApiOrigin()}${path}`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...signature },
        body: bodyString,
        signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
      })
    } catch (error) {
      if (signal?.aborted) throw error
      logger.warn('Cherry Cloud login request could not reach the service', {
        path,
        reason: error instanceof Error ? error.message : String(error)
      })
      throw new CherryCloudLoginUnavailableError()
    }
    if (response.status === 426) throw new CherryCloudUpgradeRequiredError()
    if (response.status === 404 || response.status >= 500) {
      logger.warn('Cherry Cloud login service returned an unavailable response', { path, status: response.status })
      throw new CherryCloudLoginUnavailableError()
    }
    if (isAccountDisabled(response)) throw new Error('Cherry Cloud account is disabled')
    if (response.status === 400 && response.headers.get('Cherry-Error-Code') === 'AUTHORIZATION_INVALID') {
      throw new CherryCloudAuthorizationRejectedError()
    }
    if (!response.ok) {
      throw new Error(`Cherry Cloud login request failed (${response.status})`)
    }
    try {
      return schema.parse(await response.json())
    } catch {
      throw new Error('Cherry Cloud login response was invalid')
    }
  }
}
