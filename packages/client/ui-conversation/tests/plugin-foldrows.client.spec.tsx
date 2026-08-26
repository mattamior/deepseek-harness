// @vitest-environment jsdom
// Fold-rows plugin unit: mounting `apply` (a self-contained plugin) must own
// the fold preference — publish the `foldRowsBehavior` optional service the
// conversation ChatView consumes, and register its own Settings row. Also
// proves the seam end-to-end: the service's contribution actually folds a
// working step + tool run into one group and leaves the final answer outside.
import { describe, expect, it } from 'vitest'
import { SlotTestRuntime, stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { ChatNodeStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatNode } from '../src/client/contract/chat-nodes.ts'
import type { FoldRowsBehavior } from '../src/client/contract/slots.ts'
import { apply, inject } from '../src/client/plugin-foldrows/index.ts'
import { buildFlow } from '../src/client/chat/flow-grouping.ts'

function toolNode(key: string, root: unknown): ChatNode {
  return {
    key, kind: 'tool-call', id: key, target: 'chat', data: { root }, anchorSeq: 0,
    location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function userNode(key: string): ChatNode {
  return { key, kind: 'user', id: key, target: 'chat', data: {} as never, anchorSeq: 0, location: {} as never, visibility: 'visible' } as unknown as ChatNode
}

function assistantNode(key: string, blocks: unknown[], status: 'settled' | 'running' | 'interrupted' = 'settled'): ChatNode {
  return {
    key, kind: 'assistant-step', id: key, target: 'chat',
    data: { status, turn: 1, step: 1, blocks, time: 1_000 },
    anchorSeq: 0, location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function store(nodes: readonly ChatNode[]): ChatNodeStore {
  const byKey = new Map<string, ChatNode>(nodes.map(node => [node.key, node]))
  return { get: (key: string) => byKey.get(key), values: () => nodes }
}

async function bench() {
  const runtime = await SlotTestRuntime.create()
  runtime.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.provide('locale', locale)
  runtime.slots.installLocale(locale)
  // The Settings row lands on the root general-items ledger.
  await runtime.root.declare({
    'settings.general.item': { kind: 'list', scope: 'root' },
  }, (_p: { renderSlot?: unknown }) => null)
  await runtime.mount({ inject: [...inject], apply })
  return { runtime }
}

describe('fold-rows plugin unit', () => {
  it('provides the foldRowsBehavior optional service', async () => {
    const { runtime } = await bench()
    const behavior = runtime.ctx.get('foldRowsBehavior')
    expect(behavior).toBeDefined()
    expect(behavior?.store).toBeDefined()
    expect(behavior?.contribution).toBeDefined()
    // Default preference is OFF, and the store flips live.
    expect(behavior?.store.getSnapshot()).toBe(false)
    behavior?.store.set(true)
    expect(behavior?.store.getSnapshot()).toBe(true)
    await runtime.dispose()
  })

  it('registers its own Settings row on settings.general.item', async () => {
    const { runtime } = await bench()
    const entries = runtime.slots.entries('settings.general.item')
    expect(entries.map(e => e.options.id)).toContain('fold-rows-plugin')
    await runtime.dispose()
  })

  it('consumed by the seam: contribution folds process, leaves the result standalone', async () => {
    const { runtime } = await bench()
    const behavior = runtime.ctx.get('foldRowsBehavior') as FoldRowsBehavior
    const nodes = store([
      assistantNode('think', [{ kind: 'reasoning', text: 'think' }]),
      assistantNode('work', [
        { kind: 'reasoning', text: 'think' }, { kind: 'text', text: '开始。' },
        { kind: 'tool-call', callId: 'a', name: 'bash', argsRaw: '' },
      ]),
      toolNode('tool', { callId: 'a', name: 'bash', argsRaw: '' }),
      assistantNode('result', [{ kind: 'text', text: '任务完成。' }]),
    ])
    const flow = buildFlow(['think', 'work', 'tool', 'result'], nodes, behavior.contribution)
    const kinds = flow.map(entry => entry.kind)
    // think + work + tool fold into one group; the result stays a lone node.
    expect(kinds[0]).toBe('group')
    expect(flow[0]).toMatchObject({ kind: 'group', count: 3 })
    expect(kinds[1]).toBe('node')
    expect(flow[1]).toMatchObject({ kind: 'node', key: 'result' })
    await runtime.dispose()
  })

  it('never treats the running tail or a user row as activity', async () => {
    const { runtime } = await bench()
    const behavior = runtime.ctx.get('foldRowsBehavior') as FoldRowsBehavior
    expect(behavior.contribution.isActivity(assistantNode('live', [{ kind: 'text', text: '…' }], 'running'))).toBe(false)
    expect(behavior.contribution.isActivity(userNode('u'))).toBe(false)
    await runtime.dispose()
  })
})
