# My Notes

I am building this MERN assignment for Cohort 10 using React, Express, Node.js,
MongoDB, and established libraries. I have combined the project foundation and
logging/error-handling work into one submission on `chore/project-foundation`.
I have added MongoDB persistence and owner-scoped repositories in module 3 on
`feat/database-models`. I added the authentication API in module 4 on
`feat/auth-api`. I added API security in module 5 on `feat/api-security` and
private note endpoints in module 6 on `feat/notes-api`. I added the sign-in,
signup and protected workspace screens in module 7 on `feat/auth-ui`.
I added the module 8 dashboard on `feat/notes-dashboard` and the module 9
rich text editor on `feat/note-editor`. I added editing and deletion in
module 10 on `feat/note-edit-delete`. Module 11 improves responsive layouts
and keyboard accessibility on `feat/ui-polish`. Module 12 adds integration tests,
coverage and GitHub Actions on `ci/tests-and-checks`. Module 13 adds Docker
packaging and local SonarQube analysis on `chore/docker-quality-delivery`.

## What I have implemented

- I can run the client and API together through npm workspaces.
- I can register, sign in, reopen my workspace and sign out.
- I can create, edit and delete formatted notes and browse them in a grid or list.
- I load local settings from `.env` and validate server configuration with Zod.
- I use Pino and pino-http for structured application and HTTP completion logs.
- I return consistent JSON errors with a server-generated request ID.
- I handle malformed JSON, oversized requests, validation failures, missing
  routes, unexpected exceptions, and failures after a response has started.
- I log startup/shutdown events and stop after fatal process failures.
- I test the backend with Mocha, Chai, Supertest, and child-process checks.
- I store users and notes in MongoDB through Mongoose schemas and repositories.
- I enforce unique normalized emails and owner-scoped note operations.
- I expose database readiness at `/api/ready` and close MongoDB during shutdown.

## Run My Notes with Docker

I use Docker Engine with Compose v2 or newer. The stack includes MongoDB.
From a fresh checkout I generate the root `.env` once with Node.js 22+ and
start the application from the repository root.

```bash
node deploy/create-env.mjs
docker compose up --build -d --wait
docker compose ps
curl -fsS http://127.0.0.1:8080/api/ready
```

I open <http://127.0.0.1:8080> and register. I use that exact hostname for
cookies and origin checks. If the port is busy I add `NOTES_PORT=8081` to
the root `.env`, run Compose again and use port 8081 in the browser and curl.

![Dashboard showing six example notes](screenshots/dashboard.png)

[Sign in](screenshots/login.png) · [Desktop editor](screenshots/editor.png) ·
[Mobile editor](screenshots/mobile.png)

### Architecture and credentials

- The browser sends same-origin requests to Nginx. It serves the compiled
  React app, falls back to the entry point for client routes and forwards
  `/api` requests to Express on the private Compose network. The web and API
  processes run as separate non-root users. Only the frontend publishes a
  host port, bound to loopback.
- Compose assigns Nginx `172.28.13.10` on the web network. Express trusts
  only that address for forwarded client IPs. Nginx replaces incoming
  forwarding headers so the API counts requests by the address Nginx sees.
  Clients behind the same NAT can still share a limit. If the subnet overlaps
  another network, I set `NOTES_WEB_PREFIX` in the root `.env` to the first
  three octets of an unused private /24 (for example, `172.29.42`). I run
  `docker compose down` and `docker compose up -d --wait` to recreate the
  network and update both addresses together.
- The API uses the production dependency set and handles SIGTERM directly.
  Its readiness check pings MongoDB. The frontend checks both the site and
  proxied API readiness. MongoDB checks a read with the application account.
- The root `.env` is separate from `client/.env` and `server/.env`. The generator
  refuses to overwrite an existing file. It creates independent hex secrets
  for `SESSION_SECRET`, `MONGO_ROOT_PASSWORD`, `NOTES_DB_PASSWORD` and
  `SONAR_DB_PASSWORD`. I keep this file private and backed up. Docker
  administrators can inspect container environments. I avoid sharing expanded
  Compose output.
- MongoDB initializes `notes` with `readWrite` on `my_notes` on the first
  startup of an empty volume. Only MongoDB receives its root password.
  I use `docker compose exec mongo mongosh` for local inspection and authenticate
  against `my_notes` with `db.auth('notes', passwordPrompt())` after switching
  databases. There is no host database port to connect to.
- This Compose file is for local HTTP. It sets the API to development mode
  so cookies work over loopback. For public deployment I terminate TLS on
  the immediate proxy, restrict API access to that proxy and set
  `NODE_ENV=production`, `CLIENT_ORIGIN=https://my-host.example` and
  `TRUSTED_PROXY_IP` to its fixed address. The proxy must overwrite forwarded
  headers and send the actual HTTPS scheme. I use a secret manager, independent
  production values and private database networking.

