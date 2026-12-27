import { useId, useState } from 'react'
import type { AppKeyProblem } from '../../core/types'
import { links } from '../../shared/links'
import { useTexts } from './language'

interface KeyFormProps {
  problem: AppKeyProblem | null
  onSave: (apiId: string, apiHash: string) => void
}

/** Explains where to get the app key and takes it. The fields disappear once it is saved. */
export function KeyForm({ problem, onSave }: KeyFormProps) {
  const texts = useTexts()
  const [apiId, setApiId] = useState('')
  const [apiHash, setApiHash] = useState('')
  const problemId = useId()
  const invalid = (field: AppKeyProblem) =>
    problem === field ? { 'aria-invalid': true, 'aria-describedby': problemId } : {}

  return (
    <>
      <h1>{texts.account.key.title}</h1>
      <p>{texts.account.key.why}</p>
      <ol>
        {texts.account.key.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p>
        <a href={links.telegramApps} target="_blank" rel="noreferrer">
          {texts.account.key.open}
        </a>
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSave(apiId, apiHash)
        }}
      >
        <label>
          {texts.account.key.id}
          <input
            value={apiId}
            onChange={(event) => setApiId(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            {...invalid('bad-id')}
          />
        </label>
        <label>
          {texts.account.key.hash}
          <input
            value={apiHash}
            onChange={(event) => setApiHash(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            {...invalid('bad-hash')}
          />
        </label>
        {problem && (
          <p id={problemId} className="problem" role="alert">
            {texts.account.key.problems[problem]}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="go" disabled={!apiId || !apiHash}>
            {texts.account.key.save}
          </button>
        </div>
      </form>
      <p className="quiet">{texts.account.key.safety}</p>
    </>
  )
}
