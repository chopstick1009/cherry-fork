import { Globe, MessageCircle, Settings } from 'lucide-react'

import type { Tab } from '@renderer/hooks/tab'
import { parseAppRouteUrl } from '@renderer/utils/appRouteUrl'

export type IconComponent = React.FC<{ size?: number; strokeWidth?: number; className?: string }>

export const ROUTE_ICONS: Record<string, IconComponent> = {
  '/app/chat': MessageCircle,
  '/settings': Settings
}

export function getTabIcon(tab: Tab): IconComponent {
  if (tab.type === 'webview') return Globe
  const pathname = parseAppRouteUrl(tab.url)?.pathname ?? '/'
  const segments = pathname.split('/').filter(Boolean)
  const key = segments[0] === 'app' && segments.length >= 2 ? '/app/' + segments[1] : '/' + (segments[0] || '')
  return ROUTE_ICONS[key] || MessageCircle
}
