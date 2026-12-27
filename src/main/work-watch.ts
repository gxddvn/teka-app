import type { WorkState } from '../core/types'
import type { Texts } from '../shared/texts'
import { resultOf } from '../shared/work-result'

export interface OwnerMessage {
  title: string
  body: string
}

export interface WorkWatchDeps {
  /** Does not let the Mac fall asleep until the returned function is called. */
  keepAwake: () => () => void
  /** The owner looks at the window right now, so there is nothing to tell. */
  isWatched: () => boolean
  /** Called when the work begins: the owner is still here to allow notifications. */
  prepareToNotify: () => void
  notify: (message: OwnerMessage) => void
  /** In the language that the owner has chosen by now. */
  texts: () => Texts
}

/**
 * Lets the work go on for hours without the owner: the Mac stays awake while something is being
 * done, and a system notification comes when the app needs a person again.
 */
export class WorkWatch {
  private allowSleep: (() => void) | null = null
  private wasBusy = false

  constructor(private readonly deps: WorkWatchDeps) {}

  /** Has to hear about every change of the step and of the pause. */
  follow(state: WorkState): void {
    const isBusy = state.step === 'preparing' || state.step === 'moving'
    const isPaused = state.step === 'moving' && state.isPaused
    if (isBusy && !isPaused) {
      this.allowSleep ??= this.deps.keepAwake()
    } else {
      this.allowSleep?.()
      this.allowSleep = null
    }

    if (isBusy && !this.wasBusy) this.deps.prepareToNotify()
    const message = this.wasBusy && !isBusy ? toMessage(state, this.deps.texts()) : null
    this.wasBusy = isBusy
    if (message && !this.deps.isWatched()) this.deps.notify(message)
  }
}

/** Numbers and reasons only: a notification is seen by everybody who passes by the screen. */
function toMessage(state: WorkState, texts: Texts): OwnerMessage | null {
  switch (state.step) {
    case 'finished': {
      const { plan, report } = state
      const result = resultOf(state)
      const sent = texts.finished.sent(report.sentFiles, plan.fileCount)
      const why = report.stoppedBy && texts.finished.stops[report.stoppedBy]
      const more = result === 'all-done' ? null : (why ?? texts.notification.seeReport)
      return { title: texts.finished.titles[result], body: more ? `${sent} ${more}` : sent }
    }
    case 'plan':
      return state.plan.fileCount > 0
        ? { title: texts.notification.planReady, body: texts.notification.planHint }
        : { title: texts.plan.emptyTitle, body: texts.notification.emptyHint }
    case 'no-space':
      return { title: texts.noSpace.title, body: texts.noSpace.text(state) }
    case 'idle':
      // Without a problem the owner has cancelled it, and knows about that.
      return (
        state.problem && {
          title: texts.notification.notPrepared,
          body: texts.home.problems[state.problem],
        }
      )
    default:
      return null
  }
}
