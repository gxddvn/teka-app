import type {
  AppKeyProblem,
  ChatObstacle,
  FolderProblem,
  SignInProblem,
  SkipReason,
  TelegramProblem,
  UploadIssueReason,
  UploadStop,
  UploadWait,
  WarningReason,
} from '../core/types'
import type { TopicTarget } from '../core/topic-match'
import { formatCount, formatDuration, formatNumber, formatSize } from './format'

const UNPACK_BY_HAND = 'Розпакуйте його у Finder і покладіть папку сюди.'

const SWITCH_TOPICS_ON =
  'Увімкніть їх у Telegram: відкрийте групу → «Змінити» → «Теми». Потім натисніть «Перевірити ще раз».'

const CHAT_OBSTACLES: Record<ChatObstacle, string> = {
  channel: 'Це канал, а не група. У каналах не можна створювати гілки. Виберіть групу.',
  'basic-group': `Це звичайна група, гілок у ній ще немає. ${SWITCH_TOPICS_ON}`,
  'topics-off': `У цій групі вимкнено теми, тому гілок у ній немає. ${SWITCH_TOPICS_ON}`,
  'no-topic-rights':
    'У вас немає права керувати темами в цій групі. Попросіть її власника зробити вас адміністратором із правом «Керування темами».',
  'no-file-rights':
    'У цій групі вам не дозволено надсилати файли. Попросіть адміністратора дозволити повідомлення, фото, відео й файли.',
}

