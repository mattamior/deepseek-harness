// @vitest-environment jsdom
// Standalone fold-rows plugin: mounting `apply` must own the enhanced fold
// preference — publish the `foldRowsBehavior` optional service the conversation
// ChatView reads, register its OWN Settings row (`fold-rows-enhanced`, never the
// base `fold-rows` id), and couple the fold on the base preference: enhanced on
// auto-enables + locks the base toggle (`base && enhanced`, no "enhanced on but
// base off" state). Its classification folds process and leaves the result
// standalone.
import { describe, expect, it, vi } from 'vitest'
import { SlotTestRuntime, stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { FoldRowsBehavior } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { apply, inject } from '../src/client/index.ts'
import type { FoldRowsSettings } from '../src/client/settings.ts'

function toolNode(key: string, root: unknown): ChatNode {
  return {
    key, kind: 'tool-call', id: key, target: 'chat', data: { root }, anchorSeq: 0,
    location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function assistantNode(key: string, blocks: unknown[], status: 'settled' | 'running' | 'interrupted' = 'settled'): ChatNode {
  return {
    key, kind: 'assistant-step', id: key, target: 'chat',
    data: { status, turn: 1, step: 1, blocks, time: 1_000 },
    anchorSeq: 0, location: {} as never, visibility: 'visible',
  } as unknown as ChatNode
}

function userNode(key: string): ChatNode {
  return { key, kind: 'user', id: key, target: 'chat', data: {} as never, anchorSeq: 0, location: {} as never, visibility: 'visible' } as unknown as ChatNode
}

async function bench(
  baseFoldRows?: { store: SnapshotStore<boolean>; setFoldRows: (active: boolean) => void },
  lock?: SnapshotStore<boolean>,
) {
  const runtime = await SlotTestRuntime.create()
  const stub = stubSettingsScope<FoldRowsSettings>()
  runtime.provide('settingsScope', { bind: () => stub.scope } as never)
  if (baseFoldRows !== undefined) runtime.provide('baseFoldRows', baseFoldRows)
  if (lock !== undefined) runtime.provide('baseFoldRowsLock', lock)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.provide('locale', locale)
  runtime.slots.installLocale(locale)
  await runtime.root.declare({
    'settings.general.item': { kind: 'list', scope: 'root' },
  }, (_p: { renderSlot?: unknown }) => null)
  await runtime.mount({ inject: [...inject], apply })
  return { runtime, stub }
}

describe('fold-rows standalone plugin', () => {
  it('provides the foldRowsBehavior optional service + own namespace', async () => {
    const { runtime } = await bench()
    const behavior = runtime.ctx.get('foldRowsBehavior')
    expect(behavior).toBeDefined()
    expect(behavior?.store.getSnapshot()).toBe(false)
    // Default (no base fold provided) treats base as enabled; the effective
    // store is settable like any snapshot store.
    behavior?.store.set(true)
    expect(behavior?.store.getSnapshot()).toBe(true)
    await runtime.dispose()
  })

  it('registers its own Settings row under fold-rows-enhanced, never the base fold-rows id', async () => {
    const { runtime } = await bench()
    const ids = runtime.slots.entries('settings.general.item').map(e => e.options.id)
    expect(ids).toContain('fold-rows-enhanced')
    // Regression guard for the duplicate-registration crash: the enhanced plugin
    // must not claim the conversation's base `fold-rows` slot id.
    expect(ids).not.toContain('fold-rows')
    await runtime.dispose()
  })

  it('couples on the base fold: enhanced on auto-enables + locks the base', async () => {
    const baseStore = createSnapshotStore(true)
    const baseSet = vi.fn((active: boolean) => baseStore.set(active))
    const lock = createSnapshotStore(false)
    const { runtime, stub } = await bench({ store: baseStore, setFoldRows: baseSet }, lock)
    const behavior = runtime.ctx.get('foldRowsBehavior') as FoldRowsBehavior
    // base on + enhanced off (default) => no fold.
    expect(behavior.store.getSnapshot()).toBe(false)
    // enhanced on => fold + lock engaged (base row ignores an "off" click).
    stub.publish({ value: { foldRows: true } })
    expect(behavior.store.getSnapshot()).toBe(true)
    expect(lock.getSnapshot()).toBe(true)
    // enhanced off => no fold + lock released.
    stub.publish({ value: { foldRows: false } })
    expect(behavior.store.getSnapshot()).toBe(false)
    expect(lock.getSnapshot()).toBe(false)
    await runtime.dispose()
  })

  it('holds base on: enhanced on + a programmatic base-off is reverted', async () => {
    const baseStore = createSnapshotStore(false)
    const baseSet = vi.fn((active: boolean) => baseStore.set(active))
    const lock = createSnapshotStore(false)
    const { runtime, stub } = await bench({ store: baseStore, setFoldRows: baseSet }, lock)
    // enhanced off initially (base off, no fold). Turn enhanced on => base auto-on.
    stub.publish({ value: { foldRows: true } })
    expect(baseStore.getSnapshot()).toBe(true) // auto-enabled
    const behavior = runtime.ctx.get('foldRowsBehavior') as FoldRowsBehavior
    expect(behavior.store.getSnapshot()).toBe(true)
    // A programmatic base-off while enhanced is on gets reverted by the coupling.
    baseStore.set(false)
    expect(baseStore.getSnapshot()).toBe(true)
    await runtime.dispose()
  })

  it('its contribution classifies process rows and leaves the result standalone', async () => {
    const { runtime } = await bench()
    const behavior = runtime.ctx.get('foldRowsBehavior') as FoldRowsBehavior
    expect(behavior.contribution.isActivity(assistantNode('think', [{ kind: 'reasoning', text: 'why' }]))).toBe(true)
    expect(behavior.contribution.isActivity(assistantNode('work', [
      { kind: 'reasoning', text: 'why' }, { kind: 'tool-call', callId: 'a', name: 'bash', argsRaw: '' },
    ]))).toBe(true)
    expect(behavior.contribution.isActivity(assistantNode('result', [{ kind: 'text', text: '任务完成。' }]))).toBe(false)
    expect(behavior.contribution.isActivity(assistantNode('live', [{ kind: 'text', text: '…' }], 'running'))).toBe(false)
    expect(behavior.contribution.rowCount(assistantNode('think', [{ kind: 'reasoning', text: 'a' }, { kind: 'reasoning', text: 'b' }]))).toBe(2)
    expect(behavior.contribution.rowCount(toolNode('t', { callId: 'a', name: 'bash', argsRaw: '' }))).toBe(1)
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
