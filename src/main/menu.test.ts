import type { MenuItemConstructorOptions } from 'electron'
import { expect, test } from 'vitest'
import { TEXTS } from '../shared/texts'
import { en } from '../shared/texts/en'
import { menuTemplate } from './menu'

const itemsOf = (menu: MenuItemConstructorOptions[]) =>
  menu.flatMap((item) => [item, ...((item.submenu ?? []) as MenuItemConstructorOptions[])])

test('every item of the menu has a name in every language', () => {
  for (const texts of Object.values(TEXTS.mac)) {
    // Without a name Electron puts its own there, always in English.
    for (const { type, label } of itemsOf(menuTemplate(texts, false))) {
      if (type !== 'separator') expect(label).toBeTruthy()
    }
  }
})

test('the text of the window can be made bigger and back', () => {
  const roles = itemsOf(menuTemplate(en, false)).map(({ role }) => role)
  expect(roles).toEqual(expect.arrayContaining(['resetZoom', 'zoomIn', 'zoomOut']))
})

test('on Windows there is nothing that only a Mac can do, and the keys still work', () => {
  const roles = itemsOf(menuTemplate(en, false, 'windows')).map(({ role }) => role)
  for (const role of ['about', 'hide', 'hideOthers', 'unhide']) expect(roles).not.toContain(role)
  expect(roles).toEqual(
    expect.arrayContaining(['copy', 'paste', 'selectAll', 'zoomIn', 'zoomOut', 'resetZoom']),
  )
})

test('the tools for whoever writes Teka are not in the built app', () => {
  const roles = (isDev: boolean) => itemsOf(menuTemplate(en, isDev)).map(({ role }) => role)
  expect(roles(true)).toContain('toggleDevTools')
  expect(roles(false)).not.toContain('toggleDevTools')
  // Without these the usual keys do not work in the fields for the key and the password.
  expect(roles(false)).toEqual(
    expect.arrayContaining(['cut', 'copy', 'paste', 'selectAll', 'quit']),
  )
})
