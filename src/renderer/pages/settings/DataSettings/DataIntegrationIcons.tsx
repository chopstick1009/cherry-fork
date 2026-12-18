import { createLucideIcon } from 'lucide-react'

export const NotionIcon = createLucideIcon('Notion', [
  ['rect', { key: 'frame', x: '3', y: '3', width: '18', height: '18', rx: '2' }],
  ['path', { key: 'letter', d: 'M8 17V7l8 10V7' }]
])

export const JoplinIcon = createLucideIcon('Joplin', [
  ['path', { key: 'hook', d: 'M12 3h8M16 3v12a6 6 0 0 1-12 0 3 3 0 0 1 5-2' }]
])

export const ObsidianIcon = createLucideIcon('Obsidian', [
  ['path', { key: 'crystal', d: 'm13 2 6 5 2 10-8 5-9-4-1-7Z' }],
  ['path', { key: 'facets', d: 'm13 2-3 9 3 11M10 11l9-4M10 11l-6 7' }]
])

export const SiyuanIcon = createLucideIcon('Siyuan', [
  ['path', { key: 'folds', d: 'm3 8 6-5 6 5 6-5v13l-6 5-6-5-6 5Z' }],
  ['path', { key: 'creases', d: 'M9 3v13M15 8v13' }]
])
