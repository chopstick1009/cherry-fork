import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..')
const SUPPORT_AGENT_TEMPLATE_PATH = path.join(ROOT_DIR, 'resources/builtin-agents/cherry-support/agent-template.json')
const SUPPORT_AGENT_PATH = path.join(ROOT_DIR, 'resources/builtin-agents/cherry-support/agent.json')

describe('Cherry Assistant guide', () => {
  it('keeps the generated support agent aligned with its template', () => {
    const template = JSON.parse(fs.readFileSync(SUPPORT_AGENT_TEMPLATE_PATH, 'utf-8'))
    const generated = JSON.parse(fs.readFileSync(SUPPORT_AGENT_PATH, 'utf-8'))

    expect(generated).not.toHaveProperty('_generated_note')
    expect(generated).toEqual(Object.fromEntries(Object.entries(template).filter(([key]) => !key.startsWith('_'))))
  })
})
