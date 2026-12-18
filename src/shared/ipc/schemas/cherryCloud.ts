import * as z from 'zod'

import { defineRoute } from '../define'

export const cherryCloudStatusSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  phase: z.enum(['signed-out', 'authorizing', 'signed-in']),
  /** The signed-in account; consumers key account-scoped data by it. */
  accountId: z.string().nullable(),
  displayName: z.string().nullable()
})

export type CherryCloudStatus = z.infer<typeof cherryCloudStatusSchema>

const cherryCloudLoginResultSchema = z.strictObject({
  outcome: z.enum(['signed-in', 'cancelled', 'expired', 'rejected', 'stopped']),
  status: cherryCloudStatusSchema
})
export type CherryCloudLoginResult = z.infer<typeof cherryCloudLoginResultSchema>

export const cherryCloudRequestSchemas = {
  'cherry_cloud.status.get': defineRoute({ input: z.void(), output: cherryCloudStatusSchema }),
  'cherry_cloud.login.start': defineRoute({ input: z.void(), output: cherryCloudLoginResultSchema }),
  'cherry_cloud.login.cancel': defineRoute({ input: z.void(), output: cherryCloudStatusSchema }),
  'cherry_cloud.session.revoke': defineRoute({ input: z.void(), output: cherryCloudStatusSchema })
}

export type CherryCloudEventSchemas = {
  'cherry_cloud.status_changed': CherryCloudStatus
}
