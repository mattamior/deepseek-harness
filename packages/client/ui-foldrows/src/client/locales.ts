/** Fold-rows settings-row copy: zh + en keyed by the row's own namespace. */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'settings.title': '启用连续分组',
  'settings.description': '在基础“折叠思考与工具调用行”开启时，将连续的思考行与工具调用行合并为一组',
  'settings.on': '开启',
  'settings.off': '关闭',
} satisfies Record<string, string>

/** The `foldrows` namespace key union. */
export type FoldRowsKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'settings.title': 'Enable consecutive grouping',
  'settings.description': 'When the base "Fold thinking & tool rows" is on, group consecutive thinking and tool rows behind one header',
  'settings.on': 'On',
  'settings.off': 'Off',
} satisfies Record<FoldRowsKey, string>
