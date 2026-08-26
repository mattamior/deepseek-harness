/**
 * Fold-rows client plugin (browser half): a self-contained package that owns
 * the fold preference — its own settings namespace, the Settings row that
 * flips it, the reactive store, and the {@link FoldRowsBehavior} optional
 * service the conversation plugin's ChatView consumes. The conversation plugin
 * only holds the seam (`ctx.get('foldRowsBehavior')`, falling back to its
 * built-in defaults when this plugin is composed out), so this package can be
 * published and installed independently.
 */
import { createSnapshotStore, type ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale + settingsScope Context merges (ctx.locale, ctx.settingsScope).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { FoldRowsBehavior } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { FoldRowsRow } from './FoldRowsRow.tsx'
import type { FoldRowsRowInjected } from './FoldRowsRow.tsx'
import { isActivityNode, activityRowCount, activityState } from './classify.ts'
import { en, zh, type FoldRowsKey } from './locales.ts'
import { FOLDROWS_SETTINGS_NAMESPACE, FOLD_ROWS_FIELD, type FoldRowsSettings } from './settings.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The plugin's settings-row copy. */
    foldrows: FoldRowsKey
  }
}

export { FOLDROWS_SETTINGS_NAMESPACE } from './settings.ts'
export type { FoldRowsSettings } from './settings.ts'
export { isActivityNode, activityRowCount, activityState } from './classify.ts'

/** Required services: the slots sink, locale registration, and the durable preference scope. */
export const inject = ['slots', 'locale', 'settingsScope']

/**
 * Client plugin body: own the enhanced fold preference and publish the fold
 * behavior the chat view consumes. The enhanced behavior composes on the
 * conversation's built-in base fold: this plugin only folds when the base
 * toggle is enabled AND its own enhanced switch is on (`base && enhanced`),
 * so it layers cleanly instead of competing for the base settings row or
 * behavior service.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const enhanced = createSnapshotStore(false)
  const scope = ctx.settingsScope.bind<FoldRowsSettings>({ namespace: FOLDROWS_SETTINGS_NAMESPACE })
  // Adopt the durable value without echoing a write back.
  scope.subscribe(() => {
    const section = scope.getSnapshot().value
    if (section !== undefined && enhanced.getSnapshot() !== section.foldRows) enhanced.set(section.foldRows)
  })

  // Compose on the base fold-rows service (optional). Absent it — e.g. a
  // consumer without the conversation plugin's base — treat base as enabled so
  // the enhanced fold still works standalone.
  // The base fold-rows service is provided by the conversation plugin during its
  // apply. A plugin that cordis applies before the conversation won't see it yet,
  // so resolve it lazily on each pass — it is stable once the boot graph settles.
  let base = ctx.get('baseFoldRows')
  let baseSubscribed = false

  const effective = createSnapshotStore((base?.store.getSnapshot() ?? true) && enhanced.getSnapshot())
  // Coupling: while the enhanced switch is on the base toggle is held on — both
  // auto-enabled and locked. `on && !base` forces base on (live + durable
  // write, so it survives a reload and covers a programmatic base-off), and
  // `lock` is set so the conversation base row ignores an "off" click. This
  // eliminates the "enhanced on but base off" state where enhanced folding
  // silently does nothing.
  const enforce = () => {
    // Lazily (re)resolve the base service + lock in case the conversation plugin
    // had not applied yet when this plugin's apply ran.
    base = ctx.get('baseFoldRows')
    if (base !== undefined && !baseSubscribed) {
      base.store.subscribe(enforce)
      baseSubscribed = true
    }
    const lock = ctx.get('baseFoldRowsLock')
    const on = enhanced.getSnapshot()
    const baseStore = base?.store
    const baseSet = base?.setFoldRows ?? (() => {})
    if (on && baseStore && !baseStore.getSnapshot()) baseSet(true)
    if (lock !== undefined && lock.getSnapshot() !== on) lock.set(on)
    const value = (baseStore?.getSnapshot() ?? true) && on
    if (effective.getSnapshot() !== value) effective.set(value)
  }
  enhanced.subscribe(enforce)
  enforce()

  ctx.effect(() => ctx.locale.register('foldrows', { zh, en }), 'ui-foldrows: dictionaries')

  // The conversation plugin's ChatView reaches this via ctx.get; its absence —
  // this plugin composed out — is the "no enhanced fold behavior" off state,
  // in which the conversation falls back to its built-in base + default
  // classification.
  ctx.provide('foldRowsBehavior', {
    store: effective,
    contribution: { isActivity: isActivityNode, rowCount: activityRowCount, state: activityState },
  } satisfies FoldRowsBehavior)

  // Distinct slot id (fold-rows-enhanced) + own namespace so it never collides
  // with the conversation's built-in `fold-rows` base row on
  // `settings.general.item`.
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'fold-rows-enhanced',
    order: 31,
    locale: 'foldrows',
    inject: (): FoldRowsRowInjected => ({
      hooks: { foldRows: enhanced },
      setFoldRows: (active) => {
        enhanced.set(active)
        void scope.set(FOLD_ROWS_FIELD, active)
      },
    }),
  }, FoldRowsRow))
}
