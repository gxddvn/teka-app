import type { FolderProblem } from '../core/types'

/** Every text the owner sees lives here. */
export const texts = {
  appName: 'Teka',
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
  unexpectedError: 'Щось пішло не так. Спробуйте ще раз.',
} as const
