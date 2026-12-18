// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ConversationGreeting } from '../ConversationGreeting'

describe('ConversationGreeting', () => {
  it('shows the fixed cloud glyph instead of an assistant avatar for an empty conversation', () => {
    render(<ConversationGreeting title="今天想聊点什么？" />)

    expect(screen.getByTestId('conversation-greeting')).toHaveTextContent('今天想聊点什么？')
    expect(screen.getByTestId('emoji-icon')).toHaveTextContent('💭')
    expect(screen.getByTestId('conversation-greeting').querySelector('img')).toBeNull()
  })
})
