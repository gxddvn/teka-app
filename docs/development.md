# Development

You need Node 22.22.2 or later and pnpm, on a Mac or on Windows. On a Mac `pnpm app` also needs Xcode 26 or later, because the icon is made in Icon Composer.

```bash
pnpm install
pnpm dev:demo   # a made-up Telegram: no account, no network, the password is 1234
pnpm check      # formatting, ESLint, types, tests
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Opens the window with the **real** Telegram; changes show at once |
| `pnpm dev:demo` | The same with a made-up Telegram and data of its own |
| `TEKA_HIDDEN=1 pnpm dev` | The demo without a window on the screen, with data of its own, for automatic checks |
| `pnpm test:crash` | Kills the app at every step and checks that nothing is lost or sent twice |
| `node scripts/readme-pictures/draw.mjs` | Draws the banner and the explaining pictures of the README, without a window |
| `node scripts/walk-screens.ts <folder>` | Walks the hidden demo through every screen and saves pictures of them in both languages |
| `pnpm app` | On a Mac builds `release/mac-arm64/Teka.app` and `release/Teka-<version>.dmg`, on Windows the installer `release/Teka-<version>.exe` |

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/core` | The logic, without Electron and the network |
| `src/main` | The system and Telegram |
| `src/preload` | The bridge between the window and the system |
| `src/renderer` | The window |
| `src/shared` | Channels, and texts in both languages (`texts/uk.ts`, `en.ts`; what differs on Windows is in `uk-windows.ts`, `en-windows.ts`) |
| `src/testing` | The made-up Telegram for tests and the demo |

The rules for working with the code are in [CLAUDE.md](../CLAUDE.md) (in Ukrainian).

## Windows

The code is the same. What each system does in its own way is chosen once, in `src/main/system.ts`: small pictures of photos and videos, and files that are only in the cloud. The rules of names and paths are in `src/core/unpack-layout.ts`.

Every push to a `TEKA-BATCH-*` branch is checked on a Windows server of GitHub (`.github/workflows/check.yml`): all tests, the crash test, a walk through the packed app, and the installer, which is installed, updated and removed. The installer itself is among the files of that run, for those who are signed in to GitHub.

`build/icon-windows.png` is `build/Teka.icon` drawn by Icon Composer. After a change of the icon, make it again and scale it down to 512 × 512:

```bash
"/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool" build/Teka.icon --export-image --output-file icon.png --platform macOS --rendition Default --width 1024 --height 1024 --scale 1
```

## Permanent signature

Without a certificate every build has a signature of its own, so macOS takes each one for a different app and asks for the password again. To avoid that on your own Mac, sign the builds with one free Apple Development certificate. `pnpm app` takes it from the Keychain by itself; without a certificate the signature is local.

1. Xcode → Settings → Accounts → **+** → Apple Account, and sign in with your Apple ID.
2. Choose Personal Team → Manage Certificates… → **+** → Apple Development.
3. Run `pnpm app`. macOS asks whether `codesign` may use the key: enter the password of your Mac and press **Always Allow**.
4. The first build with the new signature asks for the password for “Teka Safe Storage” once more. Press **Always Allow** again; after that it should not ask.

- The certificate is valid for a year. Then repeat step 2.
- The name or email of the Apple ID is visible in the signature to everyone who gets the app or the `.dmg`. The key stays in your Keychain.
- On another Mac the first opening is the same, through **Open Anyway**.
- With several certificates, name the right one: `TEKA_CERTIFICATE=<email> pnpm app`.
