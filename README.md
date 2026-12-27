<p align="center">
  <img src="docs/images/en/hero.webp" width="100%" alt="Teka. A folder on your Mac, a topic in Telegram. Next to it the window of Teka: 17 of 37 files are in Telegram.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS%2013%20or%20later-1C8FD3?style=flat-square&logo=apple&logoColor=white" alt="macOS 13 or later">
  <img src="https://img.shields.io/badge/Apple%20silicon%20M1%2B-0C2C45?style=flat-square" alt="Apple silicon, M1 or later">
  <img src="https://img.shields.io/badge/Telegram-26A5E4?style=flat-square&logo=telegram&logoColor=white" alt="Telegram">
  <img src="https://img.shields.io/badge/English%20%2B%20Ukrainian-FF9F7A?style=flat-square" alt="English and Ukrainian">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-98A5BA?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  🇬🇧 <b>English</b> &nbsp;·&nbsp; 🇺🇦 <a href="README.uk.md">Українською</a>
</p>

# Teka

Years of photos, videos and documents lie in folders and ZIPs on an old disk. You could put them into Telegram by hand, file by file, and lose count on the second evening.

**Teka does it for you.** It is a Mac app: choose a folder and your own Telegram group, and every folder becomes a topic with its files inside. What is in Telegram already moves to a folder called `_done`, so you always see what is left. **Teka never deletes your files.**

<p align="center">
  <a href="https://github.com/gxddvn/teka-app/releases/latest"><img src="https://img.shields.io/badge/Download_for_Mac-1C8FD3?style=for-the-badge&logo=apple&logoColor=white" height="40" alt="Download for Mac"></a>
</p>

[How it works](#how-it-works) · [Screenshots](#screenshots) · [Folders and topics](#how-folders-become-topics) · [Install](#installation) · [First launch](#first-launch) · [Good to know](#good-to-know)

## How it works

<p align="center">
  <img src="docs/images/en/steps.webp" width="100%" alt="1. Choose a folder on your Mac and your group in Telegram. 2. Look at the plan: which files go to which topic. 3. Move: pause or close it at any time, it goes on from there.">
</p>

- 🗂️ **A plan first.** You see what goes where before anything is sent.
- 🖼️ **Photos and videos as they are.** A photo goes as a picture and as the original file, MP4 and MOV videos play right in the chat.
- 📦 **ZIP archives too.** Teka unpacks them and cleans up after itself.
- ♻️ **Nothing twice.** It remembers what it has sent, so a copy of a folder does not go again.
- ⏸️ **Stop whenever you like.** After a pause, a cancel or a sudden stop it goes on from the same place.
- 🔒 **Private.** No server of its own: files go from your Mac straight to Telegram.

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
  <img src="docs/images/en/topics.webp" width="100%" alt="An example. On the left a folder on a Mac: the archive Grandparents.zip, the folders Birthday 2023, Documents, Summer by the Sea and the file Recipes.pdf. On the right the topics they become in a Telegram group.">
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

## First launch

1. **Group.** Create your own group in Telegram and turn on topics in it: open the group → **Edit** → **Topics**. Teka does not accept channels or groups created by others.
2. **Key.** Teka asks for `api_id` and `api_hash`. You get them once, for free, at [my.telegram.org](https://my.telegram.org/apps): sign in with your phone number, create an application (App title `Teka`, Short name `tekaapp`, Platform Desktop) and copy both values into Teka.
3. **Sign-in.** Scan the QR code with your phone: Telegram → **Settings** → **Devices** → **Link Desktop Device**. If you use two-step verification, Teka asks for the password.
4. **Folder.** Choose a folder and the group, then press **Prepare**. Teka unpacks the archives and shows the plan.
5. **Move** sends what is in the plan. If you change or rename a file in the meantime, it is a new file for Teka, and it shows the plan again first.

Start with a small folder or a copy of one.

The key, the sign-in and the record of what was sent stay on this Mac; the key and the sign-in are encrypted. Teka has no server of its own. Never send anyone your `api_hash` or the QR code.

The language of the window changes in its top right corner at any time.

## Good to know

> [!NOTE]
> Not tried with real files yet, only in tests: files above 2 GB, which go in parts, and files that are only in iCloud.

<details>
<summary><b>What is in Telegram already</b></summary>
<br>

Teka remembers what it has sent, on this Mac and for each group separately. A copy of a folder, even on another disk, does not go twice: the plan shows how many files are in Telegram already, and **Move** only puts them into `_done`.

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
2. Open **Terminal**, type `cd` and a space, drag the folder there and press Enter.
3. Paste the line from the message and press Enter. For example:

```bash
cat 'video.mov'.[0-9][0-9][0-9] > 'video.mov'
```

You get the same file, byte for byte. After that you can delete the parts.

So far this has been checked in tests with smaller parts, not yet with a real file above 2 GB. Before you delete such a file from your Mac, join the parts once and make sure it opens.

</details>

<details>
<summary><b>Files that are only in iCloud</b></summary>
<br>

A Mac with **Optimize Mac Storage** turned on keeps some files only in iCloud. The plan says how many there are and how much space they will take. Teka downloads archives while it prepares the folder, and the rest one by one, when it gets to each file.

- What has been downloaded stays on your Mac: Teka removes nothing.
- If iCloud does not give a file, it is in the report with the reason. The rest goes on, and the folder stays in its place.
- Teka does not compare such a file with what has been sent, because it would have to download it first. In a copy of a folder it goes again.

</details>

<details>
<summary><b>Limits</b></summary>
<br>

- Telegram does not take a file above about 2 GB (4 GB with Telegram Premium) as a whole, so it goes in parts. A video in parts does not play in the chat.
- Telegram does not take empty files either. Teka names them in the plan and still moves their folder to `_done` when the rest is in Telegram.
- Only ZIP archives are unpacked. RAR and 7z go to Telegram as ordinary files. Unpack a ZIP with a password yourself in Finder.
- Your Mac does not fall asleep while Teka works, but a closed MacBook lid still puts it to sleep. After that Teka goes on.
- Telegram limits the speed and sometimes asks Teka to wait. It waits by itself and shows for how long. It also waits at least a second between messages, so that Telegram does not take it for spam. The time left is approximate.
- Teka is not an official Telegram app. Telegram may restrict an account for spam, so Teka works only with your own groups and does not hurry.

</details>

## If something goes wrong

- **Log.** At the bottom of the first screen there is **Log**: what Teka did and when, without names of files, passwords or keys. It lies in `~/Library/Application Support/Teka/logs` and is not sent anywhere.
- **Sign out** with the button in Teka or in Telegram: **Settings** → **Devices**.
- **Going back to an older Teka.** It cannot read the newer record of what was sent, so it will not start anything. If `state.v1.db` lies next to `state.db` in `~/Library/Application Support/Teka`, it is a copy made before the update. Close Teka, move `state.db` to another folder together with `state.db-wal` and `state.db-shm` if they are there (all at once, or the record breaks), then rename the copy to `state.db`. It knows nothing about what was sent after the update.

## Development

How to run, check and build Teka: [docs/development.md](docs/development.md). Changes by version: [CHANGELOG.md](CHANGELOG.md). License: [MIT](LICENSE).
