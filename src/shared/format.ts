const plurals = new Intl.PluralRules('uk')
const integer = new Intl.NumberFormat('uk', { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat('uk', { maximumFractionDigits: 1 })

/** Ukrainian forms for 1, 2–4 and 5+: «1 файл», «2 файли», «5 файлів». */
export type PluralForms = readonly [one: string, few: string, many: string]

export function formatCount(count: number, forms: PluralForms): string {
  return `${integer.format(count)} ${plural(count, forms)}`
}

/** Only the word, for a number that stands apart. */
export function plural(count: number, [one, few, many]: PluralForms): string {
  const rule = plurals.select(count)
  return rule === 'one' ? one : rule === 'few' ? few : many
}

export function formatNumber(value: number): string {
  return integer.format(value)
}

/** «0:07», «12:30» or «1:05:00». */
export function formatDuration(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  const rest = pad(seconds % 60)
  if (minutes < 60) return `${String(minutes)}:${rest}`
  return `${String(Math.floor(minutes / 60))}:${pad(minutes % 60)}:${rest}`
}

/** «менше хвилини», «приблизно 7 хв», «… 2 год 15 хв» or «… 1 д 3 год»: the further, the rougher. */
export function formatTimeLeft(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  if (minutes <= 1) return 'менше хвилини'
  if (minutes < 60) return `приблизно ${String(minutes)} хв`
  const rough = Math.ceil(minutes / 5) * 5
  const hours = Math.floor(rough / 60)
  const [big, small] =
    hours < 24
      ? [`${String(hours)} год`, rough % 60]
      : [`${String(Math.floor(hours / 24))} д`, hours % 24]
  const rest = small === 0 ? '' : ` ${String(small)} ${hours < 24 ? 'хв' : 'год'}`
  return `приблизно ${big}${rest}`
}

const UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] as const

/** Counts by 1000, as Finder does, so the numbers match what the owner sees there. */
export function formatSize(bytes: number): string {
  let value = bytes
  let unit = 0
  // 999.95 would be shown as «1000», so it already belongs to the next unit.
  while (value >= 999.95 && unit < UNITS.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${(unit < 2 ? integer : short).format(value)} ${UNITS[unit]}`
}
