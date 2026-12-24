import { useCallback, useEffect, useState } from 'react'
import type { OpenFolder, PlanSummary } from '../../core/types'
import { texts } from '../../shared/texts'

export interface PlanState {
  /** True during the first scan and during a refresh. */
  scanning: boolean
  /** The last plan of this folder; it stays visible while a refresh is running. */
  plan: PlanSummary | null
  error: string | null
  refresh: () => void
}

interface Finished {
  folder: OpenFolder
  attempt: number
  plan: PlanSummary | null
  error: string | null
}

export function usePlan(folder: OpenFolder): PlanState {
  const [attempt, setAttempt] = useState(0)
  const [finished, setFinished] = useState<Finished | null>(null)

  useEffect(() => {
    let active = true
    const finish = (plan: PlanSummary | null, error: string | null) => {
      if (active) setFinished({ folder, attempt, plan, error })
    }
    window.teka.buildPlan().then(
      (result) => {
        // Null means that a newer request took over, and that one will bring the result.
        if (result === null) return
        if (result.ok) finish(result.plan, null)
        else finish(null, texts.folder.problems[result.problem])
      },
      () => finish(null, texts.unexpectedError),
    )
    return () => {
      active = false
    }
  }, [folder, attempt])

  const refresh = useCallback(() => setAttempt((value) => value + 1), [])
  const current = finished?.folder === folder ? finished : null

  return {
    scanning: current?.attempt !== attempt,
    plan: current?.plan ?? null,
    error: current?.error ?? null,
    refresh,
  }
}
