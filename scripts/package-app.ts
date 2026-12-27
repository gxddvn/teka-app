/**
 * Runs `electron-builder` for `pnpm app`, all arguments go to it. Signs with the Apple Development
 * certificate from the Keychain when there is one: then every build is the same program for macOS,
 * and it does not ask again for the password of the Keychain. Otherwise the signature is local.
 * Reads only the list of certificates; the key stays in the Keychain, and `codesign` uses it.
 */
import { execFileSync, spawnSync } from 'node:child_process'

/** Lines look like `  1) 0123…CDEF "Apple Development: somebody (ABCDE12345)"`. */
const CERTIFICATE = /^\s*\d+\)\s+([0-9A-F]{40})\s+"(Apple Development: .+)"/gm

function findCertificate(): string | null {
  let list: string
  try {
    list = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
  const wanted = process.env['TEKA_CERTIFICATE'] ?? ''
  const found = [...list.matchAll(CERTIFICATE)]
    .map(([, hash = '', name = '']) => ({ hash, name }))
    .filter(({ hash, name }) => hash === wanted || name.includes(wanted))
  // A renewed certificate has the same name, and macOS takes both for the same signature.
  if (new Set(found.map(({ name }) => name)).size > 1) {
    throw new Error(
      `Several certificates fit. Set TEKA_CERTIFICATE to one of: ${found.map(({ hash }) => hash).join(', ')}`,
    )
  }
  if (wanted && found.length === 0) throw new Error('No certificate fits TEKA_CERTIFICATE')
  return found[0]?.hash ?? null
}

const certificate = findCertificate()
console.log(
  certificate
    ? 'Signing with the Apple Development certificate from the Keychain.'
    : 'No Apple Development certificate in the Keychain: the signature is local.',
)
const { status, error } = spawnSync(
  'electron-builder',
  [
    ...['--mac', '--publish', 'never'],
    ...(certificate ? [`-c.mac.identity=${certificate}`] : []),
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
)
if (error) throw error
process.exitCode = status ?? 1
