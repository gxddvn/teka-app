import { join } from 'node:path'
import { BrowserWindow, screen } from 'electron'
import { systemOf } from '../shared/system'
import type { CloseGuard } from './close-guard'
import { SECURE_WEB_PREFERENCES } from './security'
import { windowLook } from './window-look'

export async function createMainWindow(
  title: string,
  appUrl: string,
  guard: CloseGuard,
): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    title,
    ...windowLook(systemOf(process.platform), screen.getPrimaryDisplay().workAreaSize),
    backgroundColor: '#a9ddf0',
    show: false,
    webPreferences: {
      ...SECURE_WEB_PREFERENCES,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  window.on('close', (event) => void guard.onClose(event, window))
  window.once('ready-to-show', () => window.show())
  await window.loadURL(appUrl)
  return window
}
