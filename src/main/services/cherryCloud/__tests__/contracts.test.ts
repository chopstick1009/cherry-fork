import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDesktopAuthorizationResponseSchema, exchangeDesktopAuthorizationResponseSchema } from '../contracts'

const expiresAt = '2026-08-28T00:00:00.000Z'
const token = 'A'.repeat(43)
const tokenSet = {
  token_type: 'Bearer',
  access_token: token,
  expires_in: 3600,
  refresh_token: token,
  session_id: '00000000-0000-4000-8000-000000000001',
  session_expires_at: expiresAt,
  token_metadata: { scope: 'work' }
}

describe('Cherry Cloud response contracts', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('accepts plain HTTP authorization only on the configured development origin', () => {
    const authorization = (url: string) =>
      createDesktopAuthorizationResponseSchema.safeParse({
        authorization_id: '00000000-0000-4000-8000-000000000001',
        authorization_url: url,
        expires_at: expiresAt
      }).success

    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', '')
    expect(authorization('http://192.168.1.176:8284/authorize')).toBe(false)

    vi.stubEnv('MAIN_VITE_CHERRY_CLOUD_API_ORIGIN', 'http://192.168.1.176:8284')

    expect(authorization('http://192.168.1.176:8284/authorize')).toBe(true)
    expect(authorization('http://192.168.1.176:9999/authorize')).toBe(false)
    expect(authorization('http://evil.example/authorize')).toBe(false)
  })

  it('accepts additional server fields', () => {
    expect(
      createDesktopAuthorizationResponseSchema.safeParse({
        authorization_id: '00000000-0000-4000-8000-000000000001',
        authorization_url: 'https://cloud.cherryai.com.cn/authorize',
        expires_at: expiresAt,
        authorization_metadata: { theme: 'default' }
      }).success
    ).toBe(true)

    expect(
      exchangeDesktopAuthorizationResponseSchema.safeParse({
        token_set: tokenSet,
        account: {
          account: { id: '00000000-0000-4000-8000-000000000002' },
          session: { id: '00000000-0000-4000-8000-000000000001', expires_at: expiresAt },
          device: { id: '00000000-0000-4000-8000-000000000003' },
          account_metadata: { region: 'cn' }
        },
        exchange_metadata: { issued_by: 'desktop' }
      }).success
    ).toBe(true)
  })

  it('still rejects responses missing required fields', () => {
    expect(
      createDesktopAuthorizationResponseSchema.safeParse({
        authorization_id: '00000000-0000-4000-8000-000000000001',
        authorization_url: 'https://cloud.cherryai.com.cn/authorize'
      }).success
    ).toBe(false)
  })
})
