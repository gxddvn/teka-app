const plurals = new Intl.PluralRules('uk')
const integer = new Intl.NumberFormat('uk', { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat('uk', { maximumFractionDigits: 1 })

/** Ukrainian forms for 1, 2–4 and 5+: «1 файл», «2 файли», «5 файлів». */
export type PluralForms = readonly [one: string, few: string, many: string]

export function formatCount(count: number, [one, few, many]: PluralForms): string {
  const rule = plurals.select(count)
  return `${integer.format(count)} ${rule === 'one' ? one : rule === 'few' ? few : many}`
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
