import type { FolderProblem, SkipReason, WarningReason } from '../core/types'
import { formatCount, formatSize } from './format'

const UNPACK_BY_HAND = 'Розпакуйте його у Finder і покладіть папку сюди.'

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
  size: formatSize,
  unexpectedError: 'Щось пішло не так. Спробуйте ще раз.',
} as const
