# Matchbase for iPhone and Android

The native Matchbase app, built with Expo (SDK 57) and React Native, for iPhone and Android. One app serves both sides:

- **Candidates:** Discover jobs with a two-way fit, apply, track applications, answer employers' questions, respond to invitations and interviews, keep availability current, and control privacy (marketplace visibility is off unless you turn it on).
- **Employers:** dashboard, jobs → applicants → candidate detail with explainable compatibility, request missing information, move stages, shortlist, notes, schedule interviews, notifications, and organisation switching. Larger tools (simulator, workforce puzzle, analytics, team, billing, settings) open the web dashboard.

People with both a candidate profile and an organisation membership can switch mode under Profile or More.

The app talks to the Next.js app in the repo root through its JSON API (`/api/v1`). It has no server code of its own and stores nothing except the session token.

> **Status:** moved into the main Matchbase repository on 2026-12-18 and connected to the current API. Verified with `tsc`, `expo lint`, and JavaScript bundles for both iOS and Android (`expo export --platform ios|android --no-bytecode`). It has **not** been run on a simulator, emulator or physical device yet. Treat the first run on a phone as the first real device test.
>
> **Sign-in:** on the live site the app signs in with your Matchbase email and password (Supabase Auth). It keeps the short-lived access token and a refresh token in the device keychain/keystore and renews the access token automatically. Google sign-in is not in the app yet.

## Run it on your iPhone (Expo Go)

You need a Mac and an iPhone on the same Wi-Fi network, a current Node.js LTS, and the free **Expo Go** app from the App Store. Expo Go must support SDK 57; if it says the project is incompatible, update Expo Go.

1. **Start the web app so your phone can reach it.** From the repo root:

   ```bash
   npm install
   npm run dev -- -H 0.0.0.0     # listens on all interfaces, port 3000
   ```

2. **Find your Mac's LAN IP:**

   ```bash
   ipconfig getifaddr en0         # e.g. 192.168.1.23 (try en1 if empty)
   ```

3. **Point the app at it.** In `mobile/`, copy `.env.example` to `.env` and set:

   ```bash
   EXPO_PUBLIC_API_URL=http://192.168.1.23:3000
   ```

   If you leave it blank, the app assumes the web app runs on port 3000 of the same machine as the Expo dev server, which usually works too. Restart Expo after changing `.env`.

4. **Start Expo:**

   ```bash
   cd mobile
   npm install
   npx expo start
   ```

5. **Open it:** scan the QR code with the iPhone Camera app and open it in Expo Go. Allow **Local Network** access when iOS asks — without it the phone can't reach your Mac.

6. **Sign in** with a demo persona (Maya Chen for employer, Sam Rivera for candidate), or with a seeded account and the password `matchbase-demo`. Persona sign-in only appears while the web app is in demo mode.

If the app can't reach the server it says so and shows the URL it tried. Check that both devices are on the same network, that the web app was started with `-H 0.0.0.0`, that the IP is right, and that the macOS firewall allows incoming connections for Node.

## Other ways to run it

- **iOS Simulator:** needs the full Xcode app (not just the Command Line Tools). Then press `i` in the Expo terminal, or `npm run ios`. `localhost` works from the simulator, so `EXPO_PUBLIC_API_URL` can be left blank.
- **Web preview:** `npx expo start --web` renders the same screens in a browser. Useful for a quick look, but it isn't the target: confirmation dialogs (`Alert`) don't appear on web, so actions that ask for confirmation can't be completed there.

## Scripts

| Command                   | What it does                                                                     |
| ------------------------- | -------------------------------------------------------------------------------- |
| `npx expo start`          | Dev server (QR code for Expo Go)                                                 |
| `npm run typecheck`       | `tsc --noEmit`                                                                   |
| `npm run lint`            | `expo lint` (ESLint with the Expo config)                                        |
| `npx expo-doctor`         | Checks dependency versions and config                                            |
| `npm run export:ios`      | Production JavaScript bundle for iOS into `dist/` (no Apple account needed)      |
| `npm run generate:assets` | Regenerates the app icon, splash and Android icons from the logo geometry        |

