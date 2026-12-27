import type { ReactNode } from 'react'
import { LanguageSwitch } from './language'

interface GlassProps {
  /** What stands inside the vessel. */
  inside: ReactNode
  /** How full the vessel is, from 0 to 1. */
  level?: number
  /** A line on the vessel: the level that has to be reached. */
  mark?: { at: number; label: string }
  /** Few things on the right: they stand in the middle. */
  calm?: boolean
  children: ReactNode
}

/** Every screen of the app: a glass vessel on the left and what it is about on the right. */
export function Glass({ inside, level = 0, mark, calm = false, children }: GlassProps) {
  return (
    <div className="glass">
      <section className="vessel">
        {level > 0 && <Water level={level} />}
        {mark && (
          <div className="mark" style={{ bottom: `${mark.at * 100}%` }}>
            <span>{mark.label}</span>
          </div>
        )}
        <div className="inside">{inside}</div>
      </section>
      <main className={calm ? 'side calm' : 'side'}>{children}</main>
      <LanguageSwitch />
    </div>
  )
}

const HEIGHT = 500
/** The crest of a wave stands above its level, so a full vessel needs a little more. */
const CREST = 40

function Water({ level }: { level: number }) {
  const isFull = level >= 1
  const top = isFull ? -CREST : HEIGHT * (1 - level)
  const wave = (y: number) => `M0 ${y}${'q50 -16 100 0t100 0'.repeat(5)}V900H0z`
  return (
    <svg
      className={isFull ? 'water still' : 'water'}
      viewBox={`0 0 400 ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#5fd0ee" />
          <stop offset="1" stopColor="#2b8fdb" />
        </linearGradient>
      </defs>
      <g style={{ transform: `translateY(${top}px)` }}>
        <path className="wave back" d={wave(-5)} />
        <path className="wave" d={wave(4)} />
      </g>
    </svg>
  )
}
