import type { OwnTexts } from './types'
import { uk } from './uk'

const NO_ACCESS =
  'Немає доступу до папки. Клацніть її у Провіднику правою кнопкою → «Властивості» → «Безпека» і дозвольте читання.'

/** The words for a text that has numbers in it. */
const here = (text: string) =>
  text
    .replace('з iCloud', 'з хмари')
    .replace('в iCloud', 'у хмарі')
    .replace('цей Mac', 'цей компʼютер')

/**
 * What Teka says in another way on Windows: the Mac, its Finder, Keychain and settings are not
 * there, and the cloud may be OneDrive as well as iCloud. Everything else is the same.
 */
export const ukOnWindows: OwnTexts = {
  logHint: 'Що й коли робила Teka: без назв файлів і без паролів. Лежить лише на цьому компʼютері.',
  folder: {
    problems: {
      'no-access': NO_ACCESS,
    },
  },
  home: { problems: { 'no-access': NO_ACCESS } },
  account: {
    signIn: {
      trust: [
        'Teka — неофіційна програма, працює через Telegram API. Свого сервера в неї немає: вхід зберігається зашифрованим лише на цьому компʼютері, пароль не зберігається.',
        uk.account.signIn.trust[1],
        uk.account.signIn.trust[2],
      ],
      problems: {
        ended: 'Вхід на цьому компʼютері завершено з іншого пристрою. Увійдіть ще раз.',
      },
    },
    key: {
      safety:
        'Ключ зберігається лише на цьому компʼютері і в зашифрованому вигляді. Нікому його не надсилайте.',
      problems: {
        'no-encryption':
          'Windows не дала зашифрувати ключ, тому його не збережено. Перезапустіть компʼютер і спробуйте ще раз.',
      },
    },
  },
  preparing: {
    stages: { downloading: (archive) => here(uk.preparing.stages.downloading(archive)) },
  },
  noSpace: {
    text: (space) => here(uk.noSpace.text(space)),
  },
  plan: {
    inCloud: (count, size) => here(uk.plan.inCloud(count, size)),
    warningReasons: {
      'not-downloaded':
        'Лежить лише у хмарі, і завантажити не вдалося. Відкрийте у Провіднику, дочекайтеся завантаження й натисніть «Обробити» ще раз.',
      'zip-encrypted': 'Архів під паролем. Розпакуйте його самостійно й покладіть папку сюди.',
      'zip-overflow':
        'Архів завеликий для архіватора Mac, тому список файлів у ньому неповний. Розпакуйте його самостійно й покладіть папку сюди.',
      'zip-unsupported':
        'Невідомий спосіб стиснення, цей файл не візьмемо. Розпакуйте архів самостійно.',
    },
  },
  moving: { fromCloud: (path) => here(uk.moving.fromCloud(path)) },
  finished: {
    showFolder: 'Показати у Провіднику',
    reasons: {
      'not-downloaded':
        'Файл лежить лише у хмарі, і вона його не віддала. Перевірте інтернет і місце на диску.',
    },
  },
}
