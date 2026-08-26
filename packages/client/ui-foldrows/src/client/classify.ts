/**
 * Self-contained fold classification. Mirrors the conversation plugin's
 * built-in semantics (a working step or reasoning-only step is "process",
 * a pure-content/result step is not), but inlines the judgement so this
 * package needs no runtime import from the conversation bundle — only the
 * `ChatNode` type. Keeping the semantics here means the plugin truly owns the
 * behavior and can be published/adjusted independently.
 */
import type { GroupFoldState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-conversation/client'

/** A tool block carries its final result when it has a settled `kind`. */
function isSettledTool(block: ToolCallBlock): block is Extract<ToolCallBlock, { kind: 'tool-result' }> {
  return 'kind' in block
}

/** Whether a node renders only process rows (Think/reasoning + tool-call). */
export function isActivityNode(node: ChatNode): boolean {
  switch (node.kind) {
    case 'tool-call':
      return true
    case 'assistant-step': {
      const data = node.data
      if (data.status === 'running') return false
      // A working step executes tools: DSH emits [reasoning, text, tool-call].
      if (data.blocks.some(block => block.kind === 'tool-call')) return true
      // Any reasoning content is process (a Think row), including a think step
      // that narrates alongside its reasoning. The turn's closing answer is
      // excluded from folding by the conversation's buildFlow.
      return data.blocks.some(block => block.kind === 'reasoning')
    }
    default:
      return false
  }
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
