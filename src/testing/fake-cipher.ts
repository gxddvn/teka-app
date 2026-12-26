import type { Cipher } from '../main/secret-file'

/** Hides the text the way real encryption does, without the Keychain. */
export function fakeCipher(options: { available?: boolean; outdated?: boolean } = {}): Cipher {
  const flip = (data: Buffer) => Buffer.from(data.map((byte) => byte ^ 0x5a))
  return {
    isAvailable: () => Promise.resolve(options.available ?? true),
    encrypt: (text) =>
      Promise.resolve(Buffer.concat([Buffer.from('v1:'), flip(Buffer.from(text))])),
    decrypt: (data) =>
      data.subarray(0, 3).toString() === 'v1:'
        ? Promise.resolve({
            text: flip(data.subarray(3)).toString(),
            isOutdated: options.outdated ?? false,
          })
        : Promise.reject(new Error('Wrong key')),
  }
}
