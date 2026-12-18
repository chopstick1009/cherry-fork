import * as fs from 'fs'
import { resolve as resolvePath } from 'node:path'

import { mockMainLoggerService } from '@test-mocks/MainLoggerService'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { parsePluginMetadata } from '../markdownParser'

vi.mock('fs', () => ({
  promises: {
    readFile: vi.fn(),
    stat: vi.fn()
  }
}))

vi.mock('../fileOperations', () => ({
  getDirectorySize: vi.fn().mockResolvedValue(123)
}))

describe('markdownParser', () => {
  const pluginContent = `---
name: bad-plugin
description: Use this agent when example: user: "hi"
tools: ["Read", "Grep"]
---

Body`

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fs.promises.stat).mockResolvedValue({ size: 42 } as fs.Stats)
    vi.mocked(fs.promises.readFile).mockResolvedValue(pluginContent)
  })

  it('recovers invalid plugin frontmatter and keeps metadata', async () => {
    const metadata = await parsePluginMetadata(resolvePath('/abs/plugin.md'), 'plugins/plugin.md', 'plugins', 'agent')
    // Malformed YAML must still report strict failure and recovery.
    expect(mockMainLoggerService.warn).toHaveBeenCalledWith(
      'Failed to parse plugin frontmatter, attempting recovery',
      expect.objectContaining({ filePath: resolvePath('/abs/plugin.md') })
    )
    expect(mockMainLoggerService.warn).toHaveBeenCalledWith(
      'Recovered frontmatter using loose parser',
      expect.objectContaining({ filePath: resolvePath('/abs/plugin.md') })
    )
    expect(metadata.name).toBe('bad-plugin')
    expect(metadata.description).toContain('example: user')
    expect(metadata.tools).toEqual(['Read', 'Grep'])
  })

  describe.each([
    {
      read: () => parsePluginMetadata(resolvePath('/abs/plugin.md'), 'plugins/plugin.md', 'plugins', 'agent'),
      malformed: pluginContent,
      failure: 'Failed to parse plugin frontmatter, attempting recovery',
      logContext: { filePath: resolvePath('/abs/plugin.md') },
      recoveredName: 'bad-plugin'
    }
  ])('plugin metadata line endings', ({ read, malformed, failure, logContext, recoveredName }) => {
    function expectNoRecovery() {
      for (const message of [
        'Failed to parse plugin frontmatter, attempting recovery',
        'Recovered frontmatter using loose parser'
      ]) {
        expect(mockMainLoggerService.warn).not.toHaveBeenCalledWith(message, expect.any(Object))
      }
    }

    describe.each([
      { encoding: 'CRLF', eol: '\r\n' },
      { encoding: 'LF', eol: '\n' }
    ])('$encoding', ({ eol }) => {
      it.each([
        // A final quoted nested version must not force recovery and lose the skill version.
        {
          caseName: 'nested quoted version',
          tail: 'metadata:\n  version: "1.1"'
        },
        // A final quoted description can look correct after recovery; require strict success.
        { caseName: 'quoted description', tail: 'description: "quoted desc"', description: 'quoted desc' },
        // An ignored flow mapping must not silently send supported fields through recovery.
        { caseName: 'flow mapping', tail: 'openclaw: {"k": "v"}' },
        // A final flow sequence must preserve its elements without recovery.
        { caseName: 'flow sequence', tail: 'tags: [Read, Grep]', tags: ['Read', 'Grep'] },
        // Plain plugin descriptions must not retain gray-matter's terminal CR.
        { caseName: 'plain description', tail: 'description: plain desc', description: 'plain desc' },
        // Failsafe top-level versions must remain clean strings, not strings ending in CR.
        { caseName: 'plain top-level version', tail: 'version: 1.1', version: '1.1' }
      ])('parses $caseName strictly with exact fields', async ({ tail, ...fixture }) => {
        const lines = [
          '---',
          'name: a',
          'author: author',
          'slug: a-slug',
          'context: fork',
          'agent: example-agent',
          'allowed-tools: Read, Grep',
          'tools: [Read, Grep]',
          ...(fixture.description === undefined ? ['description: base desc'] : []),
          ...tail.split('\n'),
          '---',
          '',
          'Body'
        ]
        vi.mocked(fs.promises.readFile).mockResolvedValue(lines.join(eol))

        const metadata = await read()

        expect(metadata).toMatchObject({
          name: 'a',
          description: fixture.description ?? 'base desc',
          author: 'author',
          tools: ['Read', 'Grep'],
          allowed_tools: ['Read', 'Grep'],
          tags: fixture.tags,
          version: fixture.version
        })
        expectNoRecovery()
      })
    })

    it('parses mixed endings with a final quoted description strictly', async () => {
      // Mixed endings leave the same bare CR after gray-matter slices the closing delimiter.
      vi.mocked(fs.promises.readFile).mockResolvedValue('---\nname: a\r\ndescription: "quoted desc"\r\n---\r\nBody\r\n')
      const metadata = await read()
      expectNoRecovery()
      expect(metadata).toMatchObject({ name: 'a', description: 'quoted desc' })
    })

    it('hashes the original CRLF bytes', async () => {
      // Normalizing the whole document would change this independently pinned raw hash.
      vi.mocked(fs.promises.readFile).mockResolvedValue(
        '---\r\nname: a\r\ndescription: "quoted desc"\r\n---\r\n\r\nBody text here.\r\n'
      )
      const metadata = await read()
      expect(metadata.contentHash).toBe('42c8100404652e2d60c7607fd5f50a8e785050860bda3a026742141111c261a3')
      expectNoRecovery()
    })

    it('preserves an explicitly escaped CR in an LF description', async () => {
      // Removing CR from decoded values would corrupt an intentional YAML escape.
      vi.mocked(fs.promises.readFile).mockResolvedValue('---\nname: a\ndescription: "a\\rb"\n---\nBody')
      const metadata = await read()
      expect(metadata.description).toBe('a\rb')
      expectNoRecovery()
    })

    it('recovers malformed CRLF frontmatter with both warnings and metadata', async () => {
      // Newline repair must not accept a genuinely malformed description as strict YAML.
      vi.mocked(fs.promises.readFile).mockResolvedValue(malformed.replace(/\n/g, '\r\n'))
      const metadata = await read()
      expect(mockMainLoggerService.warn).toHaveBeenCalledWith(failure, expect.objectContaining(logContext))
      expect(mockMainLoggerService.warn).toHaveBeenCalledWith(
        'Recovered frontmatter using loose parser',
        expect.objectContaining(logContext)
      )
      expect(metadata.name).toBe(recoveredName)
      expect(metadata.description).toContain('example: user')
      expect(metadata.tools).toEqual(['Read', 'Grep'])
    })
  })
})
