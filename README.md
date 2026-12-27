<p align="center">
  <img src="docs/images/logo.png" width="128" height="128" alt="">
</p>

<h1 align="center">Teka</h1>

<p align="center">
  A Mac app that moves a folder of files into your own Telegram group, one topic per folder.
</p>

<p align="center">
  <b>English</b> · <a href="README.uk.md">Українська</a>
</p>

<p align="center">
  <img src="docs/images/en/moving.webp" width="820" alt="Teka is moving folders to Telegram: 17 of 37 files are there">
</p>

Every folder becomes a topic, and its files go inside. What is in Telegram already moves to a folder called `_done`, so you always see what is left. **Teka never deletes your files.**

## How it works

| 1. Choose | 2. Look at the plan | 3. Move |
| --- | --- | --- |
| ![The first screen: a folder and a group](docs/images/en/start.webp) | ![The plan: which files go where](docs/images/en/plan.webp) | ![The report: everything is in Telegram](docs/images/en/report.webp) |
| A folder on your Mac and your group in Telegram. **Prepare** unpacks the ZIPs. | What goes to which topic. Nothing has been sent yet. | You can pause, cancel or close Teka. It goes on from the same place later. |

## Installation

You need a Mac with Apple silicon (M1 or later) and macOS 13 or later.

1. Open `Teka-<version>.dmg` and drag Teka onto **Applications**.
2. Open Teka from Applications with a double click. macOS will say **“Teka” Not Opened**, because the app has no paid Apple certificate. Press **Done**, not **Move to Trash**.
3. Open the Apple menu → **System Settings** → **Privacy & Security** and scroll down to **Security**.
4. Press **Open Anyway** and confirm with the password of this Mac. The button stays for about an hour after step 2; if it is not there, repeat step 2.

From then on Teka opens with an ordinary double click. Apple describes the same steps in [Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac). Do this only with a file from someone you trust.

**After an update** macOS may take the new version for another app. It may ask for steps 2–4 again, and for the password of your Mac for “Teka Safe Storage”: this key encrypts your Telegram sign-in. Enter the password and press **Always Allow**.

## First launch

1. **Group.** Create your own group in Telegram and turn on topics in it: open the group → **Edit** → **Topics**. Teka does not accept channels or groups created by others.
2. **Key.** Teka asks for `api_id` and `api_hash`. You get them once, for free, at [my.telegram.org](https://my.telegram.org/apps): sign in with your phone number, create an application (App title `Teka`, Short name `tekaapp`, Platform Desktop) and copy both values into Teka.
3. **Sign-in.** Scan the QR code with your phone: Telegram → **Settings** → **Devices** → **Link Desktop Device**. If you use two-step verification, Teka asks for the password.
4. **Folder.** Choose a folder and the group, then press **Prepare**. Teka unpacks the archives and shows the plan.
5. **Move** sends what is in the plan. If you change or rename a file in the meantime, it is a new file for Teka, and it shows the plan again first.

Start with a small folder or a copy of one.

The key, the sign-in and the record of what was sent stay on this Mac; the key and the sign-in are encrypted. Teka has no server of its own. Never send anyone your `api_hash` or the QR code.

The language of the window changes in its top right corner at any time.

## How folders become topics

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

- If the group has a topic with the same name, the files go there.
- Equal names from different archives are not mixed: the second topic is called “Photos (Family)”.
- A photo goes twice: as a picture to look at and as the original file. MP4 and MOV videos play right in the chat. Everything else goes as files.
- A folder or an archive moves to `_done` only when all its files are in Telegram, except empty ones. If something did not go, it stays in its place, and the report says why.

## What is in Telegram already

Teka remembers what it has sent, on this Mac and for each group separately. A copy of a folder, even on another disk, does not go twice: the plan shows how many files are in Telegram already, and **Move** only puts them into `_done`.

- A file counts as the same only when the group, the topic, the path in it and the whole content match, and the message is still there. When in doubt, Teka sends it again.
- The same photo in two different folders goes to both topics.
- If you delete a message or a topic in Telegram, the file goes again.
- To send everything once more, tick “Send again what is already in Telegram too” in the plan.
- Files without a folder go to a topic named after the chosen folder, so in a copy with another name they are new.

## Large files

A file above Telegram’s limit goes in parts of up to 2 GB: `video.mov.001`, `video.mov.002` and so on. Above them Teka writes the name of the file, the number of parts and how to join them. You do not need Teka for that:

1. Download all the parts into one folder.
2. Open **Terminal**, type `cd` and a space, drag the folder there and press Enter.
3. Paste the line from the message and press Enter. For example:

```bash
cat 'video.mov'.[0-9][0-9][0-9] > 'video.mov'
```

You get the same file, byte for byte. After that you can delete the parts.

So far this has been checked in tests with smaller parts, not yet with a real file above 2 GB. Before you delete such a file from your Mac, join the parts once and make sure it opens.

## Files that are only in iCloud

A Mac with **Optimize Mac Storage** turned on keeps some files only in iCloud. The plan says how many there are and how much space they will take. Teka downloads archives while it prepares the folder, and the rest one by one, when it gets to each file.

- What has been downloaded stays on your Mac: Teka removes nothing.
- If iCloud does not give a file, it is in the report with the reason. The rest goes on, and the folder stays in its place.
- Teka does not compare such a file with what has been sent, because it would have to download it first. In a copy of a folder it goes again.

So far this has been checked in tests, not yet with a real file from iCloud.

## Limits

- Telegram does not take a file above about 2 GB (4 GB with Telegram Premium) as a whole, so it goes [in parts](#large-files). A video in parts does not play in the chat.
- Telegram does not take empty files either. Teka names them in the plan and still moves their folder to `_done` when the rest is in Telegram.
- Only ZIP archives are unpacked. RAR and 7z go to Telegram as ordinary files. Unpack a ZIP with a password yourself in Finder.
- Your Mac does not fall asleep while Teka works, but a closed MacBook lid still puts it to sleep. After that Teka goes on.
- Telegram limits the speed and sometimes asks Teka to wait. It waits by itself and shows for how long. It also waits at least a second between messages, so that Telegram does not take it for spam. The time left is approximate.
- Teka is not an official Telegram app. Telegram may restrict an account for spam, so Teka works only with your own groups and does not hurry.

## If something goes wrong

- **Log.** At the bottom of the first screen there is **Log**: what Teka did and when, without names of files, passwords or keys. It lies in `~/Library/Application Support/Teka/logs` and is not sent anywhere.
- **Sign out** with the button in Teka or in Telegram: **Settings** → **Devices**.
- **Going back to an older Teka.** It cannot read the newer record of what was sent, so it will not start anything. If `state.v1.db` lies next to `state.db` in `~/Library/Application Support/Teka`, it is a copy made before the update. Close Teka, move `state.db` to another folder together with `state.db-wal` and `state.db-shm` if they are there (all at once, or the record breaks), then rename the copy to `state.db`. It knows nothing about what was sent after the update.

## Development

How to run, check and build Teka: [docs/development.md](docs/development.md). Changes by version: [CHANGELOG.md](CHANGELOG.md). License: [MIT](LICENSE).
