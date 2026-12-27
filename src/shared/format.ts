/** The words that stand next to numbers in one language. */
export interface NumberWords {
  /** How this language writes numbers. */
  locale: string
  /** From one byte up, every next one is 1000 times bigger. */
  units: readonly [string, string, string, string, string]
  lessThanMinute: string
  about: (time: string) => string
  minutes: string
  hours: string
  days: string
}

export interface NumberFormat {
  number: (value: number) => string
  /** Counts by 1000, as Finder does, so the numbers match what the owner sees there. */
  size: (bytes: number) => string
  /** «менше хвилини», «приблизно 7 хв», «… 2 год 15 хв» or «… 1 д 3 год»: the further, the rougher. */
  timeLeft: (seconds: number) => string
}

export function numberFormat({ locale, units, ...words }: NumberWords): NumberFormat {
  const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
  const short = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  return {
    number: (value) => integer.format(value),
    size: (bytes) => {
      let value = bytes
      let unit = 0
      // 999.95 would be shown as «1000», so it already belongs to the next unit.
      while (value >= 999.95 && unit < units.length - 1) {
        value /= 1000
        unit += 1
      }
      return `${(unit < 2 ? integer : short).format(value)} ${units[unit]}`
    },
    timeLeft: (seconds) => {
      const minutes = Math.ceil(seconds / 60)
      if (minutes <= 1) return words.lessThanMinute
      if (minutes < 60) return words.about(`${String(minutes)} ${words.minutes}`)
      const rough = Math.ceil(minutes / 5) * 5
      const hours = Math.floor(rough / 60)
      const [big, small] =
        hours < 24
          ? [`${String(hours)} ${words.hours}`, rough % 60]
          : [`${String(Math.floor(hours / 24))} ${words.days}`, hours % 24]
      const rest =
        small === 0 ? '' : ` ${String(small)} ${hours < 24 ? words.minutes : words.hours}`
      return words.about(`${big}${rest}`)
    },
  }
}

/** «0:07», «12:30» or «1:05:00»: the same in every language. */
export function formatDuration(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  const rest = pad(seconds % 60)
  if (minutes < 60) return `${String(minutes)}:${rest}`
  return `${String(Math.floor(minutes / 60))}:${pad(minutes % 60)}:${rest}`
}