### Stop, rebuild and troubleshoot

```bash
docker compose logs --tail 50 api frontend
docker compose down
docker compose build --no-cache
docker compose up -d --wait
```

The named `notes-data` volume keeps notes, accounts and sessions across
recreation. **Deleting volumes with `docker compose down -v` deletes database
data.** Changing the password in a file cannot update an existing database
user. If authentication fails after a restart I restore the original values
or rotate credentials inside the database and update the file together.
For a 502 or 503 I check `docker compose ps` and the API logs before retrying.
For a 403 I check the exact browser origin and proxy scheme.

### Local SonarQube analysis

I run the optional tooling separately from the application. SonarQube uses
its own PostgreSQL 16 database and named volumes. I allow enough Docker memory
for the database, search engine and scanner. If the search process fails I
inspect `docker compose -f compose.quality.yaml --profile quality logs sonarqube`
and verify the host's Elasticsearch bootstrap limits.

```bash
npm ci
npm run coverage
docker compose -f compose.quality.yaml --profile quality up -d
curl -fsS http://127.0.0.1:9000/api/system/status
```

I wait for `UP`, open <http://127.0.0.1:9000>, change the initial local
administrator password on first login and create the private project
`my-notes`. I generate a project analysis token in **My Account → Security**.
I use Bash to pass the token only to the scanner process.

```bash
read -rs -p 'SonarQube project token ' SONAR_TOKEN
SONAR_TOKEN="$SONAR_TOKEN" docker compose -f compose.quality.yaml --profile quality run --rm --no-deps scanner
unset SONAR_TOKEN
```

