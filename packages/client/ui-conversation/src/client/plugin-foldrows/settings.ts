/** Fold-rows plugin preference: its own settings namespace, decoupled from core. */

import z from '@deepseek-ai/schemastery'

/** Settings namespace owned by the fold-rows plugin unit. */
export const FOLDROWS_SETTINGS_NAMESPACE = 'ui-foldrows'

/** Field carrying whether consecutive reasoning/tool rows fold into one group. */
export const FOLD_ROWS_FIELD = 'foldRows'

/** Durable fold preference section. */
export interface FoldRowsSettings {
  /** Fold consecutive reasoning/tool rows behind one collapsible content group. */
  foldRows: boolean
}

/** Durable fold schema; also the wire envelope the browser scope validates against. */
export const FoldRowsSettingsSchema: z<FoldRowsSettings> = z.object({
  [FOLD_ROWS_FIELD]: z.boolean().default(false),
})
