// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SessionListState, type WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { FoldRowsRow } from '../src/client/settings/FoldRowsRow.tsx'
import type { FoldRowsRowProps } from '../src/client/settings/FoldRowsRow.tsx'
import { ComposerSubmissionPolicy } from '../src/client/input/submission-policy.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function emptySessions() {
  return bindSnapshotSelector(createSnapshotStore<SessionListState>({
    ids: [], byId: {}, current: undefined, phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined,
  }))
}

function emptyWorkspaces() {
  return bindSnapshotSelector(createSnapshotStore<WorkspaceListState>({
    items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  }))
}

function mount(locked = false) {
  const policy = new ComposerSubmissionPolicy()
  const setFoldRows = vi.fn((active: boolean) => { policy.setFoldRows(active) })
  const lockStore = createSnapshotStore(locked)
  const props: FoldRowsRowProps = {
    useSessions: emptySessions(),
    useWorkspaces: emptyWorkspaces(),
    useFoldRows: bindSnapshotSelector(policy.foldRows),
    useLocked: bindSnapshotSelector(lockStore),
    setFoldRows,
    t: makeTranslate(en),
  }
  render(<FoldRowsRow {...props} />)
  return { policy, setFoldRows, lockStore }
}

describe('FoldRowsRow', () => {
  it('renders the title/description and defaults to Off', () => {
    mount()
    expect(screen.getByText('Fold thinking & tool rows')).toBeDefined()
    expect(screen.getByText('Fold every work row before the result into one group, leaving the result and one header')).toBeDefined()
    const toggle = screen.getByRole('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Off')).toBeDefined()
  })

  it('toggles on and follows later preference changes', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('switch'))
    expect(b.setFoldRows).toHaveBeenCalledWith(true)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('On')).toBeDefined()

    act(() => { b.policy.setFoldRows(false) })
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Off')).toBeDefined()
  })

  it('renders a disabled (non-toggleable) switch while an enhanced fold holds the base on', () => {
    const b = mount(true)
    const toggle = screen.getByRole('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    // A locked toggle must not fire an "off" write.
    fireEvent.click(toggle)
    expect(b.setFoldRows).not.toHaveBeenCalled()
  })
})
