# Teka

Десктопна апка для Mac: вказуєш папку і свою групу Telegram, вона розпаковує архіви в `_temp` і показує план («Обробити»), далі створює гілки (теми), заливає файли, а оброблене переносить у `_done` («Перенести»). Для власника і його сім'ї.

З власником говоримо українською, просто й коротко. Код, коментарі, назви файлів і коміти — англійською.

## Source of truth — вольт

План, задачі й рішення живуть в Obsidian-вольті, не тут. Тека у вольті має стару назву проєкту.

`$VAULT` = `/Users/gxddvn/GithubPersonal/obsidian-vault/20-projects/tg-archive-manager-bot`

| Що | Де |
|---|---|
| Що будуємо | `$VAULT/plan-v1.md` — читати першим |
| План: 39 задач у 4 батчах | `$VAULT/plan/_plan.md` |
| Задача | `$VAULT/plan/TEKA-NNN.md` — Goal, Scope, Done when, залежності |
| Статус | `$VAULT/plan/board.md`, у нотах задач статусу немає |
| Рішення | `$VAULT/decisions.md`, чинні ADR-016…022 |
| Факти про Telegram | `/Users/gxddvn/GithubPersonal/obsidian-vault/50-knowledge/integrations/telegram-bot-api-limits.md`, розділ про MTProto |

`spec.md`, `architecture.md`, `data-model.md`, `roadmap.md` описують стару ідею з ботом. За ними не будуємо.

У вольті звідси можна: рухати картки на дошці, ставити галочки й коротко писати результат у ноті задачі. Наявні ноти правимо точково, не перезаписуємо. Якщо код розходиться з ADR, спершу питаємо власника.

## Workflow

`main` ← `dev` ← `TEKA-BATCH-NN`

1. Гілка батчу створюється від свіжої `dev`. У `main` і `dev` напряму не комітимо.
2. Задачі батчу йдуть за номером, по одній. Прочитали ноту, перенесли картку в «In Progress», зробили, перевірили «Done when», прогнали `pnpm check`.
3. Кожна задача має свій коміт або кілька, чужого в них немає. Після коміту картка йде в «Done», беремо наступну.
4. Щось блокує — картка в «Blocked», причина в ноті, далі задачі, які від неї не залежать.
5. Батч закрито: пушимо гілку й відкриваємо PR у `dev`. Зливає власник. `gh` на цьому Mac немає, тож даємо посилання `https://github.com/gxddvn/teka-app/compare/dev...TEKA-BATCH-NN?expand=1` з готовими назвою та описом.

Формат коміту: `<type>(TEKA-NNN): <past-tense description>`, англійською, в один рядок; `type`: feat | fix | ref | chore | docs | test. Без `Co-Authored-By` і без згадок Claude в комітах і PR.

## Rules

- Стек: Electron, TypeScript, React, `@mtcute/node`, SQLite, `yauzl`. Пакетний менеджер — pnpm, Node 22+.
- Логіка живе в `src/core` і не знає про Electron та мережу, тому тестується без них.
- Файли власника не видаляємо ніколи. Апка лише переносить їх у `_done` і чистить у `_temp` те, що сама розпакувала.
- Тести працюють на тимчасових папках і фейковому Telegram. У справжній Telegram нічого не надсилаємо без згоди власника.
- `api_id`, `api_hash`, сесія, пароль і номер телефону не потрапляють у код, логи, тести й коміти. Вводить їх лише власник.
- Тексти інтерфейсу — українською, в одному файлі.
- **Перед власником нічого не відкриваємо:** ні вікон Teka, ні Finder, ні образів `.dmg`. Teka, яку запускає сесія Claude, сама ховається й бере вигаданий Telegram і порожню теку `teka-hidden` (`src/main/launch-mode.ts`, за змінною `CLAUDECODE`). Екран дивимося через порт: `pnpm dev --remoteDebuggingPort <порт>`, у виводі має бути `hidden: window`. Окремі дані для перевірки: `-- --user-data-dir=<тека>`.
- `/Applications/Teka.app` не чіпаємо: команда `open` вивела б наперед вікно, яке вже відкрив власник. Показати вікно (`env -u CLAUDECODE pnpm dev:demo`) можна лише тоді, коли власник сам про це попросив.

## Commands

| Команда | Що робить |
|---|---|
| `pnpm install` | ставить пакети; сам Electron завантажується при першому `pnpm dev` |
| `pnpm dev` | відкриває вікно Teka, зміни у вікні видно одразу; у сесії Claude — приховане демо |
| `pnpm dev:demo` | те саме з вигаданим Telegram: окремі дані, без акаунта й мережі, пароль `1234`; надіслане пам'ятає між запусками |
| `pnpm check` | усі перевірки паралельно: формат, ESLint, типи, тести |
| `pnpm format` | форматує код |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | кожна перевірка окремо |
| `pnpm test:crash` | вбиває апку на кожному кроці й перевіряє, що нічого не зникло і не подвоїлося; пів хвилини |
| `pnpm build` | збирає код у `out/` |
| `pnpm probe` | проба TEKA-025 у **справжньому** Telegram, лише зі згоди власника й коли Teka закрита |
| `pnpm app` | збирає `release/mac-arm64/Teka.app` і `release/Teka-<версія>.dmg` для іншого Mac; потрібен Xcode 26+, бо іконка у форматі Icon Composer (`build/Teka.icon`); підписує сертифікатом Apple Development із Keychain, якщо він є |

Telegram: `src/core/telegram.ts` — межа, `src/main/telegram` — `mtcute`, `src/testing` — фейк для тестів і `dev:demo`.

Теки: `src/core` — логіка, `src/shared` — спільне для вікна й системи (канали, тексти), `src/main` — система, `src/preload` — місток, `src/renderer` — вікно. `core` і `shared` не імпортують Electron і мережу, це перевіряє ESLint.

dev-policy.default-mode: standard
dev-policy.gates: pnpm check
