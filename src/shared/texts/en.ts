import { joinCommand, joinCommandOnWindows } from '../../core/file-parts'
import type { ChatObstacle, FolderProblem } from '../../core/types'
import { formatDuration, numberFormat } from '../format'
import type { Texts } from './types'

/** “1 file”, “2 files”. */
type PluralForms = readonly [one: string, other: string]

/** Only the word, for a number that stands apart. */
function plural(count: number, [one, other]: PluralForms): string {
  return count === 1 ? one : other
}

const format = numberFormat({
  locale: 'en',
  units: ['B', 'KB', 'MB', 'GB', 'TB'],
  lessThanMinute: 'less than a minute',
  about: (time) => `about ${time}`,
  minutes: 'min',
  hours: 'h',
  days: 'd',
})

function formatCount(count: number, forms: PluralForms): string {
  return `${format.number(count)} ${plural(count, forms)}`
}

const UNPACK_BY_HAND = 'Unpack it in Finder and put the folder here.'

/** `button` is what the owner presses after the group is fixed. */
function chatObstacles(button: string): Record<ChatObstacle, string> {
  const switchTopicsOn = `Turn them on in Telegram: open the group → Edit → Topics. Then press “${button}”.`
  return {
    channel: 'This is a channel, not a group. Channels cannot have topics. Choose a group.',
    'not-mine':
      'This group was not created by you. Teka uploads only to your own groups, so choose another one.',
    'basic-group': `This is an ordinary group and has no topics yet. ${switchTopicsOn}`,
    'topics-off': `Topics are turned off in this group. ${switchTopicsOn}`,
    'no-topic-rights':
      'You are not allowed to manage topics in this group. Ask its owner to make you an admin with the “Manage Topics” right.',
    'no-file-rights':
      'You are not allowed to send files to this group. Ask an admin to allow messages, photos, videos and files.',
  }
}

const FOLDER_PROBLEMS: Record<FolderProblem, string> = {
  'not-a-folder': 'This is a file, but a folder is needed. Drag a folder here or choose one.',
  missing: 'This folder is not there any more. It may have been renamed, moved or deleted.',
  'no-access':
    'No access to the folder. Allow it in System Settings → Privacy & Security → Files & Folders.',
}

const FILES: PluralForms = ['file', 'files']
const PARTS: PluralForms = ['part', 'parts']

