import { describe, expect, test, vi } from 'vitest'
import { links } from '../shared/links'
import { isAllowedLink, isAppPage, lockNavigation, SECURE_WEB_PREFERENCES } from './security'

const APP_URL = 'file:///Applications/Teka.app/Contents/out/renderer/index.html'
const REPO = 'https://github.com/gxddvn/teka-app'

test('the window is isolated from Node', () => {
  expect(SECURE_WEB_PREFERENCES).toMatchObject({
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
  })
})

describe('isAllowedLink', () => {
  test.each([REPO, `${REPO}/issues?q=1`, links.telegramApps])('allows %s', (url) => {
    expect(isAllowedLink(url)).toBe(true)
  })

  test.each([
    'http://github.com/gxddvn/teka-app',
    'https://github.com/gxddvn/teka-app-evil',
    'https://github.com/someone/else',
    'https://github.com.evil.com/gxddvn/teka-app',
    'https://user:pass@github.com/gxddvn/teka-app',
    'https://github.com/gxddvn/teka-app/../../someone',
    'https://my.telegram.org/delete',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not a url',
    '',
  ])('refuses %s', (url) => {
    expect(isAllowedLink(url)).toBe(false)
  })
})

describe('isAppPage', () => {
  test.each([
    [APP_URL, true],
    [`${APP_URL}#top`, true],
    ['file:///Users/me/photo.jpg', false],
    ['https://example.com/', false],
    ['garbage', false],
  ])('%s → %s', (url, expected) => {
    expect(isAppPage(url, APP_URL)).toBe(expected)
  })
})

describe('lockNavigation', () => {
  function setup() {
    const listeners = new Map<
      string,
      (event: { url: string; preventDefault: () => void }) => void
    >()
    let openHandler: (details: { url: string }) => { action: string } = () => ({ action: 'allow' })
    const openInBrowser = vi.fn()
    const contents = {
      on: (name: string, listener: never) => listeners.set(name, listener),
      setWindowOpenHandler: (handler: never) => {
        openHandler = handler
      },
    }
    lockNavigation(contents as never, APP_URL, openInBrowser)
    const navigate = (url: string) => {
      const preventDefault = vi.fn()
      listeners.get('will-navigate')?.({ url, preventDefault })
      return preventDefault.mock.calls.length > 0 ? 'blocked' : 'allowed'
    }
    return { navigate, open: (url: string) => openHandler({ url }), openInBrowser, listeners }
  }

  test('a foreign page never opens in the window', () => {
    const { navigate, openInBrowser } = setup()
    expect(navigate('https://example.com/')).toBe('blocked')
    expect(openInBrowser).not.toHaveBeenCalled()
  })

  test('a reload of the app page is allowed', () => {
    expect(setup().navigate(APP_URL)).toBe('allowed')
  })

  test('an allowed link opens in the browser, not in a new window', () => {
    const { open, openInBrowser } = setup()
    expect(open(REPO)).toEqual({ action: 'deny' })
    expect(openInBrowser).toHaveBeenCalledExactlyOnceWith(REPO)
  })

  test('any other link opens nowhere', () => {
    const { open, openInBrowser } = setup()
    expect(open('https://example.com/')).toEqual({ action: 'deny' })
    expect(openInBrowser).not.toHaveBeenCalled()
  })

  test('redirects are guarded too', () => {
    expect(setup().listeners.has('will-redirect')).toBe(true)
  })
})