The scanner reads the app source and test trees plus both LCOV reports.
I use the server's default JavaScript and TypeScript profiles and wait for
the quality gate. I inspect issues, security hotspots and coverage in
[the local dashboard](http://127.0.0.1:9000/dashboard?id=my-notes).
I revoke temporary tokens after use. Fork PR checks run without analysis
credentials. GitHub-hosted runners cannot reach this local instance.

```bash
docker compose -f compose.quality.yaml --profile quality down
```

### Delivery checks completed on 26 December 2026

- [x] I built both images and started all three services. The readiness
      endpoint returned HTTP 200 through Nginx. The frontend ran as `nginx`
      and Express as `node`. I checked both final images for the local secret
      values and `.env` files and found none.
- [x] In Chromium I registered a test user, signed in, saved formatted notes,
      reloaded the editor directly, checked the persisted bold markup,
      edited and deleted a note, refreshed the dashboard and signed out.
      The screenshots above use sample data from that run.
- [x] I compared the count and digest of five saved notes before and after
      forcing container recreation. Both matched. The final API image also
      read the same data. On SIGTERM it logged the database disconnect and
      exited with status 0.
- [x] Lint, formatting, type checks and the client build passed. I ran
      77 server tests and 29 client tests. LCOV line coverage was 97.66% on
      the server and 97.36% on the client.
- [x] SonarQube Community Build 26.12.0.136340 and Scanner CLI 8.5.0.16571
      analyzed 46 files using the Sonar way core profiles and both LCOV
      reports. The local quality gate passed with 96.9% coverage, 0.0%
      duplication, zero bugs, vulnerabilities, code smells or security
      hotspots. The scope covers the application and tests. The scanner
      container has no Git history for blame information.
- [x] Trivy 0.77.0 reported no known vulnerabilities in either final
      application image (Linux amd64). I updated the Alpine runtime packages
      and kept npm out of the API runtime after the initial scan. This result
      applies to the images scanned on this date. The separate development
      dependency audit is covered below.

I can repeat the application image check with the Trivy CLI after starting
the stack. I refresh the vulnerability database and review new findings
whenever I rebuild.

```bash
for service in api frontend; do
  trivy image --scanners vuln "$(docker compose images -q "$service")"
done
```

## What I need for development without Compose

I use Node.js 22.14+ within the 22.x line or Node.js 24+, npm 10 or newer, and
Git and MongoDB 8.x for normal application startup. I can use `nvm install` and `nvm use` to select the latest patched Node 22
release through `.nvmrc`. I run MongoDB locally or supply a dedicated development connection URI.
I do not need a running MongoDB installation for the tests: they start an isolated
MongoDB process automatically.

## How I start the development servers

I run these commands from the repository root on my first setup:

```bash
npm ci
cp server/.env.example server/.env
cp client/.env.example client/.env
# On first setup only, I fill the blank secret in the copied template.
node --input-type=module -e "import fs from 'node:fs'; import {randomBytes} from 'node:crypto'; const file='server/.env'; fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^SESSION_SECRET=$/m,'SESSION_SECRET='+randomBytes(32).toString('hex')))"
# I start my local MongoDB service or set MONGODB_URI in server/.env first.
npm run dev
```

I keep existing `.env` files instead of overwriting them during subsequent setup.
I open <http://127.0.0.1:5173> for the frontend. I can reach the API at
<http://127.0.0.1:3000>. I stop both development processes with Ctrl+C.

I install dependencies from the root and commit the single root lockfile.
I do not generate separate workspace lockfiles.

## How I configure the application

I keep real `.env` files out of Git and commit only safe `.env.example` files.
I use deployment environment variables to override server `.env` values. I load
the server file relative to the server directory, independently of my shell's
working directory.

| My setting                        | My default              | How I use it                                                                               |
| --------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `server/.env`: `NODE_ENV`         | `development`           | I select `development`, `test`, or `production`.                                           |
| `server/.env`: `HOST`             | `127.0.0.1`             | I choose the API bind address.                                                             |
| `server/.env`: `PORT`             | `3000`                  | I choose an integer port from 1 to 65535.                                                  |
| `server/.env`: `MONGODB_URI`      | Required                | I supply my MongoDB connection URI; the example uses `mongodb://127.0.0.1:27017/my_notes`. |
| `server/.env`: `LOG_LEVEL`        | `info`                  | I select `fatal`, `error`, `warn`, `info`, `debug`, `trace`, or `silent`.                  |
| `client/.env`: `VITE_APP_NAME`    | `My Notes`              | I set the public display name.                                                             |
| `client/.env`: `API_PROXY_TARGET` | `http://127.0.0.1:3000` | I point the development and preview proxies at my API.                                     |

I restart development processes after configuration changes. If I change the API
port, I also update the proxy target. I keep the display name in first person.
I never place credentials, database connection strings, or session secrets in
`VITE_*` variables because these values are public frontend configuration.

## Commands I use

| My command             | What I run                                                            |
| ---------------------- | --------------------------------------------------------------------- |
| `npm run dev`          | I start the client and server with automatic reload.                  |
| `npm run dev:client`   | I start Vite on port 5173.                                            |
| `npm run dev:server`   | I start Express in watch mode.                                        |
| `npm start`            | I start the API without watch mode.                                   |
| `npm run build`        | I build the frontend into `client/dist`.                              |
| `npm run preview`      | I preview the built frontend on port 4173.                            |
| `npm test`             | I run backend and frontend tests.                                     |
| `npm run coverage`     | I run both suites and write separate LCOV reports.                    |
| `npm run lint`         | I check JavaScript and TypeScript with ESLint.                        |
| `npm run format:check` | I check formatting without changing files.                            |
| `npm run format`       | I format project files without touching CodeRabbit configuration.     |
| `npm run check`        | I run lint, formatting, type checking, tests, and the frontend build. |
| `npm audit`            | I check dependencies for known advisories.                            |

I use TypeScript for the client and checked JSDoc contracts for the backend and tests.
I run `npm run typecheck` to check both workspaces and the ESLint configuration.
I run the backend directly as JavaScript. I use Vite preview only to inspect a
local build, not to serve production traffic. I use the development server for
API proxy checks; production serving and proxy configuration come with Docker.

## How I verify the application

### My automated checks

```bash
npm run check
npm audit
```

I expect passing tests, lint, formatting, and build checks. I test failure paths
with injected test routes; I do not expose deliberate crash endpoints in the app.
I use child processes to verify fatal failures and SIGTERM shutdown independently.

### Module 12 coverage and CI

I run these commands from the repository root with the Node version in `.nvmrc`.

```bash
npm ci --no-audit
npm run lint
npm run format:check
npm run typecheck
npm run coverage
npm run build
npm audit --omit=dev --audit-level=high
npm audit --audit-level=critical
```

The server uses c8 and the client uses Jest with V8 coverage. I can run either
suite with `npm run coverage --workspace server` or `npm run coverage --workspace client`.
I read the terminal tables for uncovered lines. The reports are
`server/coverage/lcov.info` and `client/coverage/lcov.info`. Each report uses
source paths relative to its workspace. Both include source files the tests
never import. The browser checklist covers the real client entry point,
formatting controls and browser session cookies that component tests can miss.

The **Project checks** workflow runs on pull requests, pushes to `main` and
`ci/tests-and-checks`, and manual dispatch. It uses an isolated MongoDB 8.0
service with a dynamically assigned port and the test database safeguards
described below. Tests generate their own session secret. Fork PRs use the
`pull_request` event, read-only repository access and no saved checkout credentials.
I download **coverage** from the run summary within 14 days and check both reports.

Production advisories rated high or critical fail the build. The full audit
also reports development advisories and fails on critical findings. I review
high findings in the test tools separately, including the
[parse5 advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84) affecting
the Jest browser environment.

### My browser acceptance checklist

I start a local development database and run `npm run dev`. I open
<http://127.0.0.1:5173> at desktop and mobile widths with the real API.

- [ ] Register, sign in and reload. Check that the same account stays signed in.
- [ ] Create a note using the keyboard, apply bold and a list, then save.
      Check the plain-text preview in grid and list views and reopen the note
      to verify formatting persisted.
- [ ] Edit the title, go offline and try to save. Confirm the draft remains.
      Reconnect, retry once and reload to verify the saved change.
- [ ] In a separate browser profile, sign in as another user. Check that the
      first user's note is absent and its edit URL reveals no content.
- [ ] Open the same note in two tabs. Save in one and attempt deletion in the
      older tab. Check that deletion stops. Reopen the latest version, cancel
      the dialog with Escape, then confirm deletion and reload the dashboard.
- [ ] Sign out, go back and refresh. Confirm the sign-in screen protects the
      workspace and the console shows no unexpected errors.

### My health and request-ID checks

```bash
curl -i http://127.0.0.1:3000/api/health
curl -i http://127.0.0.1:5173/api/health
```

I expect HTTP 200, `{"status":"ok"}`, `Cache-Control: no-store`, and a different
`X-Request-Id` for each request. I use this endpoint to check the process. I use `/api/ready` for database readiness.

### My missing-route check

```bash
curl -i http://127.0.0.1:3000/api/missing
```

I expect HTTP 404 and this response shape, with the same ID in the response header:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "I could not find the requested resource.",
    "requestId": "<generated-request-id>"
  }
}
```

### My malformed-request check

```bash
curl -i -X POST http://127.0.0.1:3000/api/missing \
  -H 'Content-Type: application/json' \
  --data '{"title":'
