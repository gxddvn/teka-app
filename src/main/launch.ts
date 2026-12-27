import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { stayInBackground } from './background'
import { launchMode } from './launch-mode'

/** `index.ts` imports this first: whatever fails after it has no way to the screen either. */
export const launch = launchMode(process.env, import.meta.env.DEV)

if (launch.isHidden) stayInBackground()

if (launch.spareData !== null) {
  app.commandLine.appendSwitch('use-mock-keychain')
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    app.setPath('userData', join(app.getPath('temp'), launch.spareData))
  }
  mkdirSync(app.getPath('userData'), { recursive: true })
}
