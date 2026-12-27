import { defineConfig } from 'vitest/config'

/** `pnpm test:crash`: kills the app at every step. Starts hundreds of processes, so it is apart. */
export default defineConfig({
  test: {
    name: 'crash',
    environment: 'node',
    include: ['src/testing/crash/*.slow.ts'],
  },
})