/** “2 archives, 1 folder and 5 files”. */
function joinWords(parts: string[]): string {
  const last = parts.at(-1) ?? ''
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(', ')} and ${last}`
}

/** Every text the owner sees, in English. Has to say the same as `uk.ts`. */
export const en: Texts = {
  appName: 'Teka',
  language: 'Language',
  languageName: 'English',
  version: (version) => `Teka ${version}`,
  log: 'Log',
  logHint: 'What Teka did and when, without file names or passwords. Kept only on this Mac.',
  folder: {
    choose: 'Choose Folder',
    dropHere: 'Drop to open the folder',
    dropOnlyOne: 'Drag only one folder.',
    dialogMessage: 'Choose the folder that Teka will turn into topics',
    dialogButton: 'Choose',
    problems: FOLDER_PROBLEMS,
  },
  account: {
    connecting: 'Connecting to Telegram…',
    cancel: 'Cancel',
    signedInAs: (name) => `Telegram: ${name}`,
    signOut: 'Sign Out',
    signOutFailed:
      'Telegram did not confirm the sign-out, so you are still signed in. Check the internet connection and try again.',
    signIn: {
      title: 'Sign in to Telegram',
      hint: 'Teka will show a QR code, and you scan it with your phone, as in Telegram Desktop.',
      start: 'Show QR Code',
      scanTitle: 'Scan the code with your phone',
      qrLabel: 'QR code for signing in to Telegram',
      scanSteps: [
        'Open Telegram on your phone.',
        'Settings → Devices → Link Desktop Device.',
        'Point the camera at this code. It renews itself every half a minute.',
      ],
      trust: [
        'Teka is an unofficial app that works through the Telegram API. It has no server of its own: your sign-in is stored encrypted on this Mac only, and your password is not stored.',
        'You can end the sign-in with the “Sign Out” button or in Telegram: Settings → Devices.',
        'Upload only to your own groups: Telegram may limit or block an account for spam.',
      ],
      problems: {
        ended: 'The sign-in on this Mac was ended from another device. Sign in again.',
        'too-many': 'Too many attempts, Telegram asks you to wait. Try again in a few minutes.',
        failed: 'Could not sign in. Check the internet connection and try again.',
      },
    },
    password: {
      title: 'Enter your Telegram password',
      why: 'You have two-step verification turned on. The password goes only to Telegram, Teka does not store it.',
      label: 'Password',
      hint: (hint) => `Hint: ${hint}`,
      send: 'Sign In',
      checking: 'Checking…',
      wrong: 'The password did not work. Try again.',
    },
    key: {
      title: 'Connect Telegram',
      why: 'To upload files on your behalf, the app needs a key of its own. You get it once, and it is free.',
      open: 'Open my.telegram.org',
      steps: [
        'Open the Telegram website and sign in with your phone number. The code comes in Telegram.',
        'Create an app: App title — Teka, Short name — tekaapp, Platform — Desktop. The rest may stay empty.',
        'Copy App api_id and App api_hash here.',
      ],
      id: 'api_id',
      hash: 'api_hash',
      save: 'Save Key',
      change: 'Change Key',
      safety: 'The key is stored encrypted on this Mac only. Do not send it to anybody.',
      problems: {
        'bad-id': 'api_id is a number, such as 1234567. Check that you have copied exactly that.',
        'bad-hash': 'api_hash is 32 characters: digits and letters from a to f. Copy all of it.',
        'no-encryption':
          'The Mac did not let Teka encrypt the key, so it was not saved. If a Keychain request has appeared, allow it and try again.',
        unreadable: 'The saved key could not be decrypted. Enter it again.',
        rejected: 'Telegram did not accept this key. Check api_id and api_hash on my.telegram.org.',
      },
    },
  },
  chat: {
    choose: 'Choose Group',
    none: 'No group chosen yet',
    noneHint: 'You need a group of your own with topics turned on.',
    fits: 'group with topics',
    loading: 'Looking for the group…',
    pickTitle: 'Where to upload?',
    pickHint: 'Only the groups you have created are here. You need one with topics turned on.',
    search: 'Search by name',
    listLabel: 'Your groups',
    listLoading: 'Loading the list…',
    empty:
      'There are no groups created by you. Create a group in Telegram, turn on topics in it and open this list again.',
    nothingFound: 'Nothing found.',
    back: 'Back',
    kinds: {
      channel: 'channel',
      'basic-group': 'group',
      supergroup: 'group',
      withTopics: 'group with topics',
    },
    problems: {
      'no-connection': 'No connection to Telegram. Check the internet connection and try again.',
      'signed-out': 'The Telegram sign-in has ended. Sign in again.',
      'chat-gone': 'This group is not among your chats any more. Choose another one.',
      'too-many': 'Telegram asks you to wait. Try again in a minute.',
      failed: 'Telegram did not answer properly. Try again.',
    },
    retry: 'Try Again',
    obstacles: chatObstacles('Check Again'),
    checkAgain: 'Check Again',
  },
  home: {
    title: 'What to move and where?',
    from: 'From',
    to: 'To',
    noFolder: 'No folder chosen yet',
    noFolderHint: 'The folder where you put archives and folders. You can drag it here.',
    change: 'Change',
    waiting: ({ archives, folders, files }) => {
      const parts = [
        archives && formatCount(archives, ['archive', 'archives']),
        folders && formatCount(folders, ['folder', 'folders']),
        files && formatCount(files, FILES),
      ].filter(Boolean)
      const isOne = archives + folders + files === 1
      return `${joinWords(parts as string[])} ${isOne ? 'is' : 'are'} waiting`
    },
    nothingWaits: 'There are no new archives, folders or files in this folder.',
    dropFolder: 'Drag a folder here',
    start: 'Prepare',
    safe: 'Teka will unpack the archives into the _temp folder and show what goes to which topic. Nothing goes to Telegram yet.',
    unfinished: 'Unfinished move',
    unfinishedInGroup: 'To your group',
    unfinishedFiles: (sent, total) => {
      if (sent === total) return 'Everything is in Telegram, it only has to be moved to _done'
      const left = `${formatCount(total - sent, FILES)} left to send`
      return sent === 0 ? left : `${left}, ${format.number(sent)} already in Telegram`
    },
    goOn: 'Continue',
    remembers:
      'Teka remembers what has been sent and will not send it twice. “Prepare” shows the plan first.',
    problems: {
      ...FOLDER_PROBLEMS,
      'read-only':
        'Teka cannot create its folders _temp and _done in this folder. Check that you can write to it and that nothing else there has these names.',
      'no-journal':
        'Teka cannot read its journal of what has been sent. Without it files could go twice, so Teka does not start anything. Quit it and open it again.',
      'not-compared':
        'It looks like something from this folder is already in Telegram, but there is no connection to check that. Teka does not start anything, so as not to send the same files twice. Check the internet connection and try again.',
      failed: 'Could not prepare the folder. Try again.',
    },
  },
  preparing: {
    title: 'Preparing the folder',
    stages: {
      scanning: () => 'Looking at what is in the folder…',
      downloading: (archive) => `Downloading “${archive}” from iCloud…`,
      unpacking: (archive) => `Unpacking “${archive}”`,
      comparing: () => 'Comparing with what is already in Telegram…',
    },
    bytes: (done, total) => `${format.size(done)} of ${format.size(total)}`,
    cancel: 'Cancel',
  },
  noSpace: {
    title: 'Not enough disk space',
    text: ({ need, free, cloudSize }) => {
      const what =
        cloudSize > 0
          ? `Unpacking the archives and downloading files from iCloud (${format.size(cloudSize)}) takes`
          : 'Unpacking the archives takes'
      return `${what} ${format.size(need)}, but only ${format.size(free)} is free. Free up ${format.size(need - free)} more and check again.`
    },
    calm: 'Nothing has been unpacked or sent yet.',
    free: 'free on the disk',
    need: (need) => `${format.size(need)} needed`,
    checkAgain: 'Check Again',
    back: 'Back',
  },
  plan: {
    title: 'What goes where',
    inTopics: (files, topics, size) =>
      `${plural(files, FILES)} in ${formatCount(topics, ['topic', 'topics'])}, ${format.size(size)}`,
    willGo: (files, size) =>
      files === 0
        ? 'new files'
        : `${plural(files, ['file will go', 'files will go'])}, ${format.size(size)}`,
    alreadySent: (count) => `${format.number(count)} already in Telegram, will not go twice`,
    nothingNew:
      'All of this is already in Telegram. “Move” will not send anything, it will only put the files into the _done folder.',
    sendAgain: 'Send again what is already in Telegram too',
    topicSent: (sent, total) =>
      sent === total ? 'all in Telegram already' : `${format.number(sent)} already in Telegram`,
    fileSent: 'already in Telegram',
    sourceLabel: { archive: 'archive', folder: 'folder', loose: 'files without a folder' },
    staysHere: 'will stay in its place, because not all of it can be sent',
    files: (count) => formatCount(count, FILES),
    targets: { new: 'new topic', existing: 'topic exists', closed: 'topic closed' },
    moreFiles: (count) => `and ${formatCount(count, ['more file', 'more files'])}`,
    checkingTopics: 'Looking at which topics the group already has…',
    topicsFailed: (reason) => `Could not check the topics of the group. ${reason}`,
    checkAgain: 'Check Again',
    topicIssuesTitle: (count) => `Please note: ${formatCount(count, ['topic', 'topics'])}`,
    closedTopic:
      'The topic is closed, so its files will not go. Reopen it in Telegram and press “Check Again”.',
    twinTopics:
      'The group has several topics with this name. Files will go to the oldest one that is open.',
    more: (count) => `and ${formatCount(count, ['more row', 'more rows'])}`,
    missingTitle: (count) => `Gone from the folder: ${format.number(count)}`,
    missing:
      'It was in the plan the last time, but it is not there now. It will not go to Telegram.',
    changedTitle: (count) => `Changed after sending: ${formatCount(count, FILES)}`,
    changed: 'This is another version, so it goes separately. The old one stays in the topic.',
    inCloud: (count, size) =>
      count === 1
        ? `1 file (${format.size(size)}) is only in iCloud. Teka will download it to this Mac when its turn comes. It will stay on the disk.`
        : `${formatCount(count, FILES)} (${format.size(size)}) are only in iCloud. Teka will download them to this Mac one by one, when it gets to each of them. They will stay on the disk.`,
    splitTitle: (count) => `Will go in parts: ${formatCount(count, FILES)}`,
    split: (parts, maxFileSize) =>
      `${formatCount(parts, PARTS)}, because Telegram accepts files up to ${format.size(maxFileSize)}. A note above them will explain how to put the file back together.`,
    skippedTitle: (count) => `Will not go to Telegram: ${formatCount(count, FILES)}`,
    warningsTitle: (count) => formatCount(count, ['warning', 'warnings']),
    skipReasons: { empty: 'The file is empty, Telegram does not accept such files.' },
    warningReasons: {
      'no-access': 'No access, so it will not get to Telegram.',
      'in-use': 'Open in another app. Close that app and press “Prepare” again.',
      unreadable: 'Could not be read.',
      'not-downloaded':
        'It is only in iCloud and could not be downloaded. Open it in Finder, wait for the download and press “Prepare” again.',
      link: 'This is a link to another place, Teka does not follow such links.',
      'not-a-file': 'This is not an ordinary file.',
      'zip-damaged': 'The archive is damaged, or it is not a ZIP.',
      'zip-encrypted': `The archive has a password. ${UNPACK_BY_HAND}`,
      'zip-overflow': `The archive is too big for the Mac archiver, so its list of files is incomplete. ${UNPACK_BY_HAND}`,
      'zip-unsafe-path': 'An unsafe path in the archive, this file will not be taken.',
      'zip-unsupported':
        'Unknown compression method, this file will not be taken. Unpack the archive in Finder.',
      'zip-suspicious':
        'The archive unpacks to a suspiciously large size, so Teka leaves it alone. Archives made to fill up the disk look like this.',
    },
    emptyTitle: 'Nothing to move',
    emptyHint: 'Put archives, folders or files into this folder and press “Prepare” again.',
    emptyWithReasons: 'None of the files can go. The reasons are below.',
    start: 'Move',
    back: 'Back',
  },
  moving: {
    title: 'Moving to Telegram',
    paused: 'Paused',
    pause: 'Pause',
    resume: 'Continue',
    progressLabel: 'How much has been moved',
    percent: (share) => `${format.number(Math.floor(share * 100))}%`,
    files: (done, total) => `${format.number(done)} of ${formatCount(total, FILES)}`,
    bytes: (done, total) => `${format.size(done)} of ${format.size(total)}`,
    topicFiles: (done, total) => `${format.number(done)} of ${format.number(total)}`,
    topicDone: (total) => `${formatCount(total, FILES)}, done`,
    checking: 'Checking the group…',
    pausing: 'Teka will go on from this very place when you press “Continue”.',
    cancel: 'Cancel',
    order:
      'Teka goes from the bottom up, so that the topics in Telegram end up in this same order. If you close it, next time it will go on from this place.',
    waits: {
      flood: (time) => `Telegram asks Teka to wait. It will go on in ${time}.`,
      'no-connection': (time) => `Telegram does not answer. Teka will try again in ${time}.`,
    },
    pace: ({ bytesPerSecond, secondsLeft }) =>
      `${format.size(bytesPerSecond)}/s, ${format.timeLeft(secondsLeft)} left`,
    fromCloud: (path) => `Downloading from iCloud: ${path}`,
    offline: 'No connection to Telegram. Teka will go on as soon as it is back.',
    time: formatDuration,
    closing: {
      question: 'The move is still going on',
      detail:
        'If you close Teka now, the rest of the files will not go yet. Teka will remember this place: open it again and press “Continue”.',
      keep: 'Keep Moving',
      stop: 'Close and Stop',
    },
    cancelling: {
      question: 'Cancel the move?',
      detail:
        'Everything that has been sent will stay in Telegram, and the rest of the files will stay in your folder. Teka will remember this place: press “Continue” at any time later, and only the rest will go.',
      keep: 'Do Not Cancel',
      stop: 'Cancel the Move',
    },
  },
  finished: {
    titles: {
      'all-done': 'Everything is in Telegram',
      almost: 'Almost everything is moved',
      stopped: 'The move has stopped',
    },
    sent: (sent, total) => `${format.number(sent)} of ${formatCount(total, FILES)} in Telegram.`,
    recalled: (count) =>
      `${formatCount(count, FILES)} did not have to be sent: the same ones were already in these topics.`,
    tidy: 'What has been moved is in the _done folder, and the _temp folder has been cleared.',
    outcomes: {
      moved: 'in the _done folder',
      waiting: 'stays in its place: its turn has not come yet',
    },
    stays: {
      'not-all-sent': 'stays in its place: not all of it is in Telegram',
      changed: 'stays in its place: something in it changed after “Prepare”',
      'in-use':
        'all of it is in Telegram, but something in it is open in another app. Close that app, and it can be moved to _done',
      'move-failed': 'all of it is in Telegram, but it could not be moved to _done',
    },
    again: 'Send Again What Did Not Go',
    goOn: 'Continue',
    signIn: 'Sign In to Telegram',
    more: 'Move More',
    toStart: 'Back to Start',
    remembers:
      'Teka remembers what has been sent. Next time only the rest of what has stayed in its place will go.',
    failedTitle: (count) => `Not sent: ${formatCount(count, FILES)}`,
    waitingTitle: (count) => `Still waiting for their turn: ${formatCount(count, FILES)}`,
    waiting: 'The move stopped earlier. The file stays in its place.',
    changedTitle: (count) => `Added or changed: ${format.number(count)}`,
    changed:
      'This happened after “Prepare”, so it is not in Telegram yet. Prepare the folder again.',
    showFolder: 'Show in Finder',
    withoutPreviewTitle: (count) => `Without a preview: ${formatCount(count, ['photo', 'photos'])}`,
    withoutPreview: 'The original has been sent, but a smaller picture could not be made.',
    withoutCaptionTitle: (count) =>
      `Without a caption: ${formatCount(count, ['folder', 'folders'])}`,
    withoutCaption:
      'Telegram did not accept the caption, so the files of the folder come right after the previous ones.',
    reasons: {
      changed: 'The file changed after you had seen the plan.',
      missing: 'The file is not there any more.',
      'no-access': 'No access to the file.',
      'in-use': 'The file is open in another app, which lets nobody read it. Close that app.',
      unreadable: 'The file could not be read.',
      'not-downloaded':
        'The file is only in iCloud, and iCloud did not hand it over. Check the internet connection and the disk space.',
      'topic-closed': 'The topic is closed. Reopen it in Telegram.',
      'topic-gone': 'The topic was deleted during the move.',
      refused: 'Telegram did not accept this file.',
    },
    stops: {
      ...chatObstacles('Continue'),
      'chat-gone': 'This group is not among your chats any more.',
      'signed-out': 'The Telegram sign-in has ended. Sign in again.',
      refused: 'Telegram refused to accept files several times in a row. Try again later.',
      crashed: 'An unexpected error has happened. The rest of the files did not go.',
    },
  },
  inTopic: {
    parts: ({ name, size, parts }) =>
      [
        `🧩 ${name}`,
        `${format.size(size)}, ${formatCount(parts, PARTS)}. Telegram does not accept such a big file as a whole.`,
        '',
        'How to put it together: download all the parts into one folder.',
        '',
        'On a Mac, open Terminal, type “cd” and a space, drag that folder there and press Enter. Then paste this line and press Enter again:',
        joinCommand(name, parts),
        '',
        'On Windows, open that folder, type “powershell” at the top, where the address of the folder is, and press Enter. Then paste this line and press Enter again:',
        joinCommandOnWindows(name, parts),
      ].join('\n'),
    /** Is not sent any more and must stay as it is: Teka looks for it in the group. */
    partsOfFirstVersion: ({ name, size, parts }) =>
      [
        `🧩 ${name}`,
        `${format.size(size)}, ${formatCount(parts, PARTS)}. Telegram does not accept such a big file as a whole.`,
        '',
        'How to put it together on a Mac:',
        '1. Download all the parts into one folder.',
        '2. Open Terminal, type “cd” and a space, drag that folder there and press Enter.',
        '3. Paste this line and press Enter:',
        joinCommand(name, parts),
      ].join('\n'),
  },
  notification: {
    seeReport: 'The report shows what has stayed and why.',
    planReady: 'The plan is ready',
    planHint: 'Look at what goes where and press “Move”.',
    emptyHint: 'See the Teka window for details.',
    notPrepared: 'The folder was not prepared',
  },
  menu: {
    about: 'About Teka',
    hide: 'Hide Teka',
    hideOthers: 'Hide Others',
    showAll: 'Show All',
    quit: 'Quit Teka',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select All',
    view: 'View',
    actualSize: 'Actual Size',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    fullScreen: 'Full Screen',
    window: 'Window',
    minimize: 'Minimize',
    close: 'Close',
  },
  number: format.number,
  size: format.size,
  unexpectedError: 'Something went wrong. Try again.',
}
