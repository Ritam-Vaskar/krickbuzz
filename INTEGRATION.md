# Frontend/backend integration

## Local setup

Set the frontend API base URL in the project-root `.env.local`:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:4000/api
```

The WebSocket URL is derived from this value (`ws://localhost:4000/ws`). Set
`NEXT_PUBLIC_WS_URL` only when the WebSocket server is hosted separately.
Restart the Next.js server after changing either value. Configure the API to
allow the frontend origin (`http://localhost:3000`) with credentials enabled.

Run the API and its workers using the commands documented by the API package,
then run the frontend from the project root:

```sh
npm run dev
```

## Integration checks

1. Create an account or sign in. Confirm the account is loaded from
   `/api/auth/me`; browser storage must not contain access or refresh tokens.
2. In the browser's network panel, confirm refresh and logout requests include
   cookies. Expire/revoke the session and confirm protected pages return to
   sign-in with a session-expired notice.
3. Open an existing match while signed in. Confirm the client requests a
   WebSocket ticket, connects to `/ws`, and only includes the ticket, match ID,
   and last sequence in the connection URL. Reconnection should request a new
   ticket and replay missed balls without adding duplicate sequence numbers.
4. Sign in as a non-admin and confirm the Admin navigation is absent and
   `/admin` shows an access-denied state. With an admin account, confirm the
   simulator controls call `POST /api/matches/:id/simulate`.
5. From the project root, run `npm run build`. Backend integration tests are
   available with `npm test` from `services/api` when the test PostgreSQL and
   Redis services are running.
6. Run `node --experimental-default-type=module --test services/match-momentum.test.mjs`
   from the project root to verify over and innings aggregation.

## Voice questions and match momentum

In Ask the Match, the microphone control uses browser speech recognition only
after the user clicks it. Review or edit the transcript in the question field,
then send it through the same `/api/matches/:id/ask` flow as typed questions.
Browsers without speech recognition show a typed-input fallback. Grounded
answers can optionally be read aloud with browser speech synthesis.

The match momentum chart groups stored ball records by innings and over, sums
recorded runs, and counts wickets. Mock and simulator data is marked
SIMULATED; a no-data state is shown when delivery records are unavailable.
Chart snapshots stored for offline viewing retain their innings and over
breakdown, but are still presented as cached/offline rather than live.

## PWA and offline match scores

The app publishes `/manifest.webmanifest`, install icons and a service worker.
The worker caches only same-origin versioned static assets and the offline
fallback page. It does not cache API responses or authenticated pages. Match
scorecards and the latest 120 structured ball records are stored separately as
a sanitized public snapshot; chat, predictions, account data and tokens are
excluded. Offline match pages show an OFFLINE state, a cached-score label and
the last successful local sync time. Saved scores are never described as live.

Run the app over HTTPS for production installation (localhost is allowed for
development). Open the profile settings and explicitly enable push alerts to
request browser notification permission. Wickets and match events are opt-in
per device and can be disabled or filtered by category there.

Configure push on the API host without committing secrets:

```sh
cd services/api
npx web-push generate-vapid-keys
```

Set the generated values in the API deployment environment, along with a real
operator contact address:

```dotenv
VAPID_PUBLIC_KEY=<generated-public-key>
VAPID_PRIVATE_KEY=<generated-private-key>
VAPID_SUBJECT=mailto:ops@example.com
```

After stopping any running API process that holds the Prisma engine, regenerate
the client and deploy the schema from `services/api`:

```sh
npm run db:generate
npm run db:deploy
```

Run the API worker with `npm run worker`; it consumes the push queue. The public
VAPID key is returned by `/api/notifications/push/vapid-public-key`; the
private key is used only by the backend.

To check offline behavior, load a match while online, then use browser
DevTools' offline mode and reload. Confirm the offline fallback lists any
saved scorecards with their last-sync time, and that no API/auth response is
served from Cache Storage. For push, allow notifications only after clicking
Enable alerts, then test a wicket/match event and each preference independently.

