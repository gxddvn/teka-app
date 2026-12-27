import { execFile } from 'node:child_process'
import { chmod } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test as testOnAny } from 'vitest'
import { isWindows } from './windows'
import { makeTempDir, writeTree } from './temp-dir'

const SCRIPT = join(import.meta.dirname, '../../scripts/package-app.ts')
const FIRST = 'A'.repeat(40)
const SECOND = 'B'.repeat(40)
const ANOTHER = 'C'.repeat(40)

/** The Keychain is only on a Mac, and what stands in for it here is a shell script. */
const test = testOnAny.skipIf(isWindows)

/** Runs the script with a made-up Keychain and builder; gives the arguments of the builder. */
async function run(certificates: string[], wanted?: string): Promise<string> {
  const bin = await makeTempDir()
  const lines = certificates.map((line, index) => `  ${String(index + 1)}) ${line}`)
  const list = [...lines, `     ${String(lines.length)} valid identities found`].join('\n')
  await writeTree(bin, {
    security: `#!/bin/sh\ncat <<'END'\n${list}\nEND\n`,
    'electron-builder': '#!/bin/sh\necho "builder: $*"\n',
  })
  for (const name of ['security', 'electron-builder']) await chmod(join(bin, name), 0o755)
  const { stdout } = await promisify(execFile)(process.execPath, [SCRIPT, '--dir'], {
    env: {
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
      ...(wanted === undefined ? {} : { TEKA_CERTIFICATE: wanted }),
    },
  })
  return /builder: (.*)/.exec(stdout)?.[1] ?? ''
}

test('without a certificate the build is signed locally, as before', async () => {
  await expect(run([])).resolves.toBe('--mac --publish never --dir')
  const others = [`${FIRST} "Developer ID Application: X (T)"`, `${SECOND} "Self-signed"`]
  await expect(run(others)).resolves.toBe('--mac --publish never --dir')
})

test('a certificate from the Keychain is taken by its number, a renewed one too', async () => {
  const name = '"Apple Development: me@example.com (ABCDE12345)"'
  const expected = `--mac --publish never -c.mac.identity=${FIRST} --dir`
  await expect(run([`${FIRST} ${name}`])).resolves.toBe(expected)
  await expect(run([`${FIRST} ${name}`, `${SECOND} ${name}`])).resolves.toBe(expected)
})

test('with several people the owner has to choose', async () => {
  const certificates = [
    `${FIRST} "Apple Development: me@example.com (ABCDE12345)"`,
    `${ANOTHER} "Apple Development: work@example.com (XYZXY12345)"`,
  ]
  await expect(run(certificates)).rejects.toThrow('Several certificates fit')
  await expect(run(certificates, 'work@')).resolves.toContain(ANOTHER)
  await expect(run(certificates, ANOTHER)).resolves.toContain(ANOTHER)
  await expect(run(certificates, 'nobody')).rejects.toThrow('No certificate fits')
})
