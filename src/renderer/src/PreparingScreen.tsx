import type { WorkState } from '../../core/types'
import { texts } from '../../shared/texts'
import { Glass } from './Glass'
import { Icon } from './Icon'

type State<Step extends WorkState['step']> = Extract<WorkState, { step: Step }>

interface PreparingScreenProps {
  state: State<'preparing'>
  onCancel: () => void
}

/** The archives are being unpacked, or files are being compared: the vessel fills up. */
export function PreparingScreen({ state: { progress }, onCancel }: PreparingScreenProps) {
  const { stage, archive, size, bytesDone } = progress
  const share = size > 0 ? Math.min(1, bytesDone / size) : 0
  return (
    <Glass
      calm
      level={share}
      inside={
        size === 0 ? (
          <Icon name="folder" />
        ) : (
          <>
            <strong className="number">{texts.moving.percent(share)}</strong>
            <p className="number">{texts.preparing.bytes(bytesDone, size)}</p>
          </>
        )
      }
    >
      <h1>{texts.preparing.title}</h1>
      <p role="status" className="wrap">
        {stage === 'unpacking' && archive !== null
          ? texts.preparing.unpacking(archive)
          : texts.preparing[stage === 'comparing' ? 'comparing' : 'scanning']}
      </p>
      <p className="quiet">{texts.home.safe}</p>
      <div className="actions">
        <button type="button" onClick={onCancel}>
          {texts.preparing.cancel}
        </button>
      </div>
    </Glass>
  )
}

interface NoSpaceScreenProps {
  state: State<'no-space'>
  onCheckAgain: () => void
  onBack: () => void
}

/** The mark leaves room above it, so it is clear that the water has to rise. */
const MARK = 0.84

/** Not enough room on the disk: how much there is and how much is needed. */
export function NoSpaceScreen({ state: { need, free }, onCheckAgain, onBack }: NoSpaceScreenProps) {
  const [number, unit] = texts.size(free).split(/\s(?=\D+$)/)
  return (
    <Glass
      calm
      level={(free / need) * MARK}
      mark={{ at: MARK, label: texts.noSpace.need(need) }}
      inside={
        <>
          <strong className="number">{number}</strong>
          <p>
            {unit} {texts.noSpace.free}
          </p>
        </>
      }
    >
      <h1>{texts.noSpace.title}</h1>
      <section className="pane" role="alert">
        <p>{texts.noSpace.text(need, free)}</p>
      </section>
      <p className="quiet">{texts.noSpace.calm}</p>
      <div className="actions">
        <button type="button" className="go" onClick={onCheckAgain}>
          {texts.noSpace.checkAgain}
        </button>
        <button type="button" onClick={onBack}>
          {texts.noSpace.back}
        </button>
      </div>
    </Glass>
  )
}
