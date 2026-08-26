// Flow grouping: classify chat nodes as activity rows (Think + tool-call) and
// fold maximal consecutive runs into one content group. Pure — no React, no
// view state — so ChatView can derive the flow and a unit spec can exercise it
// directly.

import type { ChatNodeStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { GroupFoldState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNode } from '../contract/chat-nodes.ts'
import { isSettledTool } from '../contract/chat-nodes.ts'

export type { GroupFoldState }

/** One ordered chat-flow entry: a single node, or a folded run of work rows. */
export type FlowEntry =
  | { kind: 'node'; key: string }
  | { kind: 'group'; keys: string[]; count: number; state: GroupFoldState; turn?: number }

/**
 * Whether a chat node is a foldable "work" row — everything that renders as
 * part of the agent's process and should collapse behind the turn's single
 * work group: tool calls, working/Think assistant-steps, injected context,
 * automatic compaction markers, and retry chains. Boundary rows stay visible:
 * user and steering messages, manual commands, the turn footer, terminal
 * failure notices, and the turn's closing answer (excluded separately by
 * collectClosingKeys). A streaming assistant-step (live tail) stays visible.
 */
export function isActivityNode(node: ChatNode): boolean {
  switch (node.kind) {
    case 'tool-call':
    case 'context':
    case 'compaction':
    case 'model-retry':
    case 'unknown':
      return true
    case 'assistant-step': {
      const data = node.data
      if (data.status === 'running') return false
      // A working step executes tools: DSH emits [reasoning, text, tool-call]
      // per working step. Fold it with the surrounding rows so the finished
      // turn collapses to one group and the final answer stands out.
      if (data.blocks.some(block => block.kind === 'tool-call')) return true
      // Any reasoning content is process (a Think row), including a think step
      // that narrates alongside its reasoning ([reasoning, text] with no tool).
      // Treated as a group member; the turn's closing answer is excluded later
      // by collectClosingKeys regardless of how it is shaped.
      return data.blocks.some(block => block.kind === 'reasoning')
    }
    default:
      return false
  }
}

/** Turn number a chat node lives in, read off its engine location. */
function nodeTurn(node: ChatNode): number | undefined {
  const location = node.location
  return location.kind === 'turn' || location.kind === 'step' ? location.turn.turn : undefined
}

/**
 * Fold-behavior contribution: the classification semantics that decide which
 * chat nodes are "activity rows" (Think + tool-call) and how a folded run is
 * counted/aggregated. ChatView accepts one of these through its inject face
 * so the fold behavior can be supplied (or replaced) by a plugin; the default
 * below is the built-in semantics.
 */
export interface FoldActivityContribution {
  /** Whether a node is a foldable work row (may join the turn's work group). */
  isActivity(node: ChatNode): boolean
  /** Number of rows an activity node contributes to its group. */
  rowCount(node: ChatNode): number
  /** Aggregate run state of one activity node. */
  state(node: ChatNode): GroupFoldState
}

/** Built-in fold classification (Think/reasoning + tool-call; reasoning-only too). */
export const DEFAULT_FOLD_CONTRIBUTION: FoldActivityContribution = {
  isActivity: isActivityNode,
  rowCount: activityRowCount,
  state: activityState,
}

/** Number of rows an activity node contributes to its group. */
export function activityRowCount(node: ChatNode): number {
  if (node.kind === 'tool-call') return 1
  if (node.kind === 'assistant-step') {
    return node.data.blocks.filter(block => block.kind === 'reasoning').length
  }
  return 0
}

/** Aggregate run state of one activity node. */
export function activityState(node: ChatNode): GroupFoldState {
  if (node.kind === 'tool-call') {
    const block = node.data.root
    if (!isSettledTool(block)) return 'running'
    if (block.error?.code === 'interrupted') return 'stopped'
    return block.isError ? 'error' : 'ok'
  }
  if (node.kind === 'assistant-step') {
    return node.data.status === 'interrupted' ? 'stopped' : 'ok'
  }
  return 'ok'
}

/** Severity order for combining member states (error leads, then stopped). */
const STATE_SEVERITY: Record<GroupFoldState, number> = { ok: 0, running: 1, stopped: 2, error: 3 }

/** Combine two candidate run states into the more severe one. */
export function worseState(a: GroupFoldState, b: GroupFoldState): GroupFoldState {
  return STATE_SEVERITY[a] >= STATE_SEVERITY[b] ? a : b
}

/**
 * Collect the node keys holding a turn's closing answer — the last finalized
 * content-bearing assistant the turn-tail points to. This is the user-visible
 * result (the final answer prose), which the fold must never swallow.
 *
 * The step is kept visible *regardless of how it is shaped*: DSH emits the
 * closing answer in the same assistant-step as a summarizing Think (reasoning)
 * block ([reasoning, text]), so gating on "pure content only" would fold the
 * final answer away with its narration. Intermediate Think/narration and
 * tool-bearing rows still fold; only the closing finalNode is forced out.
 */
export function collectClosingKeys(
  order: readonly string[],
  nodeStore: ChatNodeStore,
): ReadonlySet<string> {
  const keys = new Set<string>()
  for (const key of order) {
    const node = nodeStore.get(key) as ChatNode | undefined
    if (node?.kind !== 'turn-tail' || node.data.closing === null) continue
    const closingSeq = node.data.closing.finalNode.seq
    for (const candidate of order) {
      const candidateNode = nodeStore.get(candidate) as ChatNode | undefined
      if (candidateNode?.kind !== 'assistant-step' || candidateNode.data.finalNode?.seq !== closingSeq) continue
      keys.add(candidate)
    }
  }
  return keys
}

/** Fold the work rows preceding each turn's closing answer into one group;
 *  boundary rows (user/steering, turn footer, failure notices, closing answer)
 *  stay individual nodes. */
export function buildFlow(
  order: readonly string[],
  nodeStore: ChatNodeStore,
  contribution: FoldActivityContribution = DEFAULT_FOLD_CONTRIBUTION,
  closingKeys: ReadonlySet<string> = EMPTY_CLOSING_KEYS,
): FlowEntry[] {
  const entries: FlowEntry[] = []
  let group: { keys: string[]; count: number; state: GroupFoldState; turn?: number } | null = null
  const flush = () => {
    if (group !== null) {
      entries.push({ kind: 'group', ...group })
      group = null
    }
  }
  for (const key of order) {
    const raw = nodeStore.get(key)
    const node = raw as ChatNode | undefined
    // Only a non-closing work node joins a group. Everything else — the turn's
    // closing answer (kept visible regardless of shape), boundary rows (user,
    // steering, turn footer, failure notices), and undefined nodes — is a
    // standalone node, so the result stays outside the collapsed process.
    if (node !== undefined && !closingKeys.has(key) && contribution.isActivity(node)) {
      if (group === null) group = { keys: [], count: 0, state: 'ok' }
      group.keys.push(key)
      group.count += contribution.rowCount(node)
      group.state = worseState(group.state, contribution.state(node))
      // Capture the owning turn (for the work-duration header) from the first
      // member whose engine location resolves a turn number.
      if (group.turn === undefined) {
        const turn = nodeTurn(node)
        if (turn !== undefined) group.turn = turn
      }
    } else {
      flush()
      entries.push({ kind: 'node', key })
    }
  }
  flush()
  return entries
}

/** Shared immutable empty set (avoids allocating per call when nothing is closing). */
const EMPTY_CLOSING_KEYS: ReadonlySet<string> = new Set()
