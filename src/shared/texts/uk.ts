import type {
  AppKeyProblem,
  ChatObstacle,
  FolderContents,
  FolderProblem,
  PrepareProgress,
  SignInProblem,
  SkipReason,
  SourceKind,
  StayReason,
  TelegramProblem,
  UploadIssueReason,
  UploadStop,
  UploadWait,
  WarningReason,
  WorkProblem,
} from '../../core/types'
import { joinCommand, joinCommandOnWindows } from '../../core/file-parts'
import type { TopicTarget } from '../../core/topic-match'
import { formatDuration, numberFormat } from '../format'
import type { WorkResult } from '../work-result'
import type { StopQuestion } from './types'

const plurals = new Intl.PluralRules('uk')

/** For 1, 2–4 and 5+: «1 файл», «2 файли», «5 файлів». */
type PluralForms = readonly [one: string, few: string, many: string]

/** Only the word, for a number that stands apart. */
function plural(count: number, [one, few, many]: PluralForms): string {
  const rule = plurals.select(count)
  return rule === 'one' ? one : rule === 'few' ? few : many
}

const format = numberFormat({
  locale: 'uk',
  units: ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'],
  lessThanMinute: 'менше хвилини',
  about: (time) => `приблизно ${time}`,
  minutes: 'хв',
  hours: 'год',
  days: 'д',
})

function formatCount(count: number, forms: PluralForms): string {
  return `${format.number(count)} ${plural(count, forms)}`
}

const UNPACK_BY_HAND = 'Розпакуйте його у Finder і покладіть папку сюди.'

/** `button` is what the owner presses after the group is fixed. */
function chatObstacles(button: string): Record<ChatObstacle, string> {
  const switchTopicsOn = `Увімкніть їх у Telegram: відкрийте групу → «Змінити» → «Теми». Потім натисніть «${button}».`
  return {
    channel: 'Це канал, а не група. У каналах не можна створювати гілки. Виберіть групу.',
    'not-mine': 'Цю групу створили не ви. Teka заливає лише у ваші власні групи, виберіть іншу.',
    'basic-group': `Це звичайна група, гілок у ній ще немає. ${switchTopicsOn}`,
    'topics-off': `У цій групі вимкнено теми, тому гілок у ній немає. ${switchTopicsOn}`,
    'no-topic-rights':
      'У вас немає права керувати темами в цій групі. Попросіть її власника зробити вас адміністратором із правом «Керування темами».',
    'no-file-rights':
      'У цій групі вам не дозволено надсилати файли. Попросіть адміністратора дозволити повідомлення, фото, відео й файли.',
  }
}

const FOLDER_PROBLEMS: Record<FolderProblem, string> = {
  'not-a-folder': 'Це файл, а потрібна папка. Перетягніть папку або виберіть її кнопкою.',
  missing: 'Такої папки вже немає. Можливо, її перейменували, перенесли або видалили.',
  'no-access':
    'Немає доступу до папки. Дозвольте його в «Системні параметри → Приватність і безпека → Файли та папки».',
}

const FILES: PluralForms = ['файл', 'файли', 'файлів']
const PARTS: PluralForms = ['частина', 'частини', 'частин']