```

I expect HTTP 400 with `INVALID_JSON`. I parse JSON before routing, so I can test
this behavior without adding an artificial feature endpoint.

### My log privacy check

```bash
curl -i 'http://127.0.0.1:3000/api/health?token=sample-query-secret' \
  -H 'Authorization: Bearer sample-header-secret' \
  -H 'Cookie: session=sample-cookie-secret'
```

I inspect the server terminal and expect one completion record per request with
its request ID, method, route template, status, and duration. I expect info level
30 for success, warn level 40 for ordinary client errors, and error level 50 for
unexpected failures. I must not see any of the sample secret values.

I omit raw URLs, query strings, route parameter values, request/response headers,
and bodies from HTTP logs. I redact known sensitive fields in structured
application events as an additional safeguard. I do not log arbitrary objects,
raw exception messages, or exception stacks because they can contain secrets.
I diagnose failures through safe event/error codes and request IDs. I will add
safe metadata to new application events as their modules are implemented.

### My configuration and shutdown checks

I stop the development processes with Ctrl+C and confirm the API stops responding.
On Bash, I can check invalid configuration without editing my `.env` file:

```bash
PORT=invalid npm start
LOG_LEVEL=invalid npm start
```

I expect a nonzero exit and a Pino `configuration_invalid` record naming the
invalid setting without printing its supplied value. I use `LOG_LEVEL=warn npm
start` to suppress informational startup and successful request logs.

I expect uncaught exceptions and unhandled promise rejections to produce a fatal
record, close the server, and exit unsuccessfully. I allow up to 10 seconds for
shutdown before forcing termination. I close interrupted responses rather than
trying to send a second response after headers have been sent.

## How I organize the code

```text
client/src/                       React routes, session handling, forms, API client and styles
client/tests/                     Jest and React Testing Library interaction tests
client/vite.config.ts            React build and local API proxy
server/src/app.js                Express factory and middleware ordering
server/src/server.js             Environment loading and startup
server/src/config/env.js         Zod environment validation
server/src/config/database.js    MongoDB connection, indexes, and readiness
server/src/models/              User and note schemas
server/src/repositories/        Validated, owner-scoped data access
server/src/config/logger.js      Pino configuration and redaction
server/src/errors/app-error.js   Known application error definitions
server/src/middleware/           Request logging and global error handling
server/src/lifecycle.js          Process shutdown and fatal failure handling
server/tests/                    HTTP, configuration, privacy, and process tests
```

I use an optional Express router in the application factory for feature routes
and isolated test fixtures. I register it before the final not-found/error
middleware. I keep server startup separate so importing the app does not bind a
port. I use Express 5's built-in async error propagation instead of a custom
promise wrapper.

I keep planning documents in ignored `docs/` and reviewer instructions here.
I preserve `.coderabbit.yaml` unchanged and exclude it from formatting. I keep
code comments limited to useful configuration or implementation context.

## How I use the keyboard and small screens in module 11

When I open a page, focus moves to its heading. I use **Tab** and **Shift+Tab**
to move between controls. In the editor I tab from the title to the formatting
toolbar. **Left** and **Right** cycle through tools, **Home** and **End** jump
to the first and last tools, and **Enter** applies a tool and returns me to
the note body. I can also tab past the toolbar in one step.

An invalid note moves focus to the field with the error. Delete and discard
dialogs focus the safe action first. **Escape** closes the dialog and returns
focus to the control that opened it. After saving or deleting, I see a
confirmation on the dashboard.

On narrow screens the toolbar wraps, dialog buttons stack, and note cards
use a single column. Long text and code wrap within the editor.

## How I edit and delete notes in module 10

I select the pencil on a note to open `/notes/:id/edit`. I can change the
title, the formatted body or both. **Save changes** sends only the fields
I changed and returns me to the most recently updated notes. **Cancel**
returns to my previous page and layout. I confirm before discarding edits.

While sign-out is pending the editor locks. If sign-out fails, I can resume
editing the same draft.

**Delete note** opens a confirmation dialog showing the saved title.
**Keep note** leaves the draft intact. **Delete permanently** removes the
note and returns to the dashboard. I can retry a failed request without
retyping my changes. If another session removed the note, I can still copy
my unsaved changes before leaving the editor.

The editor loads a fresh snapshot each time I open a note. It checks the
session on an account mismatch or expiry, and the API checks the owner on
every operation. I send `X-Expected-User-Id` for detail reads, edits and
deletions. A different account receives 409 before a write can proceed.
If someone saves after I open a note, deletion stops with 409 `NOTE_CHANGED`.
I can copy my edits, choose **Cancel**, reopen the note and confirm deletion again.
Concurrent saves to the same field use the last successful write.

## How I create a note in module 9

I choose **New note** from the dashboard to open `/notes/new`. I enter a
title of 1–200 characters after trimming. The body is optional. Tiptap
supports bold, italic, underline, strikethrough, level 2 and 3 headings,
bulleted and numbered lists, quotes, undo and redo. Links and media are
disabled to match the server’s HTML policy. The 50,000-character body
limit includes formatting markup. The API also limits JSON to 100 KB.

**Save note** fetches a CSRF token, sends the original account ID and
prevents a second submission while the request is pending. On success I
return to the first page of the refreshed dashboard in my selected view.
If a save fails I can correct the draft or retry. I never automatically
resend a write. If I lose the connection after sending a request, I can
check the dashboard in another tab before retrying to avoid a duplicate.

**Cancel** returns to the page I came from. I confirm before discarding
changes when cancelling, navigating back or signing out. The browser can
also warn me before I reload or leave. My unsaved draft lives only in the
editor and does not survive a reload, session expiry or account change.

## How I use the module 8 notes dashboard

I open `/notes` after signing in. I see up to six notes per page, most recently
updated first. I can switch between grid and list views. The URL keeps my
place, for example `/notes?page=2&view=list`. I can retry failed requests or
return to the first page if a later page becomes empty. Titles and previews
are displayed as plain text, with dates in my local time zone.

I use New note to start a draft or Edit to open an existing note. Both
routes use the same rich text editor.

The dashboard sends `X-Expected-User-Id` with the list request. A different
signed-in account returns 409 and triggers a session check before showing
notes. The server always queries by the authenticated owner. I cache each
page under `noteKeys.page(userId, page)`. After a successful write, I can
refresh all affected pages with
`queryClient.invalidateQueries({ queryKey: noteKeys.all(userId) })`.

## How I use the module 7 authentication screens

I start MongoDB and run `npm run dev` with the configuration above. I open
`http://127.0.0.1:5173/register`, enter a display name, an email and a
12–128 character password, then sign in at `/login`. I reach `/notes` after
login. This protected screen shows my account and a sign-out button.
The notes dashboard is available in module 8.

