import type { LucideProps } from 'lucide-react'
import { FileBox, Folder, Icon, MessageSquare, MessagesSquare, MousePointer2, Palette } from 'lucide-react'

export const SIDEBAR_ICON_COMPONENTS = {
  assistants: MessageSquare,
  agents: MousePointer2,
  paintings: Palette,
  files: Folder,
  knowledge: FileBox
}

const NAVIGATION_ICON_COMPONENTS = {
  ...SIDEBAR_ICON_COMPONENTS,
  topic: MessagesSquare
}
type SidebarGlyph = keyof typeof NAVIGATION_ICON_COMPONENTS

const FILLED_PATHS: Partial<Record<SidebarGlyph, string>> = {
  topic:
    'M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2Z M16 9h4a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-3h2a4 4 0 0 0 4-4Z'
}

export function SidebarIcon({
  icon,
  active = false,
  ...props
}: LucideProps & { icon: SidebarGlyph; active?: boolean }) {
  const Outline = NAVIGATION_ICON_COMPONENTS[icon]
  if (!active) return <Outline {...props} />
  const filledPath = FILLED_PATHS[icon]
  if (!filledPath) return <Outline {...props} fill="currentColor" />
  return (
    <Icon
      {...props}
      viewBox="-1 -1 26 26"
      iconNode={[['path', { d: filledPath, key: 'fill' }]]}
      fill="currentColor"
      fillRule="evenodd"
      stroke="none"
    />
  )
}
