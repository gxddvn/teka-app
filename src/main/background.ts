import { app, BrowserWindow, dialog, Notification, shell } from 'electron'

/**
 * For automatic checks, which nobody should see; `launch-mode.ts` decides when. The app has no icon
 * in the Dock, and nothing of it comes to the screen: no window, dialog, notification or Finder. On
 * Windows a program without a window is not in the taskbar anyway.
 * The page is still drawn, so it can be looked at through the debugging port.
 */
export function stayInBackground(): void {
  if (process.platform === 'darwin') {
    app.setActivationPolicy('accessory')
    app.dock?.hide()
  }
  app.on('web-contents-created', (_event, contents) => contents.setBackgroundThrottling(false))

  const tell = (what: string) => console.info(`hidden: ${what}`)
  const skip = (what: string) => () => tell(what)
  Object.assign(app, { focus: skip('focus of the app') })
  Object.assign(BrowserWindow.prototype, {
    show: skip('window'),
    showInactive: skip('window'),
    focus: skip('focus of the window'),
    moveTop: skip('window on top'),
    restore: skip('window out of the Dock'),
  })
  Object.assign(Notification, { isSupported: () => true })
  Object.assign(Notification.prototype, { show: skip('notification') })
  Object.assign(shell, {
    showItemInFolder: skip('Finder'),
    openPath: () => {
      tell('Finder')
      return Promise.resolve('')
    },
    openExternal: () => Promise.resolve(tell('browser')),
  })
  Object.assign(dialog, {
    // The only questions are about stopping, and a check that gets to them wants a yes.
    showMessageBox: (...args: unknown[]) => {
      const { message } = args.at(-1) as Electron.MessageBoxOptions
      tell(`question ${message}`)
      return Promise.resolve({ response: 1, checkboxChecked: false })
    },
    showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }),
    showErrorBox: (title: string) => tell(`error ${title}`),
  })
  // Without this Electron shows a dialog of its own.
  process.on('uncaughtException', (error) => {
    console.error(error)
    app.exit(1)
  })
}
