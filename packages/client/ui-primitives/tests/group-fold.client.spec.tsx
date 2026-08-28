// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { GroupFold } from '@deepseek-ai/dsh-client-ui-primitives'

afterEach(cleanup)

function FoldIcon() {
  return <span data-testid="group-icon">◆</span>
}

describe('GroupFold', () => {
  it('passes children through untouched when unfolded', () => {
    const { container } = render(
      <GroupFold folded={false} icon={<FoldIcon />} title="3 项操作" state="ok">
        <div>member-a</div>
        <div>member-b</div>
      </GroupFold>,
    )
    expect(container.querySelector('[data-disclosure-row]')).toBeNull()
    expect(screen.getByText('member-a')).toBeTruthy()
    expect(screen.getByText('member-b')).toBeTruthy()
  })

  it('collapses the group by default and expands on a single click', () => {
    render(
      <GroupFold folded icon={<FoldIcon />} title="3 项操作" state="ok">
        <div>member-a</div>
      </GroupFold>,
    )
    expect(screen.getByText('3 项操作')).toBeTruthy()
    const header = screen.getByText('3 项操作').closest('[data-disclosure-row]') as HTMLElement
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('member-a')).toBeNull()

    fireEvent.click(header)
    expect(screen.getByText('member-a')).toBeTruthy()
    expect(header.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(header)
    expect(screen.queryByText('member-a')).toBeNull()
    expect(header.getAttribute('aria-expanded')).toBe('false')
  })

  it('surfaces an aggregate error state as a leading dot plus status label', () => {
    const { container } = render(
      <GroupFold folded icon={<FoldIcon />} title="1 项操作" state="error" statusLabel="Failed">
        <div>member</div>
      </GroupFold>,
    )
    expect(container.querySelector('[data-state="error"]')).not.toBeNull()
    expect(container.querySelector('[data-state="error"] [aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText('Failed')).toBeTruthy()
  })
})
