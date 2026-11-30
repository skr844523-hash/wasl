# WASL

Chat app: React + Vite client, Capacitor Android shell.

## State (Nov 29, 2026)
All third-party platform services are removed from the client. The app talks to one small
adapter layer, `src/sdk/` (db, auth, social, storage, files, realtime, push, http, useLive).
Every call goes to a WASL server whose address is `VITE_API_BASE` (or typed in on the device).
`server/` is a first working draft of that server (accounts, data with group access rules,
uploads, WebSocket realtime/presence, server-side AI proxy). It passes its own two-account test
(`cd server && npm i && npm test`). It is not deployed and the app is not pointed at it yet.

`_removed_platform/` holds the original platform code, kept only for reference. Nothing imports it.