From the repo root, `node scripts/api-smoke.mjs` exercises the API end to end against a running server (see the script header).

## How it's put together

```
mobile/
  app.json               Name, bundle id, icons, splash, plugins
  metro.config.js        Watches ../src/lib so shared API types resolve; nothing else from the web app
  src/
    app/                 Routes (expo-router). sign-in, candidate/*, employer/*
    api/                 Fetch client (bearer token, timeouts, typed errors), React Query hooks
    auth/                Session restore, sign-in/out, mode and organisation switching, SecureStore
    components/          ui/ (design-system primitives), brand/, candidate/, employer/
    lib/                 Formatting, haptics, navigation options, question helpers
    theme/               Light and dark tokens matching docs/DESIGN_SYSTEM.md
  scripts/generate-assets.mjs
```

- **Shared contracts, no shared server code.** Request and response types come from `src/lib/api/contracts.ts` in the web app (`@contracts` in `tsconfig.json`), plus a few pure label and time helpers from `src/lib/domain`. Metro only watches `../src/lib`; the iOS bundle was checked to contain no `src/server` or web `node_modules` code.
- **Sessions.** The API returns a signed bearer token (7-day expiry). The app keeps it in the iOS Keychain via `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, so it isn't included in backups or restored to another device). Sign-out revokes it on the server. A 401 sends you back to sign-in.
- **Data.** React Query caches responses for 30 seconds, refetches when the app returns to the foreground, and clears everything on sign-in, sign-out and organisation switch so one account's data never shows under another.
- **Design.** Large titles, grouped lists, native search bars, form sheets, pull-to-refresh, haptics, skeletons and empty states. Status is always shown with an icon and text, never colour alone. Text respects Dynamic Type (capped where layout would break), controls have VoiceOver labels, and animation respects Reduce Motion.
- **Tabs** use expo-router's JavaScript tabs. Native tabs are still marked unstable in SDK 57 and can replace them later.

## Honest limits

- **Notifications are in-app only.** There are no push notifications, and nothing in the app says an email, push or calendar invite was sent. Interviews are tracked in Matchbase only.
- **AI assists, people decide.** Compatibility explains each requirement; nothing rejects anyone automatically. Matching ignores photos, names and protected characteristics.
- **Demo data is labelled** wherever it appears.
- **File uploads** (resume, evidence) aren't supported in the app yet; those questions point to the web.
- **The backend is the local demo adapter.** The app is only as real as the server it talks to; see the root README.

## Shipping to the App Store and Google Play (not done)

Nothing here has been submitted, and no Apple, Google or Expo accounts were created. `eas.json` is ready: `preview` builds an internal iOS build and an Android APK, and `production` builds store builds. Both point at `https://www.matchbase.com.au`.

1. **Accounts:** Apple Developer Program (US$99/year) and a Google Play Console account (US$25 once), in the name of the business that will own the app.
2. **App identifier:** `com.matchbase.app` in `app.json` is a placeholder. Change `ios.bundleIdentifier` and `android.package` to an id you own before the first build; it can't be changed after release.
3. **Live API:** the website must be deployed with this branch (the app talks to `/api/v1`) and the new Supabase migration applied.
4. **Build and submit:** `npx eas-cli@latest build --platform all --profile production`, then `npx eas-cli@latest submit`.
5. **Store listings:** screenshots, description, support and privacy policy URLs (https://www.matchbase.com.au/privacy), Apple privacy labels and Google's data-safety form: contact info (name, email, phone), user content (profile, answers, notes) and identifiers (user id), linked to the user, used for app functionality, no tracking.
6. **Sign in with Apple:** required by Apple only if the app offers Google sign-in. The app currently offers email and password only.
7. **Account deletion:** both stores require an in-app way to start deletion. The Privacy screen sends a deletion request; make sure requests are actually processed before submitting.
