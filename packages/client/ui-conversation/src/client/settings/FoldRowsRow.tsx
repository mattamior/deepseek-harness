/** General Settings row: fold consecutive thinking/tool rows into one group. */
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './FoldRowsRow.module.css'

/** Registration-side preference face. */
export interface FoldRowsRowInjected {
  hooks: {
    /** Persisted fold preference bound as useFoldRows. */
    foldRows: SnapshotStore<boolean>
  }
  /** Change the fold-rows preference. */
  setFoldRows: (active: boolean) => void
}

/** Full Settings-row props. */
export type FoldRowsRowProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'conversation'>
  & InjectFace<FoldRowsRowInjected>

/**
 * Render the fold-rows preference toggle.
 * @param props - bound preference source, setter, and the locale seat.
 * @returns the preference row.
 */
export function FoldRowsRow({ useFoldRows, setFoldRows, t }: FoldRowsRowProps) {
  const active = useFoldRows(value => value)
  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={css.title}>{t('settings.foldRows.title')}</div>
        <div className={css.desc}>{t('settings.foldRows.description')}</div>
      </div>
      <button
        type="button"
        className={css.toggle}
        role="switch"
        aria-checked={active}
        aria-label={t('settings.foldRows.title')}
        onClick={() => { setFoldRows(!active) }}
      >
        <span className={css.toggleLabel}>{t(active ? 'settings.foldRows.on' : 'settings.foldRows.off')}</span>
        <span className={css.switch} data-on={active || undefined} aria-hidden>
          <span className={css.thumb} />
        </span>
      </button>
    </div>
  )
}
