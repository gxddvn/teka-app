# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-28

### Added

- Teka for Windows 10 and 11 (x64), with everything the Mac has, in both languages. The installer needs no rights of an administrator.
- Finds files that are only in OneDrive and downloads them when their turn comes.
- Says when a file is open in another app and offers to try again.

### Changed

- The note above the parts of a big file explains how to join them both on a Mac and on Windows.

### Known limits

- Teka for Windows has no paid certificate: Windows warns before the first opening, and with Smart App Control turned on it does not open at all.
- Not tried with real files yet, only in tests: files above 2 GB and files that are only in iCloud or OneDrive.
- Not tried on a real computer with Windows 11: for it there are only automatic tests, on a Windows server.
- A video that neither the video card nor Windows can play goes without the small picture that is seen before it is loaded.

## [1.0.0] - 2026-12-27

The first version.

### Added

- Moves a folder into your own Telegram group: a topic for every folder, captions for folders inside it.
- Unpacks ZIP archives and keeps equal names from different archives apart.
- Shows a plan before anything is sent: which files go to which topic, what does not go and why.
- Sends a photo as a picture and as the original file, and MP4 and MOV videos with a player.
- Pause, cancel, and going on from the same place after Teka was closed or stopped suddenly.
- Remembers what has been sent and does not send a copy of a folder twice.
- Sends a file above Telegram’s limit in parts, with a note on how to join them.
- Finds files that are only in iCloud and downloads them when their turn comes.
- Moves what is in Telegram to the `_done` folder and never deletes your files.
- A report at the end: what was sent, what was not and why.
- Notifications when Teka needs you and its window is out of sight.
- English and Ukrainian, with a switch that works at any time.
- Encrypted sign-in with a QR code and two-step verification.

### Known limits

- Parts of a file above 2 GB and files that are only in iCloud have been checked in tests, not yet with real files.
