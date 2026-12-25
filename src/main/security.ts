import type { Session, WebContents, WebPreferences } from 'electron'
import { links } from '../shared/links'

export const SECURE_WEB_PREFERENCES = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  webviewTag: false,
} as const satisfies WebPreferences

/** Pages the app may open in the browser: https only, this host and path or deeper. */
const ALLOWED_LINKS = ['https://github.com/gxddvn/teka-app', links.telegramApps]

export function isAllowedLink(url: string): boolean {
  const target = parseUrl(url)
  if (!target || target.protocol !== 'https:' || target.username || target.password) return false
  return ALLOWED_LINKS.some((link) => {
    const allowed = new URL(link)
    return (
      target.origin === allowed.origin &&
      (target.pathname === allowed.pathname || target.pathname.startsWith(`${allowed.pathname}/`))
    )
  })
}

/** True only for the page of the app itself; query and hash do not matter. */
export function isAppPage(url: string, appUrl: string): boolean {
  const target = parseUrl(url)
  const page = parseUrl(appUrl)
  if (!target || !page) return false
  return (
    target.protocol === page.protocol &&
    target.host === page.host &&
    target.pathname === page.pathname
  )
}

/** Keeps the window on the app page; allowed links go to the browser, the rest go nowhere. */
export function lockNavigation(
  contents: Pick<WebContents, 'on' | 'setWindowOpenHandler'>,
  appUrl: string,
  openInBrowser: (url: string) => void,
): void {
  const guard = (event: { url: string; preventDefault: () => void }) => {
    if (isAppPage(event.url, appUrl)) return
    event.preventDefault()
    if (isAllowedLink(event.url)) openInBrowser(event.url)
  }
  contents.on('will-navigate', guard)
  contents.on('will-redirect', guard)
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedLink(url)) openInBrowser(url)
    return { action: 'deny' }
  })
}

/** The app needs no camera, microphone, location or notifications from the page. */
export function denyPermissions(
  session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>,
): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.setPermissionCheckHandler(() => false)
}

function parseUrl(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null
}
