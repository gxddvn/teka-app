import type { Log } from '../main/log-file'

/** Remembers what the services say, together with the errors themselves. */
export function memoryLog() {
  const notes: string[] = []
  const problems: { what: string; error: unknown }[] = []
  return {
    notes,
    problems,
    note: (line) => void notes.push(line),
    problem: (what, error) => void problems.push({ what, error }),
  } satisfies Log & Record<string, unknown>
}
