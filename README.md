# My Notes

I am building this MERN assignment for Cohort 10 using React, Express, Node.js,
MongoDB, and established libraries. I have combined the project foundation and
logging/error-handling work into one submission on `chore/project-foundation`.
I will add accounts, persistence, and note management in the following modules.

## What I have implemented

- I can run the client and API together through npm workspaces.
- I can open the initial React screen and check API health.
- I load local settings from `.env` and validate server configuration with Zod.
- I use Pino and pino-http for structured application and HTTP completion logs.
- I return consistent JSON errors with a server-generated request ID.
- I handle malformed JSON, oversized requests, validation failures, missing
  routes, unexpected exceptions, and failures after a response has started.
- I log startup/shutdown events and stop after fatal process failures.
- I test the backend with Mocha, Chai, Supertest, and child-process checks.

## What I need locally

I use a supported Node.js release, version 22.14 or newer, npm 10 or newer, and
Git. I can use `nvm install` and `nvm use` to select the latest patched Node 22
release through `.nvmrc`. I do not need MongoDB or Docker for this submission.

## How I start the application

I run these commands from the repository root on my first setup:

```bash
npm ci
cp server/.env.example server/.env
cp client/.env.example client/.env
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

| My setting                        | My default              | How I use it                                                              |
| --------------------------------- | ----------------------- | ------------------------------------------------------------------------- |
| `server/.env`: `NODE_ENV`         | `development`           | I select `development`, `test`, or `production`.                          |
| `server/.env`: `HOST`             | `127.0.0.1`             | I choose the API bind address.                                            |
| `server/.env`: `PORT`             | `3000`                  | I choose an integer port from 1 to 65535.                                 |
| `server/.env`: `LOG_LEVEL`        | `info`                  | I select `fatal`, `error`, `warn`, `info`, `debug`, `trace`, or `silent`. |
| `client/.env`: `VITE_APP_NAME`    | `My Notes`              | I set the public display name.                                            |
| `client/.env`: `API_PROXY_TARGET` | `http://127.0.0.1:3000` | I point the development proxy at my API.                                  |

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
| `npm test`             | I run backend tests.                                                  |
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

## How I verify the combined module

### My automated checks

```bash
npm run check
npm audit
```

I expect passing tests, lint, formatting, and build checks. I test failure paths
with injected test routes; I do not expose deliberate crash endpoints in the app.
I use child processes to verify fatal failures and SIGTERM shutdown independently.

### My browser check

```bash
npm run dev
```

I open <http://127.0.0.1:5173> and check the first-person welcome screen at desktop
and mobile widths. I check the browser console for errors. I can inspect the
production bundle with `npm run build` followed by `npm run preview`.

### My health and request-ID checks

```bash
curl -i http://127.0.0.1:3000/api/health
curl -i http://127.0.0.1:5173/api/health
```

I expect HTTP 200, `{"status":"ok"}`, `Cache-Control: no-store`, and a different
`X-Request-Id` for each request. I use this endpoint to check the process, not
future database readiness.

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
client/src/                       React entry point, screen, and styles
client/vite.config.ts            React build and local API proxy
server/src/app.js                Express factory and middleware ordering
server/src/server.js             Environment loading and startup
server/src/config/env.js         Zod environment validation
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

## Why I use test dependency overrides

I pin patched `glob` 14.0.7 and `minimatch` 11.0.12 under Mocha because Mocha 12's
own ranges include vulnerable versions. I verify test discovery and `npm audit`
when changing these overrides. I will remove them once Mocha's dependency ranges
include compatible patched releases.

## How I submit the remaining work

I submit the foundation and logging/error handling together in the first PR.
I retain the original module numbers below so the remaining plan stays traceable.
I now expect 12 PRs across the original 13 modules.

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
