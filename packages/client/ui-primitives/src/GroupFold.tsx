// GroupFold: wraps a run of consecutive activity rows (Reasoning/Think +
// tool-call rows) behind one collapsible header. Built on the shared
// DisclosureRow chrome, so the head carries button role, aria-expanded and
// Enter/Space toggling for free. When `folded` is false it renders children
// untouched (the default, so the feature is a no-op until enabled); when true
// it draws a collapsed-by-default header (leading state dot / activity icon +
// a count label) whose expansion reveals the member rows in order. The member
// rows remain individually collapsed disclosures, so the group is one extra
// level above their own summary→detail toggle.

import { useState, type ReactNode } from 'react'
import { DisclosureRow } from './DisclosureRow.tsx'
import { StateDot } from './StateDot.tsx'
import css from './GroupFold.module.css'

/** Aggregate run-state of a folded group, surfaced through the header. */
export type GroupFoldState = 'ok' | 'running' | 'error' | 'stopped'

export interface GroupFoldProps {
  /** Whether group folding is active. False ⇒ children render untouched. */
  folded: boolean
  /** Leading 16px activity icon for the collapsed group header. */
  icon: ReactNode
  /** Collapsed header text (typically the localized member-count label). */
  title: string
  /** Aggregate run-state of the member rows, surfaced as a leading state dot. */
  state?: GroupFoldState | undefined
  /** Visually-hidden run-state text for assistive tech (StateDot is aria-hidden). */
  statusLabel?: string | undefined
  /** The member rows, in flow order. */
  children: ReactNode
}

/** Leading-slot state substitution: the activity icon yields to the state
 *  semantic (error red / stopped amber halo; running keeps the icon with the
 *  row sweep carrying the in-flight signal), mirroring ToolRow. */
function leadingFor(state: GroupFoldState, icon: ReactNode): ReactNode {
  switch (state) {
    case 'error': return <StateDot state="error" />
    case 'stopped': return <StateDot state="warning" />
    default: return icon
  }
}

/**
 * Render one (optionally folded) activity group.
 * @param props - control, header content, aggregate state and member rows.
 * @returns the group header + members, or the members untouched when unf
 * folded.
 */
export function GroupFold({
  folded, icon, title, state = 'ok', statusLabel, children,
}: GroupFoldProps) {
  const [expanded, setExpanded] = useState(false)
  // Unfolded: pure passthrough — no wrapper, no local state, no DOM change.
  if (!folded) return <>{children}</>
  return (
    <div className={css.root} data-state={state}>
      {state !== 'ok' && statusLabel !== undefined && (
        <span className={css.visuallyHidden}>{statusLabel}</span>
      )}
      <DisclosureRow
        rowClassName={css.row}
        leadingClassName={css.leading}
        titleClassName={css.title}
        chevronClassName={css.chevron}
        icon={leadingFor(state, icon)}
        title={title}
        open={expanded}
        expandable
        expandOnRowClick
        onToggle={() => { setExpanded(value => !value) }}
      >
        <div className={css.content}>{children}</div>
      </DisclosureRow>
    </div>
  )
}
