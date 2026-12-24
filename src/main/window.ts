import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import { texts } from '../shared/texts'

export async function createMainWindow(): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    title: texts.appName,
    width: 960,
    height: 720,
    minWidth: 720,
    minHeight: 480,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  window.once('ready-to-show', () => window.show())

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (devServerUrl) await window.loadURL(devServerUrl)
  else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}
