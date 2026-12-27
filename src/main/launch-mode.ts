export interface LaunchMode {
  /** Nothing of the app may come to the screen: see `background.ts`. */
  isHidden: boolean
  /** A made-up Telegram instead of the real one. */
  isDemo: boolean
  /** `pnpm probe`: the real Telegram and the owner's sign-in, without a window. */
  isProbe: boolean
  /** The folder in the temporary place that stands in for the owner's data; null means the real data. */
  spareData: 'teka-demo' | 'teka-hidden' | null
}

/**
 * Claude Code sets `CLAUDECODE` for every command it runs, and macOS hands it on to the app, also
 * through `open`. What a session starts must not come to the owner's screen or open the owner's
 * data, whatever the command was: a forgotten variable once did both.
 */
export function launchMode(env: NodeJS.ProcessEnv, isDev: boolean): LaunchMode {
  const isAutomatic = Boolean(env['CLAUDECODE'] || env['TEKA_HIDDEN'])
  const isProbe = isDev && Boolean(env['TEKA_PROBE'])
  const isDemo = isDev && !isProbe && (isAutomatic || Boolean(env['TEKA_DEMO']))
  return {
    isHidden: isAutomatic || isProbe,
    isDemo,
    isProbe,
    spareData: isProbe ? null : isAutomatic ? 'teka-hidden' : isDemo ? 'teka-demo' : null,
  }
}
