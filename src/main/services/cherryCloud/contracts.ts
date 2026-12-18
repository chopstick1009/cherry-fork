import * as z from 'zod'

const base64Url32BytesSchema = z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/)
const utcDateTimeSchema = z.iso.datetime()

function isSecureOrLoopbackUrl(value: string): boolean {
  const url = new URL(value)
  if (url.username || url.password) return false
  if (url.protocol === 'https:') return true
  return (
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
  )
}

// A development backend configured through MAIN_VITE_CHERRY_CLOUD_API_ORIGIN may serve plain HTTP on a LAN
// address; production builds never set it, so only the exact configured origin is exempt.
function isConfiguredDevelopmentOrigin(value: string): boolean {
  const configuredOrigin = import.meta.env.MAIN_VITE_CHERRY_CLOUD_API_ORIGIN?.trim()
  if (!configuredOrigin) return false
  const url = new URL(value)
  return !url.username && !url.password && url.origin === new URL(configuredOrigin).origin
}

export const createDesktopAuthorizationResponseSchema = z.looseObject({
  authorization_id: z.uuid(),
  authorization_url: z
    .url()
    .refine(
      (value) => isSecureOrLoopbackUrl(value) || isConfiguredDevelopmentOrigin(value),
      'Authorization URL must use HTTPS, loopback HTTP, or the configured development origin'
    ),
  expires_at: utcDateTimeSchema
})

const tokenSetSchema = z.looseObject({
  token_type: z.literal('Bearer'),
  access_token: base64Url32BytesSchema,
  expires_in: z.number().int().positive(),
  refresh_token: base64Url32BytesSchema,
  session_id: z.uuid(),
  session_expires_at: utcDateTimeSchema
})

export const accountSnapshotSchema = z.looseObject({
  account: z.looseObject({
    id: z.uuid(),
    display_name: z.string().min(1).optional()
  }),
  session: z.looseObject({
    id: z.uuid(),
    expires_at: utcDateTimeSchema
  }),
  device: z.looseObject({
    id: z.uuid()
  })
})

export const exchangeDesktopAuthorizationResponseSchema = z.looseObject({
  token_set: tokenSetSchema,
  account: accountSnapshotSchema
})