/** Every text the owner sees lives here. */
export const texts = {
  appName: 'Teka',
  version: (version: string) => `Teka ${version}`,
  folder: {
    choose: 'Вибрати папку',
    chooseAnother: 'Вибрати іншу',
    emptyTitle: 'Виберіть папку з файлами',
    emptyHint: 'Або перетягніть її сюди. Teka покаже, які гілки вийдуть у Telegram.',
    dropHere: 'Відпустіть, щоб відкрити папку',
    dropOnlyOne: 'Перетягніть лише одну папку.',
    dialogMessage: 'Виберіть папку, з якої Teka зробить гілки',
    dialogButton: 'Вибрати',
    problems: {
      'not-a-folder': 'Це файл, а потрібна папка. Перетягніть папку або виберіть її кнопкою.',
      missing: 'Такої папки вже немає. Можливо, її перейменували, перенесли або видалили.',
      'no-access':
        'Немає доступу до папки. Дозвольте його в «Системні параметри → Приватність і безпека → Файли та папки».',
    } satisfies Record<FolderProblem, string>,
  },
  account: {
    connect: 'Підключити Telegram',
    notConnected: 'Telegram ще не підключено.',
    barLabel: 'Telegram',
    connecting: 'Зʼєднуюся з Telegram…',
    later: 'Пізніше',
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
    change: 'Змінити групу',
    none: 'Групу ще не вибрано',
    loading: 'Шукаю групу…',
    pickTitle: 'Куди заливати?',
    pickHint: 'Потрібна група з увімкненими темами.',
    search: 'Пошук за назвою',
    listLabel: 'Групи й канали',
    listLoading: 'Завантажую список…',
    empty: 'У цьому акаунті немає груп і каналів.',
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
    obstacles: CHAT_OBSTACLES,
    checkAgain: 'Перевірити ще раз',
  },
  plan: {
    scanning: 'Сканую папку…',
    refresh: 'Оновити',
    refreshing: 'Оновлюю…',
    listLabel: 'Гілки',
    emptyTitle: 'Немає чого заливати',
    emptyHint: 'Покладіть у цю папку файли, папки або ZIP і натисніть «Оновити».',
    emptyAllSkipped: 'Жоден файл не підійшов. Причини вказані вище.',
    columns: { topic: 'Гілка', files: 'Файли', size: 'Розмір' },
    topics: (count: number) => formatCount(count, ['гілка', 'гілки', 'гілок']),
    files: (count: number) => formatCount(count, ['файл', 'файли', 'файлів']),
    messages: (count: number) =>
      formatCount(count, ['повідомлення', 'повідомлення', 'повідомлень']),
    folderItself: 'У самій папці',
    targets: {
      new: 'нова',
      existing: 'допишемо в наявну',
      closed: 'закрита',
    } satisfies Record<TopicTarget['state'], string>,
    topicsFailed: (reason: string) => `Не вдалося перевірити гілки в групі. ${reason}`,
    topicIssuesTitle: (count: number) =>
      `Зверніть увагу: ${formatCount(count, ['гілка', 'гілки', 'гілок'])}`,
    closedTopic:
      'Гілка закрита, тому її файли не підуть. Відкрийте її в Telegram і натисніть «Оновити».',
    twinTopics: 'У групі кілька гілок із такою назвою. Допишемо в найстарішу з відкритих.',
    more: (count: number) => `і ще ${formatCount(count, ['рядок', 'рядки', 'рядків'])}`,
    skippedTitle: (count: number) =>
      `Не підуть у Telegram: ${formatCount(count, ['файл', 'файли', 'файлів'])}`,
    warningsTitle: (count: number) =>
      formatCount(count, ['попередження', 'попередження', 'попереджень']),
    skipReason: (reason: SkipReason, maxFileSize: number) =>
      ({
        empty: 'Порожній файл, Telegram такі не приймає.',
        'too-big': `Завеликий: Telegram приймає файли до ${formatSize(maxFileSize)}.`,
      })[reason],
    warningReasons: {
      'no-access': 'Немає доступу, тому не потрапить у Telegram.',
      unreadable: 'Не вдалося прочитати.',
      link: 'Це посилання на інше місце, Teka за такими не ходить.',
      'not-a-file': 'Це не звичайний файл.',
      'zip-damaged': 'Архів пошкоджений або це не ZIP.',
      'zip-encrypted': `Архів під паролем. ${UNPACK_BY_HAND}`,
      'zip-overflow': `Архів завеликий для архіватора Mac, тому список файлів у ньому неповний. ${UNPACK_BY_HAND}`,
      'zip-unsafe-path': 'Небезпечний шлях в архіві, цей файл не візьмемо.',
      'zip-unsupported': `Невідомий спосіб стиснення, цей файл не візьмемо. Розпакуйте архів у Finder.`,
    } satisfies Record<WarningReason, string>,
  },
  upload: {
    start: 'Почати',
    running: 'Заливаю в Telegram',
    keepOpen: 'Не закривайте Teka, поки йде заливка.',
    progressLabel: 'Скільки вже залито',
    files: (done: number, total: string) => `${formatNumber(done)} з ${total}`,
    bytes: (done: number, total: number) => `${formatSize(done)} з ${formatSize(total)}`,
    preparing: 'Перевіряю групу…',
    waits: {
      flood: (time: string) => `Telegram просить зачекати. Продовжу за ${time}.`,
      'no-connection': (time: string) => `Telegram не відповідає. Спробую ще раз за ${time}.`,
    } satisfies Record<UploadWait['reason'], (time: string) => string>,
    offline: 'Немає звʼязку з Telegram. Продовжу, щойно він зʼявиться.',
    time: formatDuration,
    done: 'Готово',
    stopped: 'Заливка зупинилася',
    sent: (sent: number, total: number) =>
      `Надіслано ${formatNumber(sent)} з ${formatCount(total, ['файла', 'файлів', 'файлів'])}.`,
    stays: 'Файли на диску лишилися на своїх місцях. Якщо почати ще раз, усе надішлеться вдруге.',
    toPlan: 'До плану',
    failedTitle: (count: number) =>
      `Не надіслано: ${formatCount(count, ['файл', 'файли', 'файлів'])}`,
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
      unreadable: 'Не вдалося прочитати файл.',
      'zip-damaged': 'Файл в архіві пошкоджений.',
      'no-space': 'Бракує місця на диску, щоб дістати файл з архіву.',
      'topic-closed': 'Гілка закрита. Відкрийте її в Telegram.',
      'topic-gone': 'Гілку видалили під час заливки.',
      refused: 'Telegram не прийняв цей файл.',
    } satisfies Record<UploadIssueReason, string>,
    stops: {
      ...CHAT_OBSTACLES,
      'chat-gone': 'Цієї групи вже немає серед ваших чатів.',
      'signed-out': 'Вхід у Telegram завершено. Увійдіть ще раз.',
      refused: 'Telegram кілька разів поспіль відмовився приймати файли. Спробуйте пізніше.',
    } satisfies Record<UploadStop, string>,
    crashed: 'Сталася непередбачена помилка, решта файлів не пішла.',
    closing: {
      question: 'Заливка ще триває',
      detail:
        'Якщо закрити Teka зараз, решта файлів не піде в Telegram. Файли на диску залишаться на місці.',
      keep: 'Продовжити заливку',
      close: 'Закрити і зупинити',
    },
  },
  size: formatSize,
  unexpectedError: 'Щось пішло не так. Спробуйте ще раз.',
} as const
