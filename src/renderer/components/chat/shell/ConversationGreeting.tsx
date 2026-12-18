import { EmojiIcon } from '@cherrystudio/ui'
import { useChatBottomOverlayInset } from '@renderer/components/chat/layout/ChatViewportInsetContext'

export interface ConversationGreetingProps {
  title: string
}

/** The fixed opening glyph for an empty conversation, independent of the assistant's avatar. */
const GREETING_ICON = '💭'

/**
 * Welcome state for an empty conversation (chat or agent session).
 *
 * Deliberately distinct from `EmptyState` (no-data): this is an invitation to
 * begin, so it leads with a greeting glyph and a warm line rather than a muted
 * "no results" glyph. Centered within the space above the docked
 * composer via the bottom-overlay inset, so it reads as connected to the input.
 */
export function ConversationGreeting({ title }: ConversationGreetingProps) {
  const inset = useChatBottomOverlayInset()

  return (
    <div
      data-testid="conversation-greeting"
      className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center"
      style={{ paddingBottom: inset?.contentBottomPadding ?? 0 }}>
      <EmojiIcon emoji={GREETING_ICON} size={96} className="!rounded-[6px]" />
      <h2 className="m-0 text-lg font-medium text-foreground">{title}</h2>
    </div>
  )
}

export default ConversationGreeting
