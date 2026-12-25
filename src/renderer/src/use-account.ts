import { useCallback, useEffect, useState } from 'react'
import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'

export interface Account {
  /** Null until main has answered for the first time. */
  state: AccountState | null
  error: string | null
  saveKey: (apiId: string, apiHash: string) => void
  changeKey: () => void
  signIn: () => void
  cancelSignIn: () => void
  sendPassword: (password: string) => void
  signOut: () => void
}

/** Follows the account in main. Actions only ask; the new state always comes as an event. */
export function useAccount(): Account {
  const [state, setState] = useState<AccountState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let hasEvent = false
    const unsubscribe = window.teka.onAccountState((next) => {
      hasEvent = true
      setState(next)
      setError(null)
    })
    window.teka.accountState().then(
      // An event that came first is newer than this answer.
      (first) => {
        if (!hasEvent) setState(first)
      },
      () => setError(texts.unexpectedError),
    )
    return unsubscribe
  }, [])

  const ask = useCallback((action: Promise<unknown>) => {
    action.catch(() => setError(texts.unexpectedError))
  }, [])

  return {
    state,
    error,
    saveKey: (apiId, apiHash) => ask(window.teka.saveAppKey(apiId, apiHash)),
    changeKey: () => ask(window.teka.changeAppKey()),
    signIn: () => ask(window.teka.signIn()),
    cancelSignIn: () => ask(window.teka.cancelSignIn()),
    sendPassword: (password) => ask(window.teka.sendPassword(password)),
    signOut: () =>
      ask(
        window.teka.signOut().then((done) => {
          if (!done) setError(texts.account.signOutFailed)
        }),
      ),
  }
}