/** «2 архіви, 1 папка й 5 файлів». */
function joinWords(parts: string[]): string {
  const last = parts.at(-1) ?? ''
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(', ')} й ${last}`
}

/** Every text the owner sees, in Ukrainian. `en.ts` says the same in English. */
export const uk = {
  appName: 'Teka',
  language: 'Мова',
  /** The language by its own name, so it is found from any other one. */
  languageName: 'Українська',
  version: (version: string) => `Teka ${version}`,
  log: 'Журнал',
  logHint: 'Що й коли робила Teka: без назв файлів і без паролів. Лежить лише на цьому Mac.',
  folder: {
    choose: 'Вибрати папку',
    dropHere: 'Відпустіть, щоб відкрити папку',
    dropOnlyOne: 'Перетягніть лише одну папку.',
    dialogMessage: 'Виберіть папку, з якої Teka зробить гілки',
    dialogButton: 'Вибрати',
    problems: FOLDER_PROBLEMS,
  },
  account: {
    connecting: 'Зʼєднуюся з Telegram…',
    cancel: 'Скасувати',
    signedInAs: (name: string) => `Telegram: ${name}`,
    signOut: 'Вийти',
    signOutFailed:
      'Telegram не підтвердив вихід, тож ви досі в акаунті. Перевірте інтернет і спробуйте ще раз.',
    signIn: {
      title: 'Увійдіть у Telegram',
      hint: 'Teka покаже QR-код, а ви скануєте його телефоном, як у Telegram Desktop.',
      start: 'Показати QR-код',
      scanTitle: 'Скануйте код телефоном',
      qrLabel: 'QR-код для входу в Telegram',
      scanSteps: [
        'Відкрийте Telegram на телефоні.',
        'Налаштування → Пристрої → Підключити пристрій.',
        'Наведіть камеру на цей код. Він сам оновлюється кожні пів хвилини.',
      ],
      trust: [
        'Teka — неофіційна програма, працює через Telegram API. Свого сервера в неї немає: вхід зберігається зашифрованим лише на цьому Mac, пароль не зберігається.',
        'Завершити вхід можна кнопкою «Вийти» або в Telegram: Налаштування → Пристрої.',
        'Заливайте лише у свої групи: за спам Telegram може обмежити або заблокувати акаунт.',
      ],
      problems: {
        ended: 'Вхід на цьому Mac завершено з іншого пристрою. Увійдіть ще раз.',
        'too-many': 'Забагато спроб, Telegram просить зачекати. Спробуйте за кілька хвилин.',
        failed: 'Не вдалося увійти. Перевірте інтернет і спробуйте ще раз.',
      } satisfies Record<SignInProblem, string>,
    },
    password: {
      title: 'Введіть пароль Telegram',
      why: 'У вас увімкнено двоетапну перевірку. Пароль піде лише в Telegram, Teka його не зберігає.',
      label: 'Пароль',
      hint: (hint: string) => `Підказка: ${hint}`,
      send: 'Увійти',
      checking: 'Перевіряю…',
      wrong: 'Пароль не підійшов. Спробуйте ще раз.',
    },
    key: {
      title: 'Підключіть Telegram',
      why: 'Щоб заливати файли від вашого імені, апці потрібен власний ключ. Його беруть один раз, це безкоштовно.',
      open: 'Відкрити my.telegram.org',
      steps: [
        'Відкрийте сайт Telegram і увійдіть за номером телефону. Код прийде в Telegram.',
        'Створіть застосунок: App title — Teka, Short name — tekaapp, Platform — Desktop. Решту можна не заповнювати.',
        'Скопіюйте сюди App api_id та App api_hash.',
      ],
      id: 'api_id',
      hash: 'api_hash',
      save: 'Зберегти ключ',
      change: 'Змінити ключ',
      safety:
        'Ключ зберігається лише на цьому Mac і в зашифрованому вигляді. Нікому його не надсилайте.',
      problems: {
        'bad-id': 'api_id — це число, наприклад 1234567. Перевірте, чи скопіювали саме його.',
        'bad-hash': 'api_hash — це 32 символи: цифри й літери від a до f. Скопіюйте його повністю.',
        'no-encryption':
          'Mac не дав зашифрувати ключ, тому його не збережено. Якщо зʼявився запит про Keychain, дозвольте його і спробуйте ще раз.',
        unreadable: 'Збережений ключ не вдалося розшифрувати. Введіть його ще раз.',
        rejected: 'Telegram не прийняв цей ключ. Перевірте api_id та api_hash на my.telegram.org.',
      } satisfies Record<AppKeyProblem, string>,
    },
  },
  chat: {
    choose: 'Вибрати групу',
    none: 'Групу ще не вибрано',
    noneHint: 'Потрібна ваша власна група з увімкненими темами.',
    fits: 'група з темами',
    loading: 'Шукаю групу…',
    pickTitle: 'Куди заливати?',
    pickHint: 'Тут лише групи, які створили ви. Потрібна та, де увімкнено теми.',
    search: 'Пошук за назвою',
    listLabel: 'Ваші групи',
    listLoading: 'Завантажую список…',
    empty:
      'Немає груп, які створили ви. Створіть групу в Telegram, увімкніть у ній теми й відкрийте цей список ще раз.',
    nothingFound: 'Нічого не знайдено.',
    back: 'Назад',
    kinds: {
      channel: 'канал',
      'basic-group': 'група',
      supergroup: 'група',
      withTopics: 'група з темами',
    },
    problems: {
      'no-connection': 'Немає звʼязку з Telegram. Перевірте інтернет і спробуйте ще раз.',
      'signed-out': 'Вхід у Telegram завершено. Увійдіть ще раз.',
      'chat-gone': 'Цієї групи вже немає серед ваших чатів. Виберіть іншу.',
      'too-many': 'Telegram просить зачекати. Спробуйте за хвилину.',
      failed: 'Telegram не відповів як слід. Спробуйте ще раз.',
    } satisfies Record<TelegramProblem | 'chat-gone', string>,
    retry: 'Спробувати ще раз',
    obstacles: chatObstacles('Перевірити ще раз'),
    checkAgain: 'Перевірити ще раз',
  },
  home: {
    title: 'Що і куди перенести?',
    from: 'Звідки',
    to: 'Куди',
    noFolder: 'Папку ще не вибрано',
    noFolderHint: 'Папка, куди ви складаєте архіви й папки. Її можна перетягнути сюди.',
    change: 'Змінити',
    waiting: ({ archives, folders, files }: FolderContents) => {
      const parts = [
        archives && formatCount(archives, ['архів', 'архіви', 'архівів']),
        folders && formatCount(folders, ['папка', 'папки', 'папок']),
        files && formatCount(files, FILES),
      ].filter(Boolean)
      const isOne = archives + folders + files === 1
      return `${joinWords(parts as string[])} ${isOne ? 'чекає' : 'чекають'}`
    },
    nothingWaits: 'У папці немає нових архівів, папок чи файлів.',
    dropFolder: 'Перетягніть сюди папку',
    start: 'Обробити',
    safe: 'Teka розпакує архіви в папку _temp і покаже, що в яку гілку піде. У Telegram на цьому кроці нічого не надсилається.',
    unfinished: 'Незавершене перенесення',
    unfinishedInGroup: 'У вашу групу',
    unfinishedFiles: (sent: number, total: number) => {
      if (sent === total) return 'Усе вже в Telegram, лишилося перенести його в _done'
      const left = `Лишилося надіслати ${formatCount(total - sent, FILES)}`
      return sent === 0 ? left : `${left}, ще ${format.number(sent)} уже в Telegram`
    },
    goOn: 'Продовжити',
    remembers:
      'Teka памʼятає, що вже надіслано, і вдруге цього не пошле. «Обробити» спершу покаже план.',
    problems: {
      ...FOLDER_PROBLEMS,
      'read-only':
        'Teka не може створити в цій папці свої папки _temp і _done. Перевірте, чи можна в неї записувати й чи не лежить там щось інше з такими назвами.',
      'no-journal':
        'Teka не може прочитати свій журнал: у ньому записано, що вже надіслано. Без нього файли могли б піти вдруге, тому Teka нічого не починає. Закрийте її й відкрийте знову.',
      'not-compared':
        'Схоже, щось із цієї папки вже в Telegram, але перевірити це не вдалося: немає звʼязку. Teka нічого не починає, щоб не надіслати те саме вдруге. Перевірте інтернет і спробуйте ще раз.',
      failed: 'Не вдалося обробити папку. Спробуйте ще раз.',
    } satisfies Record<WorkProblem, string>,
  },
  preparing: {
    title: 'Обробляю папку',
    stages: {
      scanning: () => 'Дивлюся, що в папці…',
      downloading: (archive) => `Завантажую з iCloud «${archive}»…`,
      unpacking: (archive) => `Розпаковую «${archive}»`,
      comparing: () => 'Звіряю з тим, що вже в Telegram…',
    } satisfies Record<PrepareProgress['stage'], (archive: string) => string>,
    bytes: (done: number, total: number) => `${format.size(done)} з ${format.size(total)}`,
    cancel: 'Скасувати',
  },
  noSpace: {
    title: 'Бракує місця на диску',
    text: ({ need, free, cloudSize }: { need: number; free: number; cloudSize: number }) => {
      const what =
        cloudSize > 0
          ? `Щоб розпакувати архіви й завантажити файли з iCloud (${format.size(cloudSize)}), потрібно`
          : 'Щоб розпакувати архіви, потрібно'
      return `${what} ${format.size(need)}, а вільно лише ${format.size(free)}. Звільніть ще ${format.size(need - free)} і перевірте знову.`
    },
    calm: 'Нічого ще не розпаковано й не надіслано.',
    free: 'вільно на диску',
    need: (need: number) => `потрібно ${format.size(need)}`,
    checkAgain: 'Перевірити ще раз',
    back: 'Назад',
  },
  plan: {
    title: 'Що куди піде',
    inTopics: (files: number, topics: number, size: number) =>
      `${plural(files, ['файл', 'файли', 'файлів'])} у ${formatCount(topics, ['гілці', 'гілках', 'гілках'])}, ${format.size(size)}`,
    willGo: (files: number, size: number) =>
      files === 0
        ? 'нових файлів'
        : `${plural(files, ['файл піде', 'файли підуть', 'файлів піде'])}, ${format.size(size)}`,
    alreadySent: (count: number) => `${format.number(count)} уже в Telegram, удруге не підуть`,
    nothingNew:
      'Усе це вже в Telegram. «Перенести» нічого не надсилатиме, лише перекладе файли в папку _done.',
    sendAgain: 'Надіслати ще раз і те, що вже в Telegram',
    topicSent: (sent: number, total: number) =>
      sent === total ? 'усе вже в Telegram' : `${format.number(sent)} уже в Telegram`,
    fileSent: 'уже в Telegram',
    sourceLabel: { archive: 'архів', folder: 'папка', loose: 'файли без папки' } satisfies Record<
      SourceKind,
      string
    >,
    staysHere: 'лишиться на місці, бо не все з нього можна надіслати',
    files: (count: number) => formatCount(count, FILES),
    targets: {
      new: 'нова гілка',
      existing: 'гілка вже є',
      closed: 'гілка закрита',
    } satisfies Record<TopicTarget['state'], string>,
    moreFiles: (count: number) => `і ще ${formatCount(count, FILES)}`,
    checkingTopics: 'Дивлюся, які гілки вже є в групі…',
    topicsFailed: (reason: string) => `Не вдалося перевірити гілки в групі. ${reason}`,
    checkAgain: 'Перевірити ще раз',
    topicIssuesTitle: (count: number) =>
      `Зверніть увагу: ${formatCount(count, ['гілка', 'гілки', 'гілок'])}`,
    closedTopic:
      'Гілка закрита, тому її файли не підуть. Відкрийте її в Telegram і натисніть «Перевірити ще раз».',
    twinTopics: 'У групі кілька гілок із такою назвою. Допишемо в найстарішу з відкритих.',
    more: (count: number) => `і ще ${formatCount(count, ['рядок', 'рядки', 'рядків'])}`,
    missingTitle: (count: number) => `Зникло з папки: ${format.number(count)}`,
    missing: 'Минулого разу це було в плані, а тепер його немає на місці. У Telegram не піде.',
    changedTitle: (count: number) => `Змінилося після відправки: ${formatCount(count, FILES)}`,
    changed: 'Це вже інша версія, тому вона йде окремо. Стара лишається в гілці.',
    inCloud: (count: number, size: number) =>
      count === 1
        ? `1 файл (${format.size(size)}) лежить лише в iCloud. Teka завантажить його на цей Mac, коли дійде до нього. На диску він і залишиться.`
        : `${formatCount(count, FILES)} (${format.size(size)}) ${plural(count, ['лежить', 'лежать', 'лежить'])} лише в iCloud. Teka завантажить їх на цей Mac по черзі, коли дійде до кожного. На диску вони й залишаться.`,
    splitTitle: (count: number) => `Підуть частинами: ${formatCount(count, FILES)}`,
    split: (parts: number, maxFileSize: number) =>
      `${formatCount(parts, PARTS)}, бо Telegram приймає файли до ${format.size(maxFileSize)}. Над ними буде підказка, як зібрати файл назад.`,
    skippedTitle: (count: number) => `Не підуть у Telegram: ${formatCount(count, FILES)}`,
    warningsTitle: (count: number) =>
      formatCount(count, ['попередження', 'попередження', 'попереджень']),
    skipReasons: {
      empty: 'Порожній файл, Telegram такі не приймає.',
    } satisfies Record<SkipReason, string>,
    warningReasons: {
      'no-access': 'Немає доступу, тому не потрапить у Telegram.',
      'in-use': 'Відкрито в іншій програмі. Закрийте її й натисніть «Обробити» ще раз.',
      unreadable: 'Не вдалося прочитати.',
      'not-downloaded':
        'Лежить лише в iCloud, і завантажити не вдалося. Відкрийте у Finder, дочекайтеся завантаження й натисніть «Обробити» ще раз.',
      link: 'Це посилання на інше місце, Teka за такими не ходить.',
      'not-a-file': 'Це не звичайний файл.',
      'zip-damaged': 'Архів пошкоджений або це не ZIP.',
      'zip-encrypted': `Архів під паролем. ${UNPACK_BY_HAND}`,
      'zip-overflow': `Архів завеликий для архіватора Mac, тому список файлів у ньому неповний. ${UNPACK_BY_HAND}`,
      'zip-unsafe-path': 'Небезпечний шлях в архіві, цей файл не візьмемо.',
      'zip-unsupported': `Невідомий спосіб стиснення, цей файл не візьмемо. Розпакуйте архів у Finder.`,
      'zip-suspicious':
        'Архів розпаковується в підозріло великий розмір, тому Teka його не чіпає. Так роблять архіви, які мають забити диск.',
    } satisfies Record<WarningReason, string>,
    emptyTitle: 'Немає чого переносити',
    emptyHint: 'Покладіть у цю папку архіви, папки або файли й натисніть «Обробити» ще раз.',
    emptyWithReasons: 'Жоден файл не підійшов. Причини вказані нижче.',
    start: 'Перенести',
    back: 'Назад',
  },
  moving: {
    title: 'Переношу в Telegram',
    paused: 'Пауза',
    pause: 'Пауза',
    resume: 'Продовжити',
    progressLabel: 'Скільки вже перенесено',
    percent: (share: number) => `${format.number(Math.floor(share * 100))}%`,
    files: (done: number, total: number) =>
      `${format.number(done)} з ${formatCount(total, ['файла', 'файлів', 'файлів'])}`,
    bytes: (done: number, total: number) => `${format.size(done)} з ${format.size(total)}`,
    topicFiles: (done: number, total: number) => `${format.number(done)} з ${format.number(total)}`,
    topicDone: (total: number) => `${formatCount(total, FILES)}, готово`,
    checking: 'Перевіряю групу…',
    pausing: 'Продовжу з цього самого місця, коли натиснете «Продовжити».',
    cancel: 'Скасувати',
    order:
      'Teka йде знизу вгору, щоб у Telegram гілки стали в цьому самому порядку. Якщо її закрити, наступного разу вона продовжить з цього місця.',
    waits: {
      flood: (time: string) => `Telegram просить зачекати. Продовжу за ${time}.`,
      'no-connection': (time: string) => `Telegram не відповідає. Спробую ще раз за ${time}.`,
    } satisfies Record<Exclude<UploadWait['reason'], 'icloud'>, (time: string) => string>,
    pace: ({ bytesPerSecond, secondsLeft }: { bytesPerSecond: number; secondsLeft: number }) =>
      `${format.size(bytesPerSecond)}/с, лишилося ${format.timeLeft(secondsLeft)}`,
    fromCloud: (path: string) => `Завантажую з iCloud: ${path}`,
    offline: 'Немає звʼязку з Telegram. Продовжу, щойно він зʼявиться.',
    time: formatDuration,
    closing: {
      question: 'Перенесення ще триває',
      detail:
        'Якщо закрити Teka зараз, решта файлів поки не піде. Teka запамʼятає це місце: відкрийте її знову й натисніть «Продовжити».',
      keep: 'Продовжити перенесення',
      stop: 'Закрити і зупинити',
    } satisfies StopQuestion,
    cancelling: {
      question: 'Скасувати перенесення?',
      detail:
        'Усе, що вже надіслано, лишиться в Telegram, а решта файлів — у вашій папці. Teka запамʼятає це місце: будь-коли пізніше натисніть «Продовжити», і піде лише решта.',
      keep: 'Не скасовувати',
      stop: 'Скасувати перенесення',
    } satisfies StopQuestion,
  },
  finished: {
    titles: {
      'all-done': 'Усе в Telegram',
      almost: 'Майже все перенесено',
      stopped: 'Перенесення зупинилося',
    } satisfies Record<WorkResult, string>,
    sent: (sent: number, total: number) =>
      `У Telegram ${format.number(sent)} з ${formatCount(total, ['файла', 'файлів', 'файлів'])}.`,
    recalled: (count: number) =>
      `${formatCount(count, FILES)} не довелося надсилати: такі самі вже були в цих гілках.`,
    tidy: 'Перенесене лежить у папці _done, папку _temp очищено.',
    outcomes: {
      moved: 'у папці _done',
      waiting: 'лишається на місці: до нього ще не дійшла черга',
    },
    stays: {
      'not-all-sent': 'лишається на місці: не все з нього в Telegram',
      changed: 'лишається на місці: після «Обробити» там щось змінилося',
      'in-use':
        'усе в Telegram, але щось із цього відкрите в іншій програмі. Закрийте її, і можна буде перенести в _done',
      'move-failed': 'усе в Telegram, але перенести в _done не вдалося',
    } satisfies Record<StayReason, string>,
    again: 'Надіслати ще раз те, що не пройшло',
    goOn: 'Продовжити',
    signIn: 'Увійти в Telegram',
    more: 'Перенести ще',
    toStart: 'До початку',
    remembers:
      'Teka памʼятає, що вже надіслано. Наступного разу з того, що лишилося на місці, піде лише решта.',
    failedTitle: (count: number) => `Не надіслано: ${formatCount(count, FILES)}`,
    waitingTitle: (count: number) => `Ще не дійшла черга: ${formatCount(count, FILES)}`,
    waiting: 'Перенесення зупинилося раніше. Файл лишається на місці.',
    // Files, and also whole folders and archives.
    changedTitle: (count: number) => `Зʼявилося або змінилося: ${format.number(count)}`,
    changed: 'Це сталося після «Обробити», тому в Telegram цього ще немає. Обробіть папку ще раз.',
    showFolder: 'Показати у Finder',
    withoutPreviewTitle: (count: number) =>
      `Без превʼю: ${formatCount(count, ['фото', 'фото', 'фото'])}`,
    withoutPreview: 'Оригінал надіслано, а зменшену картинку зробити не вдалося.',
    withoutCaptionTitle: (count: number) =>
      `Без підпису: ${formatCount(count, ['папка', 'папки', 'папок'])}`,
    withoutCaption: 'Telegram не прийняв підпис, тому файли папки йдуть одразу за попередніми.',
    reasons: {
      changed: 'Файл змінився після того, як ви побачили план.',
      missing: 'Файла вже немає на місці.',
      'no-access': 'Немає доступу до файла.',
      'in-use': 'Файл відкритий в іншій програмі, і вона не дає його прочитати. Закрийте її.',
      unreadable: 'Не вдалося прочитати файл.',
      'not-downloaded':
        'Файл лежить лише в iCloud, і iCloud його не віддав. Перевірте інтернет і місце на диску.',
      'topic-closed': 'Гілка закрита. Відкрийте її в Telegram.',
      'topic-gone': 'Гілку видалили під час перенесення.',
      refused: 'Telegram не прийняв цей файл.',
    } satisfies Record<UploadIssueReason, string>,
    stops: {
      ...chatObstacles('Продовжити'),
      'chat-gone': 'Цієї групи вже немає серед ваших чатів.',
      'signed-out': 'Вхід у Telegram завершено. Увійдіть ще раз.',
      refused: 'Telegram кілька разів поспіль відмовився приймати файли. Спробуйте пізніше.',
      crashed: 'Сталася непередбачена помилка, решта файлів не пішла.',
    } satisfies Record<UploadStop, string>,
  },
  /** Messages in the group. Everybody there reads them. */
  inTopic: {
    parts: ({ name, size, parts }: { name: string; size: number; parts: number }) =>
      [
        `🧩 ${name}`,
        `${format.size(size)}, ${formatCount(parts, PARTS)}. Telegram не приймає такий великий файл цілим.`,
        '',
        'Як зібрати його: завантажте всі частини в одну папку.',
        '',
        'На Mac відкрийте «Термінал», напишіть «cd» і пробіл, перетягніть туди цю папку й натисніть Enter. Потім вставте цей рядок і ще раз натисніть Enter:',
        joinCommand(name, parts),
        '',
        'На Windows відкрийте цю папку, напишіть «powershell» угорі, де адреса папки, і натисніть Enter. Потім вставте цей рядок і ще раз натисніть Enter:',
        joinCommandOnWindows(name, parts),
      ].join('\n'),
    /** Is not sent any more and must stay as it is: Teka looks for it in the group. */
    partsOfFirstVersion: ({ name, size, parts }: { name: string; size: number; parts: number }) =>
      [
        `🧩 ${name}`,
        `${format.size(size)}, ${formatCount(parts, PARTS)}. Telegram не приймає такий великий файл цілим.`,
        '',
        'Як зібрати його на Mac:',
        '1. Завантажте всі частини в одну папку.',
        '2. Відкрийте «Термінал», напишіть «cd» і пробіл, перетягніть туди цю папку й натисніть Enter.',
        '3. Вставте цей рядок і натисніть Enter:',
        joinCommand(name, parts),
      ].join('\n'),
  },
  /** System notifications, which come when the window is out of sight. */
  notification: {
    seeReport: 'Що лишилося й чому, видно у звіті.',
    planReady: 'План готовий',
    planHint: 'Подивіться, що куди піде, і натисніть «Перенести».',
    emptyHint: 'Подробиці видно у вікні Teka.',
    notPrepared: 'Папку не оброблено',
  },
  /** The bar at the top of the screen. */
  menu: {
    about: 'Про Teka',
    hide: 'Сховати Teka',
    hideOthers: 'Сховати інші',
    showAll: 'Показати всі',
    quit: 'Завершити Teka',
    edit: 'Редагування',
    undo: 'Скасувати',
    redo: 'Повторити',
    cut: 'Вирізати',
    copy: 'Скопіювати',
    paste: 'Вставити',
    selectAll: 'Вибрати все',
    view: 'Перегляд',
    actualSize: 'Фактичний розмір',
    zoomIn: 'Наблизити',
    zoomOut: 'Віддалити',
    fullScreen: 'На весь екран',
    window: 'Вікно',
    minimize: 'Згорнути',
    close: 'Закрити',
  },
  number: format.number,
  size: format.size,
  unexpectedError: 'Щось пішло не так. Спробуйте ще раз.',
} as const
