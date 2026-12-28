import { en } from './en'
import type { OwnTexts } from './types'

const NO_ACCESS =
  'No access to the folder. Right-click it in File Explorer → Properties → Security and allow reading.'

/** The words for a text that has numbers in it. */
const here = (text: string) =>
  text.replace('iCloud', 'the cloud').replace('this Mac', 'this computer')

/** What `uk-windows.ts` says, in English. */
export const enOnWindows: OwnTexts = {
  logHint: 'What Teka did and when, without file names or passwords. Kept only on this computer.',
  folder: {
    problems: {
      'no-access': NO_ACCESS,
    },
  },
  home: { problems: { 'no-access': NO_ACCESS } },
  account: {
    signIn: {
      trust: [
        'Teka is an unofficial app that works through the Telegram API. It has no server of its own: your sign-in is stored encrypted on this computer only, and your password is not stored.',
        en.account.signIn.trust[1],
        en.account.signIn.trust[2],
      ],
      problems: {
        ended: 'The sign-in on this computer was ended from another device. Sign in again.',
      },
    },
    key: {
      safety: 'The key is stored encrypted on this computer only. Do not send it to anybody.',
      problems: {
        'no-encryption':
          'Windows did not let Teka encrypt the key, so it was not saved. Restart the computer and try again.',
      },
    },
  },
  preparing: {
    stages: { downloading: (archive) => here(en.preparing.stages.downloading(archive)) },
  },
  noSpace: {
    text: (space) => here(en.noSpace.text(space)),
  },
  plan: {
    inCloud: (count, size) => here(en.plan.inCloud(count, size)),
    warningReasons: {
      'not-downloaded':
        'It is only in the cloud and could not be downloaded. Open it in File Explorer, wait for the download and press “Prepare” again.',
      'zip-encrypted': 'The archive has a password. Unpack it yourself and put the folder here.',
      'zip-overflow':
        'The archive is too big for the Mac archiver, so its list of files is incomplete. Unpack it yourself and put the folder here.',
      'zip-unsupported':
        'Unknown compression method, this file will not be taken. Unpack the archive yourself.',
    },
  },
  moving: { fromCloud: (path) => here(en.moving.fromCloud(path)) },
  finished: {
    showFolder: 'Show in File Explorer',
    reasons: {
      'not-downloaded':
        'The file is only in the cloud, and the cloud did not hand it over. Check the internet connection and the disk space.',
    },
  },
}
