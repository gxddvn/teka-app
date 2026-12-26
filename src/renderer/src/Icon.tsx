const PATHS = {
  folder:
    'M3 18.500v-12A1.500 1.500 0 0 1 4.500 5H9l2.200 2.500h8.300A1.500 1.500 0 0 1 21 9v9.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500zM3 11h18',
  plane: 'M21 4 3 11.200l5.600 2.100L18 6.800l-7.300 7.500V20l3-3.600 4.100 3z',
  check: 'm4.500 12.500 5 5 10-11',
  key: 'M14.500 9.500 4 20M7 17l2.500 2.500M10 14l2 2M21 7.500a4.500 4.500 0 1 1-9 0 4.500 4.500 0 0 1 9 0z',
} as const

export type IconName = keyof typeof PATHS

/** A thin line drawing. It only repeats what the text next to it says. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