On reload the app waits for `GET /api/auth/me` before choosing a route.
I can retry a failed session check. The app rechecks the session when I
return to a tab and uses BroadcastChannel where available to signal sign-in
and sign-out across tabs. On account changes or logout it clears private
TanStack Query data. The browser sends an HttpOnly session cookie. The app
fetches a fresh CSRF token for each authentication write and never stores
credentials in local storage.

I run `npm test --workspace client` for the isolated frontend tests with
mocked HTTP responses. To test a production build locally with Vite preview,
I set the API's `CLIENT_ORIGIN` to `http://127.0.0.1:4173` and restart the
API. I restore port 5173 for development.

## How I use the module 4 authentication API

I set `SESSION_SECRET` in `server/.env` to a private random value generated with
`openssl rand -hex 32`. Startup requires at least 32 characters. I keep the same
secret and MongoDB database across restarts so signed cookies remain valid.
I use a separate secret for each environment. When running the API outside Compose, I use a separate development database reachable from the host.

| Request                   | What I send                                            | What I receive                                                      |
| ------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------- |
| GET `/api/auth/csrf`      | Credentials included                                   | 200 and `{ csrfToken }` with a session cookie                       |
| POST `/api/auth/register` | JSON with `displayName`, `email`, `password`           | 201 and `{ user }`. I sign in separately.                           |
| POST `/api/auth/login`    | JSON with `email`, `password`                          | 200 and `{ user }` with a fresh session cookie                      |
| GET `/api/auth/me`        | My session cookie                                      | 200 and `{ user }` or 401 for a missing, invalid or expired session |
| POST `/api/auth/logout`   | My session cookie, CSRF token and `X-Expected-User-Id` | 204 after session removal and cookie clearing                       |

