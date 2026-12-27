import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import { quietElectron } from './scripts/quiet-electron'
import { launchMode } from './src/main/launch-mode'

const CSP = {
  'default-src': "'none'",
  'script-src': "'self'",
  'style-src': "'self'",
  'img-src': "'self' data:",
  'font-src': "'self'",
  'base-uri': "'none'",
  'form-action': "'none'",
}

/** `pnpm dev` only: Vite injects inline code and talks to its own local server. */
const DEV_CSP = {
  ...CSP,
  'script-src': "'self' 'unsafe-inline'",
  'style-src': "'self' 'unsafe-inline'",
  'connect-src': "'self' ws://localhost:*",
}

function contentSecurityPolicy(): Plugin {
  let isDev = false
  return {
    name: 'teka:csp',
    configResolved(config) {
      isDev = config.command === 'serve'
    },
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: Object.entries(isDev ? DEV_CSP : CSP)
              .map(([name, value]) => `${name} ${value}`)
              .join('; '),
          },
          injectTo: 'head-prepend',
        },
      ],
    },
  }
}

// electron-vite reads the variable when it starts the app. A build starts nothing, and the probe
// keeps the usual Electron, because the Keychain would ask the owner about another one.
const startsApp = !process.argv.includes('build')
if (startsApp && process.platform === 'darwin') {
  const { isHidden, isProbe } = launchMode(process.env, true)
  if (isHidden && !isProbe) process.env['ELECTRON_EXEC_PATH'] ??= quietElectron()
}

// `TEKA_PACKED_DEMO=1 pnpm build` leaves the made-up Telegram in, to check the packed app with it.
const define = process.env['TEKA_PACKED_DEMO'] ? { 'import.meta.env.DEV': 'true' } : {}

export default defineConfig({
  main: {
    define,
    build: {
      rollupOptions: {
        input: resolve('src/main/index.ts'),
        output: {
          // Electron patches `fs` so that an .asar file looks like a folder, and the scanner would
          // miss it. The app reads the owner's files, so the build takes the unpatched `fs`.
          paths: { 'node:fs': 'original-fs', 'node:fs/promises': 'original-fs/promises' },
        },
      },
    },
  },
  preload: {
    build: {
      // A sandboxed preload can only be one bundled CommonJS file.
      externalizeDeps: false,
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react(), contentSecurityPolicy()],
    build: {
      rollupOptions: { input: resolve('src/renderer/index.html') },
      // Small pieces of the font would turn into `data:` links, and the policy above refuses them.
      assetsInlineLimit: 0,
    },
  },
})
