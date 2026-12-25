import { useCallback, useEffect, useState } from 'react'
import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'

export interface Account {
  /** Null until main has answered for the first time. */
  state: AccountState | null
  /** An action is running, so the form must wait. */
  busy: boolean
  error: string | null
  saveKey: (apiId: string, apiHash: string) => void
}

export function useAccount(): Account {
  const [state, setState] = useState<AccountState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback((action: () => Promise<AccountState>) => {
    setBusy(true)
    setError(null)
    void action()
      .then(setState, () => setError(texts.unexpectedError))
      .finally(() => setBusy(false))
  }, [])

  useEffect(() => {
    window.teka.accountState().then(setState, () => setError(texts.unexpectedError))
  }, [])

  const saveKey = useCallback(
    (apiId: string, apiHash: string) => run(() => window.teka.saveAppKey(apiId, apiHash)),
    [run],
  )

  return { state, busy, error, saveKey }
}
