/**
 * Fold-rows plugin unit (the "extracted" feature), browser half.
 *
 * This self-contained plugin owns the fold preference end-to-end: its own
 * settings namespace (`ui-foldrows`), the Settings row that flips it, the
 * reactive store, and the {@link FoldRowsBehavior} optional service the
 * conversation plugin's ChatView consumes. The conversation plugin only holds
 * the seam — it reads `ctx.get('foldRowsBehavior')` and falls back to its
 * built-in defaults when this unit is composed out. That is the whole
 * coupling, so this unit can lift straight into `packages/client/*` as a
 * standalone client package without touching the rendering code.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale + settingsScope Context merges (ctx.locale, ctx.settingsScope).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { FoldRowsBehavior } from '../contract/slots.ts'
import { DEFAULT_FOLD_CONTRIBUTION } from '../chat/flow-grouping.ts'
import { FoldRowsRow } from '../settings/FoldRowsRow.tsx'
import type { FoldRowsRowInjected } from '../settings/FoldRowsRow.tsx'
import { FOLDROWS_SETTINGS_NAMESPACE, FOLD_ROWS_FIELD, type FoldRowsSettings } from './settings.ts'

export { FOLDROWS_SETTINGS_NAMESPACE } from './settings.ts'
export type { FoldRowsSettings } from './settings.ts'

/** Required services: the slots sink, locale registration, and the durable preference scope. */
export const inject = ['slots', 'locale', 'settingsScope']

/**
 * Client plugin body: own the fold preference and publish the fold behavior
 * the chat view consumes.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const store = createSnapshotStore(false)
  const scope = ctx.settingsScope.bind<FoldRowsSettings>({ namespace: FOLDROWS_SETTINGS_NAMESPACE })
  // Adopt the durable value without echoing a write back.
  scope.subscribe(() => {
    const section = scope.getSnapshot().value
    if (section !== undefined && store.getSnapshot() !== section.foldRows) store.set(section.foldRows)
  })

  // The conversation plugin's ChatView reaches this via ctx.get; its absence —
  // this unit composed out — is the "no fold behavior" off state.
  ctx.provide('foldRowsBehavior', {
    store,
    contribution: DEFAULT_FOLD_CONTRIBUTION,
  } satisfies FoldRowsBehavior)

  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'fold-rows-plugin',
    order: 31,
    locale: 'conversation',
    inject: (): FoldRowsRowInjected => ({
      hooks: {
        foldRows: store,
        // Self-contained alternative: no enhanced layer, so never locked.
        locked: createSnapshotStore(false),
      },
      setFoldRows: (active) => {
        store.set(active)
        void scope.set(FOLD_ROWS_FIELD, active)
      },
    }),
  }, FoldRowsRow))
}