I use a trimmed display name of 1–100 characters, a normalized email up to 254
characters and a password of 12–128 characters. I preserve password whitespace
and store an Argon2id hash. I return only id, displayName, email, createdAt and
updatedAt in the user object. Invalid input returns 400, duplicate registration
returns 409, and a wrong password or unknown email returns the same 401 error.

I send requests through the Vite proxy or use the same cookie jar across API
calls. I check that signing in again invalidates the old cookie, that a restart
preserves the new session, and that logout makes `/me` return 401.

I use a signed HttpOnly `notes.sid` cookie scoped to `/api` with SameSite=Lax.
In production I set `TRUSTED_PROXY_IP` to the exact IPv4 or IPv6 address of
the reverse proxy that connects directly to the API. I configure that proxy to
terminate HTTPS, overwrite `X-Forwarded-Proto` with the actual client protocol,
and restrict direct API access to the proxy. I leave this variable unset when running
the API directly outside Compose. Production startup requires the proxy address. Auth requests that
Express cannot verify as HTTPS return 403, and production cookies remain Secure. Sessions expire after
24 hours of inactivity on auth and notes routes. I store the user ID and cookie metadata
in MongoDB's `sessions` collection with an expiry index on `expires`. I check
expiry on lookup even if MongoDB has not yet removed the document.
I log authentication events without passwords, email addresses or session IDs.

## How I use the module 5 security controls

I set `CLIENT_ORIGIN` to the exact browser origin, including the scheme and
non-default port, without a path or trailing slash. Development defaults to
`http://127.0.0.1:5173`. In production I supply an HTTPS origin and
`TRUSTED_PROXY_IP`. I configure the proxy to overwrite both forwarded protocol
and client IP headers. I use same-site hosting so the SameSite=Lax cookie
works. Helmet sets response headers, and JSON bodies are limited to 100 KB.

I allow credentialed CORS for that one origin. Other supplied origins receive
403 `ORIGIN_DENIED`. Requests without Origin still need a valid session token
for writes. I reject unexpected auth query parameters and protected fields.

### How I send a browser request

I fetch a token before registration or login. I keep the token in memory and
send the matching session cookie with each request. I fetch a fresh token
after login regenerates the session and after logout before signing in again.

```js
/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<Response>}
 */
async function signIn(email, password) {
  try {
    const options = { credentials: 'include' };
    const response = await fetch('/api/auth/csrf', options);
    if (!response.ok) throw new Error('I could not get a security token.');
    const { csrfToken } = await response.json();
    return await fetch('/api/auth/login', {
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ email, password }),
    });
  } catch (error) {
    throw new Error('I could not complete the sign-in request.', {
      cause: error,
    });
  }
}
```

I use the same header for logout and other state-changing requests. A missing,
expired or mismatched token returns 403 `INVALID_CSRF`. I fetch a new token and check the
signed-in account before retrying. I never automatically replay a draft
under a different account. Logout takes no body or an empty JSON object.
For logout I fetch a token from `GET /api/auth/logout/csrf` and send it in
`X-CSRF-Token` alongside the displayed account’s `user.id` in `X-Expected-User-Id`.
This token only works for logout. An existing general session token also works.
If another tab switched accounts, the API returns 409 `ACCOUNT_CHANGED`
without revoking the new session. The workspace rechecks the current account
and waits for me to choose whether to sign out.

I allow 20 combined registration and login attempts per client IP in 15 minutes,
including successful requests. I allow 60 anonymous token requests per
IP per 15 minutes. Each signed-in session has 60 general token requests
and 10 separate logout token requests per 15 minutes. Saving notes cannot
use up the logout allowance. A 429 `RATE_LIMITED` response includes
`Retry-After` in seconds.
The counters are local to one server process and reset on restart. A deployment
with multiple API instances needs a shared rate-limit store.

