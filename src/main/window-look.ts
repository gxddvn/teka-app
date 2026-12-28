import type { BrowserWindowConstructorOptions } from 'electron'
import type { System } from '../shared/system'

type Look = Pick<
  BrowserWindowConstructorOptions,
  'width' | 'height' | 'minWidth' | 'minHeight' | 'titleBarStyle' | 'titleBarOverlay'
>

const SIZE = { width: 1080, height: 740 }
const SMALLEST = { width: 800, height: 560 }

/**
 * No title bar on either system: the buttons of the system stand right on the page. macOS moves a
 * window into the screen by itself. On Windows a laptop with bigger letters has less room than the
 * window wants, and the buttons at the bottom would be out of reach.
 */
export function windowLook(system: System, room: { width: number; height: number }): Look {
  if (system === 'mac') {
    return {
      ...SIZE,
      minWidth: SMALLEST.width,
      minHeight: SMALLEST.height,
      titleBarStyle: 'hiddenInset',
    }
  }
  return {
    width: Math.min(SIZE.width, room.width),
    height: Math.min(SIZE.height, room.height),
    minWidth: Math.min(SMALLEST.width, room.width),
    minHeight: Math.min(SMALLEST.height, room.height),
    titleBarStyle: 'hidden',
    // The height of the strip in `styles.css` that moves the window; the colour is `--ink`.
    titleBarOverlay: { color: '#00000000', symbolColor: '#0c2c45', height: 44 },
  }
}
