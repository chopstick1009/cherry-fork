import { MockUseDataApiUtils, mockUseMutation, mockUseQuery } from '@test-mocks/renderer/useDataApi'
import { mockUsePreference, MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode, PropsWithChildren } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MessageAnnotationsProvider } from '@renderer/components/chat/messages/annotations/MessageAnnotationsContext'
import { ResourcePaneCountButton, useRightPanelActions } from '@renderer/components/chat/panes/Shell'
import { TextSelectionToolbar } from '@renderer/components/TextSelectionToolbar'
import type * as CommandHooks from '@renderer/hooks/command'
import type { Annotation } from '@shared/data/types/annotation'
import type { EventPayload } from '@shared/ipc/types'

import { TopicRightPane } from '../TopicRightPane'

function OpenBranchPane() {
  const { tryOpen } = useRightPanelActions()
  return <button onClick={() => tryOpen('branch')}>Open branch pane programmatically</button>
}

const defaultPreferenceImplementation = mockUsePreference.getMockImplementation()!
const defaultUseQueryImplementation = mockUseQuery.getMockImplementation()!
const defaultUseMutationImplementation = mockUseMutation.getMockImplementation()!
let browserOpenListener: (payload: EventPayload<'browser.pane.open_requested'>) => void

const useCommandHandlerMock = vi.hoisted(() => vi.fn())
const topicBranchPanelModuleState = vi.hoisted(() => ({ importCount: 0 }))

vi.mock('@renderer/hooks/command', async (importOriginal) => ({
  ...(await importOriginal<typeof CommandHooks>()),
  useCommandHandler: useCommandHandlerMock
}))

vi.mock('@renderer/hooks/tab', async (importOriginal) => ({
  ...(await importOriginal()),
  useIsActiveTab: () => true
}))

vi.mock('@cherrystudio/ui', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const { createContext, use } = await import('react')
  const TabsValueContext = createContext('')

  return {
    ...original,
    Button: ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => (
      <button type="button" {...props}>
        {children}
      </button>
    ),
    Tabs: ({ children, value }: PropsWithChildren<{ value?: string }>) => (
      <TabsValueContext value={value ?? ''}>{children}</TabsValueContext>
    ),
    TabsContent: ({
      children,
      className,
      forceMount,
      value
    }: PropsWithChildren<{ className?: string; forceMount?: boolean; value: string }>) => {
      const activeValue = use(TabsValueContext)
      const active = activeValue === value
      if (!active && !forceMount) return null

      return (
        <div className={className} data-state={active ? 'active' : 'inactive'} hidden={!active}>
          {children}
        </div>
      )
    },
    TabsList: ({ children }: PropsWithChildren) => <div>{children}</div>,
    TabsTrigger: ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => (
      <button type="button" {...props}>
        {children}
      </button>
    ),
    Tooltip: ({ children }: PropsWithChildren) => children
  }
})

vi.mock('@renderer/components/chat/shell/RightPaneHost', () => {
  return {
    ARTIFACT_RIGHT_PANE_CACHE_KEY: 'ui.chat.artifact_pane.width',
    ARTIFACT_RIGHT_PANE_DEFAULT_WIDTH: 280,
    ARTIFACT_RIGHT_PANE_MAX_WIDTH: 720,
    ARTIFACT_RIGHT_PANE_MIN_WIDTH: 255,
    PersistentRightPaneHost: ({
      children,
      maximized,
      open
    }: PropsWithChildren<{ maximized?: boolean; open?: boolean }>) => (
      <section
        data-testid="right-pane"
        data-open={String(Boolean(open))}
        data-maximized={String(Boolean(maximized))}
        hidden={!open}>
        {children}
      </section>
    )
  }
})

vi.mock('@renderer/components/chat/trace/TracePane', () => ({
  TracePane: ({ payload }: { payload: { topicId: string; traceId: string } | null }) =>
    payload ? <div data-testid="trace-pane" data-topic-id={payload.topicId} data-trace-id={payload.traceId} /> : null
}))

