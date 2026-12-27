import type { MenuItemConstructorOptions } from 'electron'
import type { System } from '../shared/system'
import type { Texts } from '../shared/texts'

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' }

/** Only for whoever writes Teka, so nobody translates it. */
const DEV: MenuItemConstructorOptions = {
  label: 'Dev',
  submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }],
}

/**
 * The bar at the top of the screen, only with what works in Teka. The one Electron makes by itself
 * is always in English and leads to the site of Electron. On Windows nobody sees the bar, because
 * the window has no title, but the keys of its items work.
 */
export function menuTemplate(
  { appName, menu }: Pick<Texts, 'appName' | 'menu'>,
  isDev: boolean,
  system: System = 'mac',
): MenuItemConstructorOptions[] {
  const ofApp: MenuItemConstructorOptions[] = [
    {
      label: appName,
      submenu: [
        { role: 'about', label: menu.about },
        SEPARATOR,
        { role: 'hide', label: menu.hide },
        { role: 'hideOthers', label: menu.hideOthers },
        { role: 'unhide', label: menu.showAll },
        SEPARATOR,
        { role: 'quit', label: menu.quit },
      ],
    },
  ]
  return [
    // Only a Mac has a menu of the app itself, with hiding in it.
    ...(system === 'mac' ? ofApp : []),
    {
      label: menu.edit,
      submenu: [
        { role: 'undo', label: menu.undo },
        { role: 'redo', label: menu.redo },
        SEPARATOR,
        { role: 'cut', label: menu.cut },
        { role: 'copy', label: menu.copy },
        { role: 'paste', label: menu.paste },
        { role: 'selectAll', label: menu.selectAll },
      ],
    },
    {
      label: menu.view,
      submenu: [
        { role: 'resetZoom', label: menu.actualSize },
        { role: 'zoomIn', label: menu.zoomIn },
        { role: 'zoomOut', label: menu.zoomOut },
        SEPARATOR,
        { role: 'togglefullscreen', label: menu.fullScreen },
      ],
    },
    {
      role: 'window',
      label: menu.window,
      submenu: [
        { role: 'minimize', label: menu.minimize },
        { role: 'close', label: menu.close },
      ],
    },
    ...(isDev ? [DEV] : []),
  ]
}
