import { expect, test } from 'vitest'
import { isPassedOverInRoot } from './root-items'

test('what Windows keeps on a disk is not of the owner', () => {
  for (const name of ['$RECYCLE.BIN', 'System Volume Information', 'pagefile.sys']) {
    expect(isPassedOverInRoot(name, 'win32')).toBe(true)
    expect(isPassedOverInRoot(name, 'darwin')).toBe(false)
  }
})

test.each(['win32', 'darwin'])(
  'on %s the folders of the app and junk are passed over',
  (system) => {
    for (const name of ['_temp', '_Done', '.DS_Store', 'Thumbs.db']) {
      expect(isPassedOverInRoot(name, system)).toBe(true)
    }
    for (const name of ['Фото', 'recycle.bin', '_temp2']) {
      expect(isPassedOverInRoot(name, system)).toBe(false)
    }
  },
)