vi.mock('@renderer/components/SessionBrowserView', () => ({
  SessionBrowserView: ({ toolbarActions }: { toolbarActions?: ReactNode }) => <div>Session browser{toolbarActions}</div>
}))

vi.mock('../TopicBranchPanel', () => {
  topicBranchPanelModuleState.importCount += 1
  return {
    default: ({
      open,
      onLocateMessage,
      focusKey,
      layoutReady
    }: {
      open: boolean
      onLocateMessage?: (messageId: string) => void
      focusKey?: string | number
      layoutReady?: boolean
    }) => (
      <button
        type="button"
        data-open={String(open)}
        data-focus-key={focusKey}
        data-layout-ready={String(layoutReady)}
        data-testid="branch-pane"
        onClick={() => onLocateMessage?.('message-1')}>
        locate current branch message
      </button>
    )
  }
})

vi.mock('react-i18next', () => ({
  initReactI18next: {
    type: '3rdParty',
    init: vi.fn()
  },
  useTranslation: () => ({ t: (key: string) => key })
}))

describe('TopicRightPane', () => {
  beforeEach(() => {
    useCommandHandlerMock.mockClear()
    mockUsePreference.mockImplementation(defaultPreferenceImplementation)
    MockUsePreferenceUtils.setPreferenceValue('app.browser.auto_open_panel', true)
    vi.spyOn(window.api.ipcApi, 'on').mockImplementation((event, listener) => {
      if (event === 'browser.pane.open_requested') browserOpenListener = listener
      return vi.fn()
    })
    MockUsePreferenceUtils.setPreferenceValue('app.developer_mode.enabled', true)
    MockUsePreferenceUtils.setPreferenceValue('app.browser.agent_control.enabled', true)
  })

  it('hides the browser entry when conversation or global browser control is disabled', () => {
    const pane = (browserEnabled: boolean) => (
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Shortcuts browserEnabled={browserEnabled} />
      </TopicRightPane.Scope>
    )
    const view = render(pane(true))
    expect(screen.getByRole('button', { name: 'settings.browser.title' })).toBeVisible()
    view.rerender(pane(false))
    expect(screen.queryByRole('button', { name: 'settings.browser.title' })).not.toBeInTheDocument()
    view.rerender(pane(true))
    expect(screen.getByRole('button', { name: 'settings.browser.title' })).toBeVisible()
    MockUsePreferenceUtils.setPreferenceValue('app.browser.agent_control.enabled', false)
    view.rerender(pane(true))
    expect(screen.queryByRole('button', { name: 'settings.browser.title' })).not.toBeInTheDocument()
  })

  const triggerRightSidebarShortcut = () => {
    const handler = useCommandHandlerMock.mock.calls
      .filter(([command]) => command === 'topic.sidebar.toggle')
      .at(-1)?.[1] as (() => void) | undefined

    expect(handler).toBeDefined()
    handler?.()
  }

  it('opens the annotations pane by default from the right sidebar keyboard shortcut', async () => {
    render(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Shortcuts />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')

    act(triggerRightSidebarShortcut)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByText(/webview.annotation.current_session/)).toBeInTheDocument()
    expect(document.querySelector('[data-shell-tab-shortcut="annotations"] svg.lucide-notebook')).toBeInTheDocument()
    expect(screen.getByText('webview.annotation.empty_description')).toBeInTheDocument()
    const importButtons = screen
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-label')?.includes('webview.annotation.import_followups'))
    expect(importButtons).toHaveLength(1)

    act(triggerRightSidebarShortcut)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
  })

  it('opens the resource pane from the right sidebar keyboard shortcut when resources are available', () => {
    render(
      <TopicRightPane.Scope
        topicId="topic-a"
        resourcePane={{ node: <div data-testid="resource-list">Resources</div>, label: 'chat.topics.title' }}>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    act(triggerRightSidebarShortcut)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByTestId('resource-list')).toBeInTheDocument()
  })

  it('hides environmental presentation without discarding the annotations pane selection', async () => {
    const { rerender } = render(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    act(triggerRightSidebarShortcut)
    expect(screen.getByText(/webview.annotation.current_session/)).toBeInTheDocument()

    rerender(
      <TopicRightPane.Scope topicId="topic-a" present={false}>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')

    expect(screen.getByText(/webview.annotation.current_session/)).not.toBeVisible()

    rerender(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')

    expect(screen.getByText(/webview.annotation.current_session/)).toBeInTheDocument()
  })

  it('loads the trace pane with the container traceId only when the trace tab is selected', async () => {
    render(
      <TopicRightPane.Scope topicId="topic-a" traceId="trace-a">
        <TopicRightPane.Shortcuts />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    fireEvent.click(screen.getByRole('button', { name: 'webview.annotation.title' }))

    expect(document.querySelector('[data-shell-tab-shortcut="trace"]')).toBeInTheDocument()
    expect(screen.queryByTestId('trace-pane')).toBeNull()

    fireEvent.click(document.querySelector('[data-shell-tab-shortcut="trace"]') as HTMLElement)

    expect(await screen.findByTestId('trace-pane')).toHaveAttribute('data-topic-id', 'topic-a')
    expect(screen.getByTestId('trace-pane')).toHaveAttribute('data-trace-id', 'trace-a')
  })

  it('forwards branch-node locate requests without closing the shell', async () => {
    const onLocateMessage = vi.fn()

    render(
      <TopicRightPane.Scope topicId="topic-1" topicName="Topic">
        <TopicRightPane.Shortcuts />
        <OpenBranchPane />
        <TopicRightPane.Viewport onLocateMessage={onLocateMessage} />
      </TopicRightPane.Scope>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open branch pane programmatically' }))
    fireEvent.click(await screen.findByRole('button', { name: 'locate current branch message' }))

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')

    await waitFor(() => {
      expect(onLocateMessage).toHaveBeenCalledWith('message-1')
    })
  })

  it('hides the branch shortcut and toggles the notes pane from its shortcut', () => {
    render(
      <TopicRightPane.Scope topicId="topic-a" traceId="trace-a">
        <TopicRightPane.Shortcuts />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    fireEvent.click(screen.getByRole('button', { name: 'webview.annotation.title' }))

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')

    const openStateShortcut = screen.getByRole('button', { name: 'webview.annotation.title' })

    expect(screen.queryByRole('button', { name: 'chat.message.flow.title' })).not.toBeInTheDocument()

    fireEvent.click(openStateShortcut)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
  })

  it('switches to another pane entry without closing the docked pane', () => {
    render(
      <TopicRightPane.Scope topicId="topic-a" traceId="trace-a">
        <TopicRightPane.Shortcuts />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    fireEvent.click(screen.getByRole('button', { name: 'webview.annotation.title' }))
    fireEvent.click(document.querySelector('[data-shell-tab-shortcut="trace"]') as HTMLElement)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByTestId('shell-tab-title')).toHaveTextContent('trace.label')
    expect(screen.getByTestId('trace-pane')).toHaveAttribute('data-topic-id', 'topic-a')
    expect(screen.getByRole('button', { name: 'webview.annotation.title' })).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('[data-shell-tab-shortcut="trace"]')).toHaveAttribute('aria-pressed', 'true')
  })

  it('refreshes branch focus on tab return but keeps it stable during one visible period', async () => {
    const pane = (topicName: string) => (
      <TopicRightPane.Scope topicId="topic-a" topicName={topicName} traceId="trace-a">
        <TopicRightPane.Shortcuts />
        <OpenBranchPane />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )
    const view = render(pane('Initial title'))
    fireEvent.click(screen.getByRole('button', { name: 'Open branch pane programmatically' }))
    const branchPane = await screen.findByTestId('branch-pane')
    const firstFocusKey = branchPane.getAttribute('data-focus-key')
    expect(firstFocusKey).toBeTruthy()
    const layoutReady = branchPane.getAttribute('data-layout-ready')

    view.rerender(pane('Updated title'))
    expect(branchPane).toHaveAttribute('data-focus-key', firstFocusKey)
    expect(branchPane).toHaveAttribute('data-layout-ready', layoutReady)

    fireEvent.click(document.querySelector('[data-shell-tab-shortcut="trace"]') as HTMLElement)
    expect(branchPane).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Open branch pane programmatically' }))
    await waitFor(() => {
      expect(branchPane.getAttribute('data-focus-key')).not.toBe(firstFocusKey)
    })
    expect(screen.getByTestId('branch-pane')).toBe(branchPane)
    expect(branchPane).toBeVisible()

    const reopenedFocusKey = branchPane.getAttribute('data-focus-key')
    view.rerender(pane('Another title'))
    expect(branchPane).toHaveAttribute('data-focus-key', reopenedFocusKey)
  })

  it('keeps the resource count entry visible while docked open and lets it close the active resource view', () => {
    render(
      <TopicRightPane.Scope
        resourcePane={{ node: <div data-testid="resource-list">Resources</div>, label: 'chat.topics.title' }}>
        <ResourcePaneCountButton label="chat.topics.title" count={3} />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    const resourceEntry = screen.getByRole('button', { name: 'chat.topics.title 3' })

    fireEvent.click(resourceEntry)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByTestId('resource-list')).toBeInTheDocument()
    expect(screen.getByTestId('shell-tab-title')).toHaveTextContent('chat.topics.title')
    expect(resourceEntry).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(resourceEntry)

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
  })

  it('closes an unavailable resource pane without opening an unrelated capability', () => {
    const { rerender } = render(
      <TopicRightPane.Scope
        topicId="topic-a"
        resourcePane={{ node: <div data-testid="resource-list">Resources</div>, label: 'chat.topics.title' }}
        defaultOpen>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByTestId('resource-list')).toBeInTheDocument()

    rerender(
      <TopicRightPane.Scope topicId="topic-a" defaultOpen>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
    expect(screen.queryByTestId('resource-list')).toBeNull()
    expect(screen.queryByTestId('branch-pane')).toBeNull()
  })

  it('opens the resource pane on a locate reveal request', () => {
    const resourcePane = { node: <div data-testid="resource-list">Resources</div>, label: 'chat.topics.title' }
    const { rerender } = render(
      <TopicRightPane.Scope resourcePane={resourcePane}>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')

    rerender(
      <TopicRightPane.Scope
        resourcePane={resourcePane}
        revealRequest={{ itemId: 'topic-a', requestId: 1, clearFilters: true, clearQuery: true }}>
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )

    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByTestId('resource-list')).toBeInTheDocument()
  })

  it.each([true, false])('respects tool-driven browser opening (auto-open=%s)', (autoOpen) => {
    MockUsePreferenceUtils.mockPreferenceReturn('app.browser.auto_open_panel', autoOpen)
    render(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )
    act(() => browserOpenListener({ sessionId: 'topic-a', scope: 'topic' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', String(autoOpen))
    if (autoOpen) expect(screen.getByText('Session browser')).toBeVisible()
  })

  it.each([true, false])('ignores other sessions and non-topic requests (auto-open=%s)', (autoOpen) => {
    MockUsePreferenceUtils.mockPreferenceReturn('app.browser.auto_open_panel', autoOpen)
    render(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )
    for (const request of [
      { sessionId: 'topic-b', scope: 'topic' },
      { sessionId: 'topic-a', scope: 'agent' },
      { sessionId: 'topic-a' }
    ] as const) {
      act(() => browserOpenListener(request))
      expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
    }
  })

  it('preserves another selected pane with auto-open off and still allows the browser shortcut', async () => {
    MockUsePreferenceUtils.mockPreferenceReturn('app.browser.auto_open_panel', false)
    const user = userEvent.setup()
    render(
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Shortcuts browserEnabled />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )
    await user.click(screen.getByRole('button', { name: 'webview.annotation.title' }))
    act(() => browserOpenListener({ sessionId: 'topic-a', scope: 'topic' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByText(/webview.annotation.current_session/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'settings.browser.title' }))
    expect(screen.getByText('Session browser')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'common.maximize' }))
    expect(screen.getByRole('button', { name: 'common.minimize' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'navbar.hide_sidebar' }))
    expect(screen.queryByText('Session browser')).not.toBeVisible()
  })

  it('uses committed preference changes through the original IPC listener', async () => {
    const user = userEvent.setup()
    const pane = () => (
      <TopicRightPane.Scope topicId="topic-a">
        <TopicRightPane.Shortcuts browserEnabled />
        <TopicRightPane.Viewport />
      </TopicRightPane.Scope>
    )
    const view = render(pane())
    const listener = browserOpenListener
    act(() => listener({ sessionId: 'topic-a', scope: 'topic' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    MockUsePreferenceUtils.mockPreferenceReturn('app.browser.auto_open_panel', false)
    view.rerender(pane())
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    await user.click(screen.getByRole('button', { name: 'settings.browser.title' }))
    act(() => listener({ sessionId: 'topic-a', scope: 'topic' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
    MockUsePreferenceUtils.mockPreferenceReturn('app.browser.auto_open_panel', true)
    view.rerender(pane())
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
    act(() => listener({ sessionId: 'topic-a', scope: 'topic' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByText('Session browser')).toBeVisible()
  })
})

const annotationTopicId = 'topic-annotations'
const annotationMessageId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const annotationPartId = `${annotationMessageId}-part-0`

function existingAnnotation(): Annotation {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    topicId: annotationTopicId,
    messageId: annotationMessageId,
    role: 'assistant',
    partId: annotationPartId,
    kind: 'followup',
    start: 0,
    end: 6,
    exact: 'Review',
    prefix: '',
    suffix: ' this answer.',
    content: 'Why?',
    createdAt: '2026-11-21T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z'
  }
}

function renderAnnotationsWithPane(
  annotations: Annotation[],
  createTrigger = vi.fn().mockResolvedValue({ topicId: annotationTopicId }),
  deleteTrigger = vi.fn().mockResolvedValue(undefined)
) {
  MockUseDataApiUtils.mockQueryData('/topics/:topicId/annotations', annotations)
  mockUseMutation.mockImplementation((method: string, path: string) => {
    if (method === 'POST' && path === '/topics/:topicId/annotations') {
      return { trigger: createTrigger, isLoading: false, error: undefined }
    }
    if (method === 'DELETE' && path === '/annotations/:id') {
      return { trigger: deleteTrigger, isLoading: false, error: undefined }
    }
    return { trigger: vi.fn().mockResolvedValue({ success: true }), isLoading: false, error: undefined }
  })
  render(
    <TopicRightPane.Scope topicId={annotationTopicId}>
      <TopicRightPane.Shortcuts />
      <TopicRightPane.Viewport />
      <MessageAnnotationsProvider topicId={annotationTopicId}>
        <TextSelectionToolbar onCopy={vi.fn()} onQuote={vi.fn()} onSaveToNotes={vi.fn()} isSavingNote={false}>
          <article data-message-id={annotationMessageId} data-message-role="assistant">
            <p data-message-part-id={annotationPartId}>Review this answer.</p>
          </article>
        </TextSelectionToolbar>
      </MessageAnnotationsProvider>
    </TopicRightPane.Scope>
  )
  return createTrigger
}

async function selectMessageText() {
  const text = screen.getByText('Review this answer.').firstChild as Text
  fireEvent(text.parentElement!, new MouseEvent('pointerdown', { button: 0, bubbles: true }))
  const range = document.createRange()
  range.setStart(text, 0)
  range.setEnd(text, 6)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  fireEvent(document, new Event('selectionchange'))
  fireEvent(text.parentElement!, new MouseEvent('pointerup', { button: 0, bubbles: true }))
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

describe('annotation pane opening', () => {
  let highlightRegistry: Map<string, unknown>

  beforeEach(() => {
    highlightRegistry = new Map<string, unknown>()
    Object.defineProperty(globalThis, 'CSS', { configurable: true, value: { highlights: highlightRegistry } })
    Object.defineProperty(globalThis, 'Highlight', { configurable: true, value: class Highlight {} })
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(100, 100, 80, 20)
    })
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [new DOMRect(100, 100, 80, 20)]
    })
    window.getSelection()?.removeAllRanges()
  })

  afterEach(() => {
    mockUseQuery.mockImplementation(defaultUseQueryImplementation)
    mockUseMutation.mockImplementation(defaultUseMutationImplementation)
    delete (globalThis as { CSS?: unknown }).CSS
    delete (globalThis as { Highlight?: unknown }).Highlight
    window.getSelection()?.removeAllRanges()
  })

  it('creates an underline from selected text without opening the annotations pane', async () => {
    const createTrigger = renderAnnotationsWithPane([])

    await selectMessageText()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'webview.annotation.underline' }))

    await waitFor(() =>
      expect(createTrigger).toHaveBeenCalledWith({
        params: { topicId: annotationTopicId },
        body: expect.objectContaining({ kind: 'underline', exact: 'Review', content: null })
      })
    )
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
  })

  it.each(['thought', 'followup'] as const)(
    'saves a %s from selected text without opening the annotations pane',
    async (kind) => {
      const createTrigger = renderAnnotationsWithPane([])
      const user = userEvent.setup()

      await selectMessageText()
      await user.click(await screen.findByRole('button', { name: `webview.annotation.${kind}` }))
      const editor = await screen.findByRole('dialog', { name: `webview.annotation.${kind}` })
      expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')

      await user.type(screen.getByRole('textbox'), 'A note')
      await user.click(screen.getByRole('button', { name: 'webview.annotation.save' }))

      await waitFor(() =>
        expect(createTrigger).toHaveBeenCalledWith({
          params: { topicId: annotationTopicId },
          body: expect.objectContaining({ kind, content: 'A note', exact: 'Review' })
        })
      )
      await waitFor(() => expect(editor).not.toBeInTheDocument())
      expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
    }
  )

  it('opens the annotations pane and selects the annotation when clicking existing highlighted text', async () => {
    renderAnnotationsWithPane([existingAnnotation()])

    await waitFor(() => expect(highlightRegistry.has('chat-annotation-followup')).toBe(true))
    fireEvent.click(screen.getByText('Review this answer.'), { clientX: 120, clientY: 110 })

    expect(await screen.findByRole('dialog', { name: 'webview.annotation.followup' })).toBeInTheDocument()
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByRole('button', { name: /Review/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('textbox')).toHaveValue('Why?')
  })

  it('ignores clicks on an existing underline', async () => {
    renderAnnotationsWithPane([{ ...existingAnnotation(), kind: 'underline', content: null }])

    await waitFor(() => expect(highlightRegistry.has('chat-annotation-underline')).toBe(true))
    fireEvent.click(screen.getByText('Review this answer.'), { clientX: 120, clientY: 110 })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'false')
  })

  it('offers a delete button only for the annotation selected in the pane list and deletes it', async () => {
    const deleteTrigger = vi.fn().mockResolvedValue(undefined)
    renderAnnotationsWithPane([existingAnnotation()], undefined, deleteTrigger)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'webview.annotation.title' }))
    expect(screen.getByTestId('right-pane')).toHaveAttribute('data-open', 'true')
    expect(screen.getByRole('button', { name: /Review/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'webview.annotation.delete' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Review/ }))
    expect(screen.getByRole('button', { name: /Review/ })).toHaveAttribute('aria-current', 'true')
    const remove = await screen.findByRole('button', { name: 'webview.annotation.delete' })

    await user.click(remove)

    await waitFor(() => expect(deleteTrigger).toHaveBeenCalledWith({ params: { id: existingAnnotation().id } }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'webview.annotation.delete' })).not.toBeInTheDocument()
    )
    expect(screen.getByRole('button', { name: /Review/ })).not.toHaveAttribute('aria-current')
    expect(mockUseMutation).toHaveBeenCalledWith(
      'DELETE',
      '/annotations/:id',
      expect.objectContaining({ refresh: expect.any(Function) })
    )
  })
})
