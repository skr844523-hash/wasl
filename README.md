# WASL (وصل)

Arabic-first chat app: React + Vite web client, Capacitor Android shell.

## Architecture (current, since Nov 30, 2026)

The app runs entirely on the owner's own services. There is no separate server to deploy
and no `VITE_API_BASE` — the client talks directly to Firebase, Cloudinary, and a few
small Vercel serverless functions.

- **Auth**: Firebase Authentication (email/password + Google) in project `wasl-5adea`.
- **Data + realtime**: Firebase Realtime Database (chats, messages, channels, stories,
  message requests, contacts, presence/typing). Security rules live in
  `firebase/database.rules.json` and must be published to the project.
- **Media**: Cloudinary (free plan) — unsigned upload preset, images/video/voice/files.
- **Push**: FCM via `api/push.js` on Vercel (service-account credentials in Vercel env).
- **AI**: Gemini translate/improve with the admin's own key, stored on-device only.
- **Web deploy**: Vercel project `wasl` → https://wasl-iota-six.vercel.app
- **Android**: Capacitor; APKs ship as GitHub Releases on `skr844523-hash/wasl`,
  with an in-app updater.

The old standalone Node draft backend lives in `_removed_platform/server-legacy/` for
reference only — nothing imports it. `_removed_platform/` also holds the original
third-party platform code, kept for reference.

## Docs

- `README-SETUP.ar.md` — Firebase setup and admin account (Arabic).
- `HANDOVER.ar.md` — full buyer handover: architecture, accounts, deploy/build steps, tests (Arabic).
