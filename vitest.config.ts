import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/{core,main,preload,shared,testing}/**/*.test.ts'],
          // Windows starts programs slowly, and a held file is tried again for a second and a half.
          testTimeout: process.platform === 'win32' ? 20_000 : 5_000,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'renderer',
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
})
