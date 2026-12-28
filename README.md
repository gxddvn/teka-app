<a id="english"></a>

<p align="center">
  <img src="docs/images/en/hero.webp" width="100%" alt="Teka. A folder on your disk, a topic in Telegram. Next to it the window of Teka: 17 of 37 files are in Telegram.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS%2013%20or%20later-1C8FD3?style=flat-square&logo=apple&logoColor=white" alt="macOS 13 or later">
  <img src="https://img.shields.io/badge/Apple%20silicon%20M1%2B-0C2C45?style=flat-square" alt="Apple silicon, M1 or later">
  <img src="https://img.shields.io/badge/Windows%2010%20%2B%2011-1C8FD3?style=flat-square" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/Telegram-26A5E4?style=flat-square&logo=telegram&logoColor=white" alt="Telegram">
  <img src="https://img.shields.io/badge/English%20%2B%20Ukrainian-FF9F7A?style=flat-square" alt="English and Ukrainian">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-98A5BA?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  🇬🇧 <b>English</b> &nbsp;·&nbsp; 🇺🇦 <a href="#ukrainian">Українською</a>
</p>

# Teka

Years of photos, videos and documents lie in folders and ZIPs on an old disk. You could put them into Telegram by hand, file by file, and lose count on the second evening.

**Teka does it for you.** It is an app for Mac and Windows: choose a folder and your own Telegram group, and every folder becomes a topic with its files inside. What is in Telegram already moves to a folder called `_done`, so you always see what is left. **Teka never deletes your files.**

<p align="center">
  <a href="https://github.com/gxddvn/teka-app/releases/latest"><img src="https://img.shields.io/badge/Download_for_Mac-1C8FD3?style=for-the-badge&logo=apple&logoColor=white" height="40" alt="Download for Mac"></a>
  <a href="https://github.com/gxddvn/teka-app/releases/tag/v1.1.0-windows"><img src="https://img.shields.io/badge/Download_for_Windows-1C8FD3?style=for-the-badge" height="40" alt="Download for Windows"></a>
</p>

