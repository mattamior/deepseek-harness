// @vitest-environment jsdom
// Pure flow-grouping: classify activity rows and fold consecutive runs into
// one content group. No React — exercises buildFlow/isActivityNode/state
// directly against minimal node fixtures.
import { describe, expect, it } from 'vitest'
import type { ChatNodeStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { GroupFoldState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNode } from '../src/client/contract/chat-nodes.ts'
import {
  activityRowCount, activityState, buildFlow, collectClosingKeys, isActivityNode, worseState,
} from '../src/client/chat/flow-grouping.ts'

function toolNode(key: string, root: unknown): ChatNode {
  return {
    key, kind: 'tool-call', id: key, target: 'chat', data: { root }, anchorSeq: 0,
    location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function assistantNode(key: string, blocks: unknown[], status: 'settled' | 'running' | 'interrupted' = 'settled', finalSeq?: number): ChatNode {
  return {
    key, kind: 'assistant-step', id: key, target: 'chat',
    data: {
      status, turn: 1, step: 1, blocks, time: 1_000,
      ...finalSeq === undefined ? {} : { finalNode: { kind: 'assistant', seq: finalSeq, messageId: key, blocks, time: 1_000, turn: 1, step: 1 } },
    },
    anchorSeq: 0, location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function turnTailNode(key: string, closingSeq: number): ChatNode {
  return {
    key, kind: 'turn-tail', id: key, target: 'chat',
    data: { turn: 1, seq: 0, time: 1_000, closing: { status: 'settled', turn: 1, step: 1, blocks: [], time: 1_000, finalNode: { kind: 'assistant', seq: closingSeq, messageId: key, blocks: [], time: 1_000, turn: 1, step: 1 } }, branchUnavailable: false },
    anchorSeq: 0, location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function userNode(key: string): ChatNode {
  return { key, kind: 'user', id: key, target: 'chat', data: {} as never, anchorSeq: 0, location: {} as never, visibility: 'visible' } as unknown as ChatNode
}

/** A non-assistant/tool work row (context injection, compaction, retry, …). */
function workNode(key: string, kind: ChatNode['kind']): ChatNode {
  return { key, kind, id: key, target: 'chat', data: {} as never, anchorSeq: 0, location: {} as never, visibility: 'visible' } as unknown as ChatNode
}

const runningCall = (callId: string) => ({ callId, name: 'bash', argsRaw: '{"command":"ls"}' })
const okResult = (callId: string) => ({ kind: 'tool-result', callId, call: { name: 'bash', argsRaw: '' }, isError: false })
const errorResult = (callId: string) => ({ kind: 'tool-result', callId, call: { name: 'bash', argsRaw: '' }, isError: true })
const stoppedResult = (callId: string) => ({ kind: 'tool-result', callId, call: { name: 'bash', argsRaw: '' }, isError: false, error: { code: 'interrupted' } })

function store(nodes: readonly ChatNode[]): ChatNodeStore {
  const byKey = new Map<string, ChatNode>(nodes.map(node => [node.key, node]))
  return { get: (key: string) => byKey.get(key), values: () => nodes }
}

describe('isActivityNode', () => {
  it('classifies a tool-call node as activity', () => {
    expect(isActivityNode(toolNode('a', runningCall('a')))).toBe(true)
  })

  it('classifies a settled reasoning-only assistant-step as activity', () => {
    expect(isActivityNode(assistantNode('r', [{ kind: 'reasoning', text: 'think' }]))).toBe(true)
  })

  it('folds a working step that executes tools, even with narration text', () => {
    expect(isActivityNode(assistantNode('w', [
      { kind: 'reasoning', text: 'think' }, { kind: 'text', text: '开始。' }, { kind: 'tool-call', callId: 'a', name: 'bash', argsRaw: '' },
    ]))).toBe(true)
    expect(isActivityNode(assistantNode('w2', [{ kind: 'text', text: '开始。' }, { kind: 'tool-call', callId: 'a', name: 'bash', argsRaw: '' }]))).toBe(true)
  })

  it('fold a think step that narrates alongside its reasoning (no tool)', () => {
    expect(isActivityNode(assistantNode('t', [
      { kind: 'reasoning', text: '想一想' }, { kind: 'text', text: '我先看下。' },
    ]))).toBe(true)
  })

  it('leaves a pure content step (the final answer) outside the group', () => {
    expect(isActivityNode(assistantNode('a', [{ kind: 'text', text: '结果' }]))).toBe(false)
    // A node with only content (no reasoning/tool) is not process.
    expect(isActivityNode(assistantNode('b', [{ kind: 'text', text: '结果' }, { kind: 'image', url: 'x' }]))).toBe(false)
  })

  it('rejects a streaming assistant-step so the live tail stays visible', () => {
    expect(isActivityNode(assistantNode('s', [{ kind: 'reasoning', text: 'think' }], 'running'))).toBe(false)
  })

  it('rejects non-activity node kinds (user rows)', () => {
    expect(isActivityNode(userNode('u'))).toBe(false)
  })

  it('classifies context, compaction, retry and unknown rows as foldable work', () => {
    for (const kind of ['context', 'compaction', 'model-retry', 'unknown'] as const) {
      expect(isActivityNode(workNode(kind, kind))).toBe(true)
    }
  })

  it('rejects an assistant-step with no reasoning rows', () => {
    expect(isActivityNode(assistantNode('e', []))).toBe(false)
  })
})

describe('activityRowCount', () => {
  it('counts a tool call as one row and a reasoning step by its reasoning blocks', () => {
    expect(activityRowCount(toolNode('a', okResult('a')))).toBe(1)
    expect(activityRowCount(assistantNode('r', [{ kind: 'reasoning', text: '1' }, { kind: 'reasoning', text: '2' }]))).toBe(2)
  })
})

describe('activityState', () => {
  it('derives running from an in-flight tool call', () => {
    expect(activityState(toolNode('a', runningCall('a')))).toBe('running')
  })
  it('derives ok/error/stopped from a settled tool result', () => {
    expect(activityState(toolNode('a', okResult('a')))).toBe('ok')
    expect(activityState(toolNode('a', errorResult('a')))).toBe('error')
    expect(activityState(toolNode('a', stoppedResult('a')))).toBe('stopped')
  })
  it('derives stopped from an interrupted reasoning step', () => {
    expect(activityState(assistantNode('r', [{ kind: 'reasoning', text: 'x' }], 'interrupted'))).toBe('stopped')
  })
})

describe('worseState', () => {
  it('escalates toward error > stopped > running > ok', () => {
    expect(worseState('ok', 'running')).toBe('running')
    expect(worseState('running', 'stopped')).toBe('stopped')
    expect(worseState('stopped', 'error')).toBe('error')
    expect(worseState('error', 'ok')).toBe('error')
  })
})

describe('buildFlow', () => {
  it('folds consecutive activity nodes into one group with a summed count', () => {
    const nodes = [
      toolNode('a', okResult('a')),
      assistantNode('r', [{ kind: 'reasoning', text: 'think' }]),
      toolNode('b', okResult('b')),
    ]
    const flow = buildFlow(['a', 'r', 'b'], store(nodes))
    expect(flow).toEqual([{ kind: 'group', keys: ['a', 'r', 'b'], count: 3, state: 'ok' }])
  })

  it('keeps a user row (or any prose node) outside the group', () => {
    const nodes = [toolNode('a', okResult('a')), assistantNode('t', [{ kind: 'text', text: 'hi' }]), toolNode('b', okResult('b'))]
    const flow = buildFlow(['a', 't', 'b'], store(nodes))
    expect(flow).toEqual([
      { kind: 'group', keys: ['a'], count: 1, state: 'ok' },
      { kind: 'node', key: 't' },
      { kind: 'group', keys: ['b'], count: 1, state: 'ok' },
    ])
  })

  it('splits a run around a non-activity node and surfaces an in-flight state', () => {
    const nodes = [toolNode('a', runningCall('a')), assistantNode('s', [{ kind: 'reasoning', text: 'live' }], 'running'), toolNode('b', okResult('b'))]
    const flow = buildFlow(['a', 's', 'b'], store(nodes))
    // 'a' groups alone (running OK), the streaming step stays a single node,
    // then 'b' starts a fresh group.
    expect(flow).toEqual([
      { kind: 'group', keys: ['a'], count: 1, state: 'running' },
      { kind: 'node', key: 's' },
      { kind: 'group', keys: ['b'], count: 1, state: 'ok' },
    ])
  })

  it('carries the most severe state across a group', () => {
    const nodes = [toolNode('a', okResult('a')), toolNode('b', errorResult('b'))]
    const flow = buildFlow(['a', 'b'], store(nodes))
    const state = (flow[0] as { state: GroupFoldState }).state
    expect(state).toBe('error')
  })

  it('folds injected-context rows into the same single work group', () => {
    const nodes = [
      workNode('ctx', 'context'),
      toolNode('a', okResult('a')),
      assistantNode('r', [{ kind: 'reasoning', text: 'think' }]),
    ]
    const flow = buildFlow(['ctx', 'a', 'r'], store(nodes))
    // One group; context contributes no count but joins the run.
    expect(flow).toEqual([{ kind: 'group', keys: ['ctx', 'a', 'r'], count: 2, state: 'ok' }])
  })

  it('keeps the closing answer, user row and turn footer outside the single group', () => {
    const nodes = [
      workNode('ctx', 'context'),
      toolNode('a', okResult('a')),
      assistantNode('answer', [{ kind: 'text', text: '结果' }], 'settled', 42),
      turnTailNode('tail', 42),
    ]
    const closing = collectClosingKeys(['ctx', 'a', 'answer', 'tail'], store(nodes))
    const flow = buildFlow(['ctx', 'a', 'answer', 'tail'], store(nodes), undefined, closing)
    expect(flow).toEqual([
      { kind: 'group', keys: ['ctx', 'a'], count: 1, state: 'ok' },
      { kind: 'node', key: 'answer' },
      { kind: 'node', key: 'tail' },
    ])
  })

  it('captures the owning turn from a member location', () => {
    const node = { ...toolNode('a', okResult('a')), location: { kind: 'turn', turn: { turn: 3 } } }
    const flow = buildFlow(['a'], store([node as unknown as ChatNode]))
    expect(flow).toEqual([{ kind: 'group', keys: ['a'], count: 1, state: 'ok', turn: 3 }])
  })
})

describe('collectClosingKeys', () => {
  it('finds the assistant-step whose finalNode matches a turn-tail closing seq', () => {
    const nodes = [
      toolNode('a', okResult('a')),
      assistantNode('answer', [{ kind: 'text', text: '结果' }], 'settled', 42),
      turnTailNode('tail', 42),
    ]
    expect(collectClosingKeys(['a', 'answer', 'tail'], store(nodes))).toEqual(new Set(['answer']))
  })

  it('ignores a turn-tail with no closing and unmatched seqs', () => {
    const nodes = [assistantNode('answer', [{ kind: 'text', text: '结果' }], 'settled', 42), turnTailNode('tail', 99)]
    expect(collectClosingKeys(['answer', 'tail'], store(nodes))).toEqual(new Set())
  })
})

describe('buildFlow closing-answer handling', () => {
  it('keeps a pure-content closing answer out of the group so the result stays visible', () => {
    const nodes = [
      toolNode('a', okResult('a')),
      assistantNode('answer', [{ kind: 'text', text: '完成。' }], 'settled', 42),
      turnTailNode('tail', 42),
    ]
    const closing = collectClosingKeys(['a', 'answer', 'tail'], store(nodes))
    const flow = buildFlow(['a', 'answer', 'tail'], store(nodes), undefined, closing)
    expect(flow).toEqual([
      { kind: 'group', keys: ['a'], count: 1, state: 'ok' },
      { kind: 'node', key: 'answer' },
      { kind: 'node', key: 'tail' },
    ])
  })

  it('keeps a closing answer visible even when its step carries a Think (reasoning) block', () => {
    // DSH emits the final answer in the same assistant-step as a summarizing
    // Think ([reasoning, text]); the result must stay visible, not fold with
    // the surrounding tool rows — the fold must never swallow the answer.
    const thinkNode = assistantNode('think', [{ kind: 'reasoning', text: '分析' }, { kind: 'text', text: '完成。' }], 'settled', 42)
    const nodes = [
      toolNode('a', okResult('a')),
      thinkNode,
      turnTailNode('tail', 42),
    ]
    expect(isActivityNode(thinkNode)).toBe(true)
    const closing = collectClosingKeys(['a', 'think', 'tail'], store(nodes))
    expect(closing).toEqual(new Set(['think']))
    const flow = buildFlow(['a', 'think', 'tail'], store(nodes), undefined, closing)
    expect(flow).toEqual([
      { kind: 'group', keys: ['a'], count: 1, state: 'ok' },
      { kind: 'node', key: 'think' },
      { kind: 'node', key: 'tail' },
    ])
  })
})