## How I use the module 6 notes API

I send my signed-in session cookie on every request. For POST, PATCH and
DELETE, I also send the `X-CSRF-Token` I fetched after login. I send JSON
bodies with `Content-Type: application/json`.

When I start a draft, I keep the signed-in `user.id` from login or
`GET /api/auth/me` with it. On every `POST /api/notes`, including retries,
I send that original ID as `X-Expected-User-Id`. I never replace it when
refreshing a CSRF token. A missing or malformed ID returns 400. If another
account is now signed in, the server returns 409 `ACCOUNT_CHANGED` without
saving the draft. I stop retrying and return to the original account before
saving. The server always assigns ownership from the authenticated session.

| Request                             | Example JSON body                                                           | Success                                           |
| ----------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------- |
| POST `/api/notes`                   | `{"title":"Plan","contentHtml":"<p>Read <strong>chapter one</strong></p>"}` | 201 with `{ note }` and the new URL in `Location` |
| GET `/api/notes?page=1&pageSize=20` | None                                                                        | 200 with `{ items, page, pageSize, hasMore }`     |
| GET `/api/notes/:id`                | None                                                                        | 200 with `{ note }`                               |
| PATCH `/api/notes/:id`              | `{"contentHtml":"<p>Finished</p>"}`                                         | 200 with `{ note }`                               |
| DELETE `/api/notes/:id`             | None                                                                        | 204 with no body                                  |

I replace `:id` with the 24-digit hexadecimal `note.id` returned by POST.
For DELETE I send the original detail response’s `revision` in the
`X-Expected-Revision` header. This opaque string identifies the saved content,
timestamp and write counter. I reopen any editor that still has a numeric
revision before confirming deletion. When deploying or rolling back, I route
DELETE only to servers that validate the snapshot, or disable DELETE until
they are available. Older saves that bypass the counter still invalidate the
snapshot if they change the title, body or update time. Missing or invalid
revisions return 400. A detail response includes `id`, `revision`, `title`, `contentHtml`, `createdAt` and
`updatedAt`. List items replace the HTML with a plain-text `preview` of up to
160 Unicode code points. I render titles and previews as text. The server
takes ownership from the session and returns 404 `NOT_FOUND` for both
missing notes and notes owned by someone else. Invalid IDs or inputs return
400 `VALIDATION_ERROR`.

I require a trimmed title of 1–200 UTF-16 code units. I can omit the body
on creation or clear it with `{"contentHtml":""}`. I limit content to 50,000
UTF-16 code units before and after sanitization. The overall 100 KB JSON
limit still applies. PATCH accepts one or both fields and preserves omitted
fields. I reject extra fields, including owner IDs.

I use `sanitize-html` before saving and when reading older content. I allow
`p`, `br`, `strong`, `em`, `s`, `u`, `h2`, `h3`, `ul`, `ol`, `li`, `blockquote`,
`pre` and `code` with up to 32 levels of nesting. I allow no attributes or
URL schemes. Links lose their markup, while images, scripts and embedded
frames are removed. A title-only note remains valid if sanitization removes
the entire body.

## How I use the module 3 database layer