[How it works](#how-it-works) · [Screenshots](#screenshots) · [Folders and topics](#how-folders-become-topics) · [Install](#installation) · [First launch](#first-launch) · [Good to know](#good-to-know)

## How it works

<p align="center">
  <img src="docs/images/en/steps.webp" width="100%" alt="1. Choose a folder on your computer and your group in Telegram. 2. Look at the plan: which files go to which topic. 3. Move: pause or close it at any time, it goes on from there.">
</p>

- 🗂️ **A plan first.** You see what goes where before anything is sent.
- 🖼️ **Photos and videos as they are.** A photo goes as a picture and as the original file, MP4 and MOV videos play right in the chat.
- 📦 **ZIP archives too.** Teka unpacks them and cleans up after itself.
- ♻️ **Nothing twice.** It remembers what it has sent, so a copy of a folder does not go again.
- ⏸️ **Stop whenever you like.** After a pause, a cancel or a sudden stop it goes on from the same place.
- 🔒 **Private.** No server of its own: files go from your computer straight to Telegram.

## Screenshots

<table>
<tr>
<td width="50%" align="center"><img src="docs/images/en/start.webp" alt="The first screen: a folder and a group"><br><b>Choose</b>: a folder and your group</td>
<td width="50%" align="center"><img src="docs/images/en/plan.webp" alt="The plan: which files go to which topics"><br><b>The plan</b>: what goes to which topic</td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/images/en/moving.webp" alt="Moving: 17 of 37 files are in Telegram"><br><b>Moving</b>: the glass fills up as files go</td>
<td width="50%" align="center"><img src="docs/images/en/report.webp" alt="The report: everything is in Telegram"><br><b>Done</b>: everything is in Telegram</td>
</tr>
</table>

## How folders become topics

<p align="center">
  <img src="docs/images/en/topics.webp" width="100%" alt="An example. On the left a folder on a computer: the archive Grandparents.zip, the folders Birthday 2023, Documents, Summer by the Sea and the file Recipes.pdf. On the right the topics they become in a Telegram group.">
</p>

- If the group has a topic with the same name, the files go there.
- Equal names from different archives are not mixed: the second topic is called “Photos (Family)”.
- A photo goes twice: as a picture to look at and as the original file. MP4 and MOV videos play right in the chat. Everything else goes as files.
- A folder or an archive moves to `_done` only when all its files are in Telegram, except empty ones. If something did not go, it stays in its place, and the report says why.

<details>
<summary><b>The same as a tree, with <code>_temp</code> and <code>_done</code></b></summary>
<br>

```text
My Archive/              ← you choose this folder
├── Photos/              → topic “Photos”
│   ├── 1.jpg
│   └── 2020/            → the same topic, under the caption “📁 2020”
├── Family.zip           → topics from the folders inside the archive
├── letter.pdf           → topic “My Archive”
├── _temp/               ← Teka unpacks ZIPs here and cleans up after itself
└── _done/               ← what is in Telegram already moves here
```

</details>

## Installation

### Mac

You need a Mac with Apple silicon (M1 or later) and macOS 13 or later.

1. Download `Teka-<version>.dmg` from [the latest release](https://github.com/gxddvn/teka-app/releases/latest), open it and drag Teka onto **Applications**.
2. Open Teka from Applications with a double click. macOS will say **“Teka” Not Opened**, because the app has no paid Apple certificate. Press **Done**, not **Move to Trash**.
3. Open the Apple menu → **System Settings** → **Privacy & Security** and scroll down to **Security**.
4. Press **Open Anyway** and confirm with the password of this Mac. The button stays for about an hour after step 2; if it is not there, repeat step 2.

From then on Teka opens with an ordinary double click. Apple describes the same steps in [Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac). Do this only with a file from someone you trust.

<details>
<summary><b>After an update</b></summary>
<br>

macOS may take the new version for another app. It may ask for steps 2–4 again, and for the password of your Mac for “Teka Safe Storage”: this key encrypts your Telegram sign-in. Enter the password and press **Always Allow**.

</details>

### Windows

You need Windows 10 or 11 on an ordinary computer with an Intel or AMD processor (x64). The rights of an administrator are not needed.

1. Download `Teka-<version>.exe` from [the release for Windows](https://github.com/gxddvn/teka-app/releases/tag/v1.1.0-windows). If the browser says that the file is not commonly downloaded, choose to keep it.
2. Open the file with a double click. Windows will show a blue window **Windows protected your PC**, because the app has no paid certificate. Press **More info**, then **Run anyway**.
3. Teka installs in a few seconds and opens. From then on it is on the desktop and in the Start menu.

Do this only with a file from someone you trust.

<details>
<summary><b>If Windows does not let it open at all</b></summary>
<br>

**Smart App Control** is probably on: some computers with Windows 11 have it. It stops every app without a paid certificate, and [an exception for one app is not possible](https://support.microsoft.com/kb/5008908). It can only be turned off as a whole, and then Windows guards the computer less against other unknown apps too. If you are not ready for that, Teka cannot run on this computer.

</details>

<details>
<summary><b>Update and removal</b></summary>
<br>

- **Update:** open the new `.exe` in the same way. If Teka is open, the installer asks to close it; an unfinished move goes on after the update.
- **Removal:** Windows **Settings** → **Apps** → Teka → **Uninstall**. Your files, the encrypted sign-in and the record of what was sent stay, so a Teka that is installed again does not send anything twice. To remove these too, delete the folder `%APPDATA%\Teka`.

</details>

## First launch

1. **Group.** Create your own group in Telegram and turn on topics in it: open the group → **Edit** → **Topics**. Teka does not accept channels or groups created by others.
2. **Key.** Teka asks for `api_id` and `api_hash`. You get them once, for free, at [my.telegram.org](https://my.telegram.org/apps): sign in with your phone number, create an application (App title `Teka`, Short name `tekaapp`, Platform Desktop) and copy both values into Teka.
3. **Sign-in.** Scan the QR code with your phone: Telegram → **Settings** → **Devices** → **Link Desktop Device**. If you use two-step verification, Teka asks for the password.
4. **Folder.** Choose a folder and the group, then press **Prepare**. Teka unpacks the archives and shows the plan.
5. **Move** sends what is in the plan. If you change or rename a file in the meantime, it is a new file for Teka, and it shows the plan again first.

Start with a small folder or a copy of one.

The key, the sign-in and the record of what was sent stay on this computer; the key and the sign-in are encrypted. Teka has no server of its own. Never send anyone your `api_hash` or the QR code.

The language of the window changes in its top right corner at any time.

## Good to know

> [!NOTE]
> Not tried with real files yet, only in tests: files above 2 GB, which go in parts, and files that are only in iCloud or OneDrive.
>
> Teka for Windows is new. It goes through the same tests as the one for the Mac, but has been tried by hand much less, and only on Windows 10. For Windows 11 there are only automatic tests, on a Windows server.

<details>
<summary><b>What is in Telegram already</b></summary>
<br>

Teka remembers what it has sent, on this computer and for each group separately. Teka on another computer does not know about it. A copy of a folder, even on another disk, does not go twice: the plan shows how many files are in Telegram already, and **Move** only puts them into `_done`.

- A file counts as the same only when the group, the topic, the path in it and the whole content match, and the message is still there. When in doubt, Teka sends it again.
- The same photo in two different folders goes to both topics.
- If you delete a message or a topic in Telegram, the file goes again.
- To send everything once more, tick “Send again what is already in Telegram too” in the plan.
- Files without a folder go to a topic named after the chosen folder, so in a copy with another name they are new.

</details>

<details>
<summary><b>Large files</b></summary>
<br>

A file above Telegram’s limit goes in parts of up to 2 GB: `video.mov.001`, `video.mov.002` and so on. Above them Teka writes the name of the file, the number of parts and how to join them. You do not need Teka for that:

1. Download all the parts into one folder.
2. On a Mac, open **Terminal**, type `cd` and a space, drag the folder there and press Enter. On Windows, open the folder, type `powershell` at the top, where its address is, and press Enter.
3. The message has a line for a Mac and a line for Windows. Copy yours, paste it and press Enter.

You get the same file, byte for byte. After that you can delete the parts.

So far this has been checked in tests with smaller parts, not yet with a real file above 2 GB. Before you delete such a file from your computer, join the parts once and make sure it opens.

</details>

<details>
<summary><b>Files that are only in iCloud or OneDrive</b></summary>
<br>

A Mac with **Optimize Mac Storage** turned on keeps some files only in iCloud, and Windows keeps files that are “available when online” only in OneDrive. The plan says how many there are and how much space they will take. Teka downloads archives while it prepares the folder, and the rest one by one, when it gets to each file.

- What has been downloaded stays on your disk: Teka removes nothing.
- If the cloud does not give a file, it is in the report with the reason. The rest goes on, and the folder stays in its place.
- Teka does not compare such a file with what has been sent, because it would have to download it first. In a copy of a folder it goes again.

</details>

<details>
<summary><b>Limits</b></summary>
<br>

- Telegram does not take a file above about 2 GB (4 GB with Telegram Premium) as a whole, so it goes in parts. A video in parts does not play in the chat.
- Telegram does not take empty files either. Teka names them in the plan and still moves their folder to `_done` when the rest is in Telegram.
- Only ZIP archives are unpacked. RAR and 7z go to Telegram as ordinary files. Unpack a ZIP with a password yourself.
- The computer does not fall asleep while Teka works, but a closed lid of a laptop still puts it to sleep. After that Teka goes on.
- Telegram limits the speed and sometimes asks Teka to wait. It waits by itself and shows for how long. It also waits at least a second between messages, so that Telegram does not take it for spam. The time left is approximate.
- Teka is not an official Telegram app. Telegram may restrict an account for spam, so Teka works only with your own groups and does not hurry.

</details>

## If something goes wrong

- **Log.** At the bottom of the first screen there is **Log**: what Teka did and when, without names of files, passwords or keys. It is not sent anywhere. On a Mac it lies in `~/Library/Application Support/Teka/logs`, on Windows in `%APPDATA%\Teka\logs`.
- **Sign out** with the button in Teka or in Telegram: **Settings** → **Devices**.
- **Going back to an older Teka.** It cannot read the newer record of what was sent, so it will not start anything. If `state.v1.db` lies next to `state.db` in the same place as the log, one folder up, it is a copy made before the update. Close Teka, move `state.db` to another folder together with `state.db-wal` and `state.db-shm` if they are there (all at once, or the record breaks), then rename the copy to `state.db`. It knows nothing about what was sent after the update.

## Development

How to run, check and build Teka: [docs/development.md](docs/development.md). Changes by version: [CHANGELOG.md](CHANGELOG.md). License: [MIT](LICENSE).

---

<a id="ukrainian"></a>

<p align="center">
  <img src="docs/images/uk/hero.webp" width="100%" alt="Teka. Папка на комп'ютері, гілка в Telegram. Поруч вікно Teka: у Telegram уже 17 з 37 файлів.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS%2013%20%D1%96%20%D0%BD%D0%BE%D0%B2%D1%96%D1%88%D1%96-1C8FD3?style=flat-square&logo=apple&logoColor=white" alt="macOS 13 і новіші">
  <img src="https://img.shields.io/badge/Apple%20silicon%20M1%2B-0C2C45?style=flat-square" alt="Apple silicon, M1 і новіші">
  <img src="https://img.shields.io/badge/Windows%2010%20%D1%96%2011-1C8FD3?style=flat-square" alt="Windows 10 і 11">
  <img src="https://img.shields.io/badge/Telegram-26A5E4?style=flat-square&logo=telegram&logoColor=white" alt="Telegram">
  <img src="https://img.shields.io/badge/%D0%A3%D0%BA%D1%80%D0%B0%D1%97%D0%BD%D1%81%D1%8C%D0%BA%D0%B0%20%2B%20English-FF9F7A?style=flat-square" alt="Українська та англійська">
  <a href="LICENSE"><img src="https://img.shields.io/badge/%D0%BB%D1%96%D1%86%D0%B5%D0%BD%D0%B7%D1%96%D1%8F-MIT-98A5BA?style=flat-square" alt="Ліцензія MIT"></a>
</p>

<p align="center">
  🇬🇧 <a href="#english">English</a> &nbsp;·&nbsp; 🇺🇦 <b>Українською</b>
</p>

# Teka українською

Роками фото, відео й документи лежать у папках та архівах на старому диску. Можна переносити їх у Telegram руками, файл за файлом, і вже на другий вечір збитися з ліку.

**Teka робить це за вас.** Це апка для Mac і Windows: вибираєте папку і свою групу в Telegram, і кожна папка стає гілкою (темою) з файлами всередині. Те, що вже в Telegram, переїжджає в папку `_done`, тож завжди видно, що лишилося. **Ваших файлів Teka не видаляє ніколи.**

<p align="center">
  <a href="https://github.com/gxddvn/teka-app/releases/latest"><img src="https://img.shields.io/badge/%D0%97%D0%B0%D0%B2%D0%B0%D0%BD%D1%82%D0%B0%D0%B6%D0%B8%D1%82%D0%B8_%D0%B4%D0%BB%D1%8F_Mac-1C8FD3?style=for-the-badge&logo=apple&logoColor=white" height="40" alt="Завантажити для Mac"></a>
  <a href="https://github.com/gxddvn/teka-app/releases/tag/v1.1.0-windows"><img src="https://img.shields.io/badge/%D0%97%D0%B0%D0%B2%D0%B0%D0%BD%D1%82%D0%B0%D0%B6%D0%B8%D1%82%D0%B8_%D0%B4%D0%BB%D1%8F_Windows-1C8FD3?style=for-the-badge" height="40" alt="Завантажити для Windows"></a>
</p>

[Як це працює](#як-це-працює) · [Знімки екрана](#знімки-екрана) · [Папки й гілки](#як-папки-стають-гілками) · [Встановлення](#встановлення) · [Перший запуск](#перший-запуск) · [Варто знати](#варто-знати)

## Як це працює

<p align="center">
  <img src="docs/images/uk/steps.webp" width="100%" alt="1. Виберіть папку на комп'ютері і свою групу в Telegram. 2. Перегляньте план: що в яку гілку піде. 3. Перенесіть: можна зупинити чи закрити, далі піде з того ж місця.">
</p>

- 🗂️ **Спершу план.** Видно, що куди піде, ще до відправки.
- 🖼️ **Фото й відео без втрат.** Фото йде картинкою й оригіналом-файлом, відео MP4 і MOV грають просто в чаті.
- 📦 **Архіви ZIP теж.** Teka розпаковує їх і прибирає за собою.
- ♻️ **Нічого двічі.** Вона пам'ятає, що надіслала, тому копія папки вдруге не йде.
- ⏸️ **Зупинитися можна будь-коли.** Після паузи, скасування чи раптового закриття вона продовжить із того самого місця.
- 🔒 **Приватно.** Свого сервера немає: файли йдуть з вашого комп'ютера просто в Telegram.

## Знімки екрана

<table>
<tr>
<td width="50%" align="center"><img src="docs/images/uk/start.webp" alt="Перший екран: папка і група"><br><b>Вибір</b>: папка і ваша група</td>
<td width="50%" align="center"><img src="docs/images/uk/plan.webp" alt="План: які файли в які гілки підуть"><br><b>План</b>: що в яку гілку піде</td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/images/uk/moving.webp" alt="Перенесення: у Telegram уже 17 з 37 файлів"><br><b>Перенесення</b>: склянка повнішає з кожним файлом</td>
<td width="50%" align="center"><img src="docs/images/uk/report.webp" alt="Звіт: усе в Telegram"><br><b>Готово</b>: усе в Telegram</td>
</tr>
</table>

## Як папки стають гілками

<p align="center">
  <img src="docs/images/uk/topics.webp" width="100%" alt="Приклад. Ліворуч папка на комп'ютері: архів «Бабуся і дідусь.zip», папки «День народження 2023», «Документи», «Літо на морі» і файл «Рецепти.pdf». Праворуч гілки, якими вони стають у групі Telegram.">
</p>

- Якщо гілка з такою самою назвою вже є в групі, файли підуть у неї.
- Однакові назви з різних архівів не змішуються: друга гілка зветься «Фото (Сім'я)».
- Фото йде двічі: картинкою для перегляду й оригіналом-файлом. Відео MP4 і MOV грають просто в чаті. Решта йде файлами.
- Папка чи архів переїжджає в `_done` лише тоді, коли в Telegram усі файли звідти, крім порожніх. Якщо щось не пройшло, вона лишається на місці, а причину видно у звіті.

<details>
<summary><b>Те саме деревом, разом із <code>_temp</code> і <code>_done</code></b></summary>
<br>

```text
Мій архів/               ← цю папку вибираєте
├── Фото/                → гілка «Фото»
│   ├── 1.jpg
│   └── 2020/            → у тій самій гілці, під підписом «📁 2020»
├── Сім'я.zip            → гілки з папок усередині архіву
├── лист.pdf             → гілка «Мій архів»
├── _temp/               ← сюди Teka розпаковує ZIP, потім прибирає за собою
└── _done/               ← сюди переїжджає те, що вже в Telegram
```

</details>

## Встановлення

### Mac

Потрібен Mac з Apple Silicon (M1 або новіший) і macOS 13 або новіша.

1. Завантажте `Teka-<версія>.dmg` з [останнього релізу](https://github.com/gxddvn/teka-app/releases/latest), відкрийте його й перетягніть Teka на **«Програми»** (Applications).
2. Відкрийте Teka з «Програм» подвійним кліком. macOS скаже **«Teka» не відкрито** (Not Opened), бо апка не має платного сертифіката Apple. Натисніть **«Готово»** (Done), а не «Перемістити в Смітник».
3. Відкрийте меню Apple → **«Системні параметри»** → **«Приватність і безпека»** (System Settings → Privacy & Security) і прокрутіть донизу до «Безпека».
4. Натисніть **«Все одно відкрити»** (Open Anyway) і підтвердіть паролем цього Mac. Кнопка є приблизно годину після кроку 2; якщо її немає, повторіть крок 2.

Далі Teka відкривається звичайним подвійним кліком. Те саме Apple описує в себе: [Відкриття програми для Mac від невідомого розробника](https://support.apple.com/uk-ua/guide/mac-help/mh40616/mac). Робіть так лише з файлом від людини, якій довіряєте.

<details>
<summary><b>Після оновлення</b></summary>
<br>

macOS може вважати нову версію іншою програмою. Тоді вона знову попросить кроки 2–4, а також пароль Mac для «Teka Safe Storage»: цим ключем зашифровано вхід у Telegram. Введіть пароль і натисніть **«Завжди дозволяти»** (Always Allow).

</details>

### Windows

Потрібен Windows 10 або 11 на звичайному комп'ютері з процесором Intel чи AMD (x64). Права адміністратора не потрібні.

1. Завантажте `Teka-<версія>.exe` з [релізу для Windows](https://github.com/gxddvn/teka-app/releases/tag/v1.1.0-windows). Якщо браузер скаже, що цей файл рідко завантажують, виберіть «Зберегти».
2. Відкрийте файл подвійним кліком. Windows покаже синє вікно (Windows protected your PC), бо апка не має платного сертифіката. Натисніть **«Докладніше»** (More info), а тоді кнопку, яка все одно запускає файл (Run anyway).
3. Teka встановиться за кілька секунд і відкриється. Далі вона є на робочому столі й у меню «Пуск».

Робіть так лише з файлом від людини, якій довіряєте.

<details>
<summary><b>Якщо Windows зовсім не дає відкрити</b></summary>
<br>

Мабуть, увімкнено **Smart App Control**: він є на частині комп'ютерів із Windows 11. Він зупиняє кожну апку без платного сертифіката, і [виняток для однієї апки зробити не можна](https://support.microsoft.com/kb/5008908). Його можна лише вимкнути цілком, але тоді Windows гірше захищатиме комп'ютер і від інших невідомих програм. Якщо ви до цього не готові, на цьому комп'ютері Teka не запрацює.

</details>

<details>
<summary><b>Оновлення й видалення</b></summary>
<br>

- **Оновлення:** так само відкрийте новий `.exe`. Якщо Teka відкрита, встановлювач попросить її закрити; незакінчене перенесення продовжиться після оновлення.
- **Видалення:** **«Параметри»** Windows (Settings) → **«Програми»** (Apps) → Teka → **«Видалити»** (Uninstall). Ваші файли, зашифрований вхід і журнал надісланого лишаються, тож Teka, встановлена знову, нічого не надішле двічі. Щоб прибрати і їх, видаліть папку `%APPDATA%\Teka`.

</details>

## Перший запуск

1. **Група.** У Telegram створіть свою групу й увімкніть у ній теми: відкрийте групу → **«Змінити»** → **«Теми»**. Каналів і груп, які створили інші, Teka не приймає.
2. **Ключ.** Teka попросить `api_id` та `api_hash`. Їх беруть один раз і безкоштовно на [my.telegram.org](https://my.telegram.org/apps): увійдіть за номером телефону, створіть застосунок (App title — `Teka`, Short name — `tekaapp`, Platform — Desktop) і скопіюйте обидва значення у вікно Teka.
3. **Вхід.** Відскануйте QR-код телефоном: Telegram → **Налаштування** → **Пристрої** → **Підключити пристрій**. Якщо є двоетапна перевірка, Teka спитає пароль.
4. **Папка.** Виберіть папку й групу та натисніть **«Обробити»**. Teka розпакує архіви й покаже план.
5. **«Перенести»** надсилає те, що в плані. Файл, який ви тим часом змінили або перейменували, для Teka новий; тоді вона спершу знову покаже план.

Перші рази візьміть невелику папку або її копію.

Ключ, вхід і журнал надісланого лежать лише на цьому комп'ютері, ключ і вхід зашифровані. Свого сервера в Teka немає. Нікому не надсилайте `api_hash` і QR-код.

Мову вікна можна будь-коли змінити в його правому верхньому куті.

## Варто знати

> [!NOTE]
> Ще не перевірено на справжніх файлах, лише в тестах: файли понад 2 ГБ, які йдуть частинами, і файли, що є тільки в iCloud або OneDrive.
>
> Teka для Windows нова. Вона проходить ті самі тести, що й для Mac, але руками її пробували значно менше, і лише на Windows 10. Для Windows 11 є тільки автоматичні тести на сервері з Windows.

<details>
<summary><b>Що вже в Telegram</b></summary>
<br>

Teka пам'ятає, що надіслала, на цьому комп'ютері і для кожної групи окремо. Teka на іншому комп'ютері про це не знає. Копія папки, навіть на іншому диску, вдруге не йде: план покаже, скільки файлів уже в Telegram, а **«Перенести»** просто перекладе їх у `_done`.

- Файл вважається тим самим, лише коли збігаються група, гілка, шлях у ній і весь вміст, а повідомлення досі на місці. За найменшого сумніву Teka надсилає його ще раз.
- Однакове фото у двох різних папках іде в обидві гілки.
- Видалили повідомлення чи гілку в Telegram — файл піде знову.
- Щоб надіслати все ще раз, поставте в плані галочку «Надіслати ще раз і те, що вже в Telegram».
- Файли без папки йдуть у гілку з назвою вибраної папки, тож у копії з іншою назвою вони нові.

</details>

<details>
<summary><b>Великі файли</b></summary>
<br>

Файл понад ліміт Telegram іде частинами до 2 ГБ: `відео.mov.001`, `відео.mov.002` і так далі. Над ними Teka пише назву файла, скільки частин і як їх зібрати. Сама Teka для цього не потрібна:

1. Завантажте всі частини в одну папку.
2. На Mac відкрийте **«Термінал»**, напишіть `cd` і пробіл, перетягніть туди цю папку й натисніть Enter. На Windows відкрийте цю папку, напишіть `powershell` угорі, де її адреса, і натисніть Enter.
3. У повідомленні є рядок для Mac і рядок для Windows. Скопіюйте свій, вставте й натисніть Enter.

Вийде той самий файл, байт у байт. Частини після цього можна видалити.

Поки що це перевірено в тестах на менших частинах, але не на справжньому файлі понад 2 ГБ. Перш ніж видаляти такий файл із комп'ютера, один раз зберіть частини й переконайтеся, що він відкривається.

</details>

<details>
<summary><b>Файли лише в iCloud або OneDrive</b></summary>
<br>

Mac з увімкненою **«Оптимізацією сховища»** лишає частину файлів тільки в iCloud, а Windows тримає файли, «доступні в мережі», тільки в OneDrive. План каже, скільки таких і скільки місця вони займуть. Архіви Teka завантажує, коли обробляє папку, решту — по черзі, коли доходить до кожного файла.

- Завантажене лишається на диску: Teka нічого не прибирає.
- Якщо хмара не віддала файл, він буде у звіті з причиною. Решта піде далі, а папка залишиться на місці.
- Такий файл Teka не звіряє з уже надісланим, бо для цього його треба спершу завантажити. У копії папки він піде ще раз.

</details>

<details>
<summary><b>Обмеження</b></summary>
<br>

- Файл, більший приблизно за 2 ГБ (з Telegram Premium — за 4 ГБ), Telegram цілим не приймає, тому він іде частинами. Відео з частин у чаті не грає.
- Порожніх файлів Telegram теж не приймає. Teka назве їх у плані й однаково перенесе їхню папку в `_done`, коли решта вже в Telegram.
- Розпаковуються лише архіви ZIP. RAR і 7z підуть у Telegram як звичайні файли. ZIP під паролем розпакуйте самі.
- Під час роботи комп'ютер сам не засинає, але закрита кришка ноутбука усе одно його присипляє. Після цього Teka продовжить.
- Telegram обмежує швидкість і часом просить зачекати. Teka чекає сама й показує скільки. Між повідомленнями вона теж чекає щонайменше секунду, щоб Telegram не прийняв її за спам. Час до кінця приблизний.
- Teka — неофіційна програма. За спам Telegram може обмежити акаунт, тому вона працює лише з вашими групами й не поспішає.

</details>

## Якщо щось пішло не так

- **Журнал.** Унизу першого екрана є **«Журнал»**: що й коли робила Teka, без назв файлів, паролів і ключів. Нікуди не надсилається. На Mac лежить у `~/Library/Application Support/Teka/logs`, на Windows — у `%APPDATA%\Teka\logs`.
- **Вийти** можна кнопкою в Teka або в Telegram: **Налаштування** → **Пристрої**.
- **Повернення до старішої Teka.** Нового журналу надісланого вона не прочитає, тому нічого не почне. Якщо там, де й журнал, на одну папку вище, поруч із `state.db` є `state.v1.db`, це копія, зроблена перед оновленням. Закрийте Teka, перенесіть в іншу папку `state.db` разом із `state.db-wal` та `state.db-shm`, якщо вони є (усі одразу, інакше журнал зіпсується), а тоді назвіть копію `state.db`. Про надіслане після оновлення вона не знає.

## Розробка

Як запустити, перевірити й зібрати Teka: [docs/development.md](docs/development.md) (англійською). Зміни за версіями: [CHANGELOG.md](CHANGELOG.md). Ліцензія: [MIT](LICENSE).
