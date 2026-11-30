import type { FC } from 'react'

import { EmojiIcon } from '@cherrystudio/ui'
import { cn } from '@renderer/utils/style'
import { TAB_ICON_EMOJI_PREFIX } from '@renderer/utils/tabIcons'

import type { Tab } from '../../hooks/tab'
import { getTabIcon } from './tabIcons'

export const TabIcon: FC<{ tab: Tab; size: number; className?: string }> = ({ tab, size, className }) => {
  if (tab.icon?.startsWith(TAB_ICON_EMOJI_PREFIX)) {
    return <EmojiIcon emoji={tab.icon.slice(TAB_ICON_EMOJI_PREFIX.length)} size={size} className={className} />
  }
  if (tab.icon) {
    return (
      <img
        src={tab.icon}
        alt=""
        draggable={false}
        className={cn('rounded-[3px] object-cover select-none', className)}
        style={{ width: size, height: size }}
      />
    )
  }
  const Icon = getTabIcon(tab)
  return <Icon size={size} strokeWidth={1.6} className={className} />
}