I set `MONGODB_URI` in `server/.env` before starting the API. For a local MongoDB
service, I use `mongodb://127.0.0.1:27017/my_notes`. If I already have an `.env`
from modules 1–2, I add this setting without replacing my other settings.
I keep credentials only in my environment. I use the
[MongoDB installation instructions](https://www.mongodb.com/docs/manual/installation/)
if I need a local server.

I connect and create the declared indexes before opening the HTTP port. I fail
startup if the connection or index creation fails. I disable Mongoose query
buffering so database operations cannot silently wait for an unopened connection.
My connection uses a five-second server-selection timeout and a ten-second socket
timeout. I record fixed database event messages without raw errors or URIs.

### My schemas and indexes

- I store a user's display name (1–100 characters), trimmed lowercase email
  (at most 254 characters), password hash (1–1024 characters), and timestamps.
  I enforce uniqueness through the `unique_user_email` database index.
- I store a note's immutable owner ID, trimmed title (1–200 characters), HTML
  content (at most 50,000 characters, default empty), and timestamps. I index
  `{ ownerId: 1, updatedAt: -1, _id: -1 }` as `owner_recent_notes`.
- I run `createIndexes()` at startup and wait for it to finish. It adds declared
  indexes without deleting existing indexes or data. My database account needs
  permission to create indexes. Existing duplicate emails cause startup to fail;
  I reconcile duplicates deliberately before retrying. I do not use `syncIndexes()`
  or drop data to fix index problems automatically.

I use repository factories with the models returned by `createDatabase()`.
`createUserRepository()` supports `create`, `findById`, and `findByEmail`, and
returns safe user fields. Only the explicitly named `findCredentialsByEmail`
method returns a password hash for the authentication service. I never
send that result directly to the browser or a logger. I hash passwords in the authentication service before creating a user.

`createNoteRepository()` supports `create(ownerId, input)`, `list(ownerId, options)`,
`get(ownerId, id)`, `update(ownerId, id, input)`, and `delete(ownerId, id, revision)`.
I require the owner argument for every operation. My API takes it
from the authenticated session. I validate IDs as 24-character hexadecimal
strings and reject operators, unexpected fields, empty updates, and ownership
changes. I return `NOT_FOUND` for both missing and inaccessible notes.

I list notes by descending `updatedAt` and then descending `_id`. Pagination
accepts integer `page` (1–10,000, default 1) and `pageSize` (1–100, default 20),
and returns `{ items, page, pageSize, hasMore }`. This gives deterministic ordering
for unchanged data, including matching timestamps. Offset pages can shift when
notes are modified between requests.

I translate duplicate-key errors to `CONFLICT` (409), schema/input errors to
`VALIDATION_ERROR` (400), and unknown database failures to `INTERNAL_ERROR` (500).
I keep underlying values and database error messages out of these responses.
I keep HTML sanitization in the notes service. Direct repository calls store
the supplied HTML, so I route browser writes through that service.

### My readiness and shutdown checks

```bash
curl -i http://127.0.0.1:3000/api/health
curl -i http://127.0.0.1:3000/api/ready
```

I expect `/api/ready` to return 200 with `{"status":"ready"}` when startup has
completed and a bounded database ping succeeds. I return 503 with the standard
`DATABASE_UNAVAILABLE` error otherwise. Both endpoints disable caching.
A lost database connection makes readiness fail while process health stays 200.
During shutdown I stop accepting HTTP requests, drain existing requests, and then
close MongoDB, all within the existing ten-second shutdown deadline. I also close
the database if HTTP startup fails, for example because the port is occupied.

### My isolated database tests

```bash
npm test
# Optionally, I use an existing local MongoDB service:
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/notes_test npm test
```

By default, I use `mongodb-memory-server-core` to start a real, temporary MongoDB
process. The first run downloads its binary into ignored `node_modules/.cache`;
subsequent runs use the cached binary. I need network access for that first
download and permission to bind localhost ports. A failed database setup fails
the suite instead of silently skipping repository tests.

I never read `MONGODB_URI` as the test target. My optional `TEST_MONGODB_URI`
accepts only a loopback host and the `/notes_test` path, with no credentials or
query options. I reject production mode and remote targets. Each run creates its
own random `notes_test_<uuid>` database and drops only that database after checking
its name. Existing databases, including `/notes_test` itself, are left alone.

I test persistence across independent connections, simultaneous duplicate emails,
safe user results, schema validation, complete note CRUD, deterministic pagination,
missing notes, two-owner isolation, malicious or missing owner arguments, readiness,
startup failures, and database cleanup on shutdown.

## Why I use test dependency overrides

I pin patched `glob` 14.0.7 and `minimatch` 11.0.12 under Mocha because Mocha 12's
own ranges include vulnerable versions. I verify test discovery and `npm audit`
when changing these overrides. I will remove them once Mocha's dependency ranges
include compatible patched releases.

## Module and pull request history

I submitted the foundation and logging/error handling together in the first PR.
I retain the original module numbers below so the remaining plan stays traceable.
The plan covers 12 PRs across the original 13 modules.

| My submission | What I implement                                                             |
| ------------- | ---------------------------------------------------------------------------- |
| Modules 1 + 2 | I establish the project, logging, and global error handling.                 |
| Module 3      | I add MongoDB schemas and repositories.                                      |
| Module 4      | I add authentication and persistent sessions.                                |
| Module 5      | I harden the API and authorization policy.                                   |
| Module 6      | I add private notes CRUD and rich text sanitization.                         |
| Module 7      | I add frontend authentication and the application shell.                     |
| Module 8      | I add my notes dashboard.                                                    |
| Module 9      | I add rich text note creation.                                               |
| Module 10     | I add note editing and deletion.                                             |
| Module 11     | I refine responsiveness and accessibility.                                   |
| Module 12     | I expand integration coverage and CI checks.                                 |
| Module 13     | I add Dockerization, `.dockerignore`, SonarQube, and delivery documentation. |

I may push progress during implementation, but I open a PR only after explicit
approval. After the mentor merges it, I sync the fork's `main`, rebase the
completed branch onto it, retain that branch, and create the next branch from
`main`. I keep review fixes on the corresponding submission branch.
