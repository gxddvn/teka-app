// Draws the banner and the two explaining pictures of the README into docs/images, in both languages.
// Shows nothing on the screen. Run it again when the words or the screenshots change:
//   node scripts/readme-pictures/draw.mjs
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PICTURES = { hero: 920, steps: 640, topics: 980 }
const WIDTH = 2000

if (process.versions.electron === undefined) {
  const { quietElectron } = await import('../quiet-electron.ts')
  const { status } = spawnSync(quietElectron(), [fileURLToPath(import.meta.url)], {
    stdio: 'inherit',
  })
  process.exit(status ?? 1)
}

const { app, BrowserWindow } = await import('electron')

async function draw() {
  await app.whenReady()
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  // The commands below wait forever for a window that has no page yet.
  await window.loadURL('about:blank')
  const { debugger: page } = window.webContents
  page.attach()
  // Without this the corners outside the rounded edge would be white on a dark page.
  await page.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 },
  })
  for (const language of ['en', 'uk'])
    for (const [picture, height] of Object.entries(PICTURES)) {
      await page.sendCommand('Emulation.setDeviceMetricsOverride', {
        width: WIDTH,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await window.loadURL('about:blank')
      await window.loadURL(new URL(`page.html#${picture}-${language}`, import.meta.url).href)
      await window.webContents.executeJavaScript(
        'Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]).then(() => null)',
      )
      const { data } = await page.sendCommand('Page.captureScreenshot', {
        format: 'webp',
        quality: 92,
        clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 },
      })
      const file = new URL(`../../docs/images/${language}/${picture}.webp`, import.meta.url)
      writeFileSync(file, Buffer.from(data, 'base64'))
      console.log(fileURLToPath(file))
    }
}

draw().then(
  () => app.exit(0),
  (error) => {
    console.error(error)
    app.exit(1)
  },
)
