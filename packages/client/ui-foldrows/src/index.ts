/**
 * Fold-rows plugin, node half. The browser half ships via `exports["./client"]`,
 * discovered through the package.json `dsh.client` declaration (see
 * `src/client/` for the browser entry). The host half registers the durable
 * `ui-foldrows` settings section so the enhanced fold preference survives a
 * reload; without it the host never persists the namespace and the switch
 * resets to off on refresh.
 */
import type { Context } from '@deepseek-ai/cordis'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { FOLDROWS_SETTINGS_NAMESPACE, FoldRowsSettingsSchema } from './client/settings.ts'

export type { FoldRowsSettings } from './client/settings.ts'
export type { FoldRowsKey } from './client/locales.ts'

/**
 * Host plugin body: register the durable fold-rows section when a settings
 * provider exists.
 * @param ctx - Host context whose optional settings service owns the section.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.register(
      settingsNamespace(FOLDROWS_SETTINGS_NAMESPACE),
      FoldRowsSettingsSchema,
    )
  })
}
