# Notes App

Cohort 10 — MERN assignment for Khizar Nadeem.

A personal notes application built incrementally with React, Express, Node.js,
and MongoDB. Module 1 provides the runnable project foundation. Authentication,
database integration, and note management are added in later modules.

## Requirements

- A supported Node.js release, version **22.14 or newer**. Prefer the latest
  patched Node 22 release (`nvm install` / `nvm use` reads `.nvmrc`).
- npm **10 or newer**.
- Git.

MongoDB and Docker are not needed for module 1.

## Local setup

Run these commands from the repository root:

```bash
npm ci
cp server/.env.example server/.env
cp client/.env.example client/.env
npm run dev
```

Open <http://127.0.0.1:5173> to see the Notes App welcome screen. The API listens
on <http://127.0.0.1:3000>. Stop both development processes with **Ctrl+C**.

The root package uses npm workspaces. Install dependencies from the root and
commit the single root `package-lock.json`; do not create separate lockfiles in
the client/server directories.

## Environment configuration

Real `.env` files are ignored by Git; only placeholder `.env.example` files are
committed. Deployment environment variables take precedence over server `.env`
values. The server loads its `.env` relative to its own directory, independently
of the shell's current directory.

| File          | Setting            | Default                 | Purpose                                                              |
| ------------- | ------------------ | ----------------------- | -------------------------------------------------------------------- |
| `server/.env` | `NODE_ENV`         | `development`           | `development`, `test`, or `production`                               |
| `server/.env` | `HOST`             | `127.0.0.1`             | Server bind address; container networking is configured in module 13 |
| `server/.env` | `PORT`             | `3000`                  | Integer port between 1 and 65535                                     |
| `client/.env` | `VITE_APP_NAME`    | `Notes App`             | Public display name compiled into the frontend                       |
| `client/.env` | `API_PROXY_TARGET` | `http://127.0.0.1:3000` | Backend target for Vite's development proxy                          |

If the API port changes, update `API_PROXY_TARGET` to match. Restart development
processes after changing environment configuration. Invalid server configuration
causes startup to fail without echoing the supplied values.

**All `VITE_*` variables are public.** Never put credentials, database connection
strings, or session secrets there. Database/session settings will be introduced
in their respective modules, rather than adding unused secrets now.

## Commands

| Command                | Result                                                     |
| ---------------------- | ---------------------------------------------------------- |
| `npm run dev`          | Start both client and server with automatic reload         |
| `npm run dev:client`   | Start only Vite on port 5173                               |
| `npm run dev:server`   | Start only Express with Node watch mode                    |
| `npm start`            | Start the API without watch mode                           |
| `npm run build`        | Build the frontend into `client/dist`                      |
| `npm run preview`      | Preview the built frontend locally on port 4173            |
| `npm test`             | Run backend foundation tests with Mocha/Chai and Supertest |
| `npm run lint`         | Check JavaScript/JSX with ESLint                           |
| `npm run format:check` | Check formatting without changing files                    |
| `npm run format`       | Format project files, excluding CodeRabbit configuration   |
| `npm run check`        | Run lint, formatting, tests, and frontend build            |
| `npm audit`            | Check the installed dependency graph for known advisories  |

The backend is plain JavaScript and does not need a compilation step. Vite
preview is a local build check, not a production server. Its API proxy is not
configured; API integration currently uses the development server. Production
serving and proxy configuration arrive with Dockerization in module 13.

## How to test module 1

1. Run `npm run check`. All checks should pass.
2. Run `npm run dev` and open <http://127.0.0.1:5173>. Verify the welcome screen
   appears without browser console errors, including at a narrow viewport.
3. In another terminal, check the API directly:

   ```bash
   curl -i http://127.0.0.1:3000/api/health
   ```

   Expect HTTP `200`, JSON `{"status":"ok"}`, and `Cache-Control: no-store`.
   This reports process health only, not database readiness.

4. Check the Vite development proxy:

   ```bash
   curl -i http://127.0.0.1:5173/api/health
   ```

   Expect the same health response.

5. Check an unknown API route:

   ```bash
   curl -i http://127.0.0.1:3000/api/missing
   ```

   Expect HTTP `404`. Standardized JSON error responses and Pino logging arrive
   in module 2.

6. Stop development processes with Ctrl+C. Confirm the API is no longer reachable.
7. On Bash, run `PORT=invalid npm start`. Expect a nonzero exit and
   `Invalid environment configuration: PORT`. This does not modify `.env`.
8. Run `npm run build` and `npm run preview`, then open
   <http://127.0.0.1:4173> to check the production frontend bundle. Stop with Ctrl+C.
9. Run `git status --short --untracked-files=all`. Local `.env`, `node_modules`,
   `client/dist`, and `docs` files must not appear as files to commit.

Automated tests cover the health response, unknown routes, configuration defaults,
explicit overrides, invalid settings, and exclusion of unrelated secret values.
Frontend Jest tests start with interactive frontend features in module 7.

### Test dependency security overrides

Mocha 12 currently requests older `glob` and `minimatch` majors with known
advisories. Root-level overrides scoped to Mocha select patched `glob` 14.0.7
and `minimatch` 11.0.12. These preserve the file-discovery/matching APIs used by
our test runner. Verify test discovery and `npm audit` whenever updating them;
remove the overrides once Mocha's own dependency ranges include patched releases.

## Structure

```text
client/
  src/                 React entry point, initial screen, and styles
  vite.config.js       React build and local API proxy
server/
  src/app.js           Express application factory; does not open a port
  src/server.js        Environment loading, startup, and bounded shutdown
  src/config/env.js    Zod environment validation
  tests/               Mocha/Chai and HTTP tests
eslint.config.js       Shared lint configuration
package.json          Workspace scripts
package-lock.json     Reproducible dependency graph
```

Feature-specific folders are added when they contain implementation. Backend
features will separate routes, controllers, services, repositories, and models.
Planning documents under `docs/` stay local and are deliberately ignored.
Reviewer-facing instructions live in this README. `.coderabbit.yaml` is preserved
unchanged and excluded from formatting.

## Delivery modules

| Module | Scope                                                                   |
| ------ | ----------------------------------------------------------------------- |
| 1      | Project foundation, environment configuration, health endpoint, tooling |
| 2      | Pino logging and global error handling                                  |
| 3      | MongoDB schemas and repositories                                        |
| 4      | Authentication API and persistent sessions                              |
| 5      | Security middleware and authorization policy                            |
| 6      | Private notes CRUD API and rich text sanitization                       |
| 7      | Frontend authentication and application shell                           |
| 8      | Notes dashboard                                                         |
| 9      | Rich text editor and note creation                                      |
| 10     | Note editing and deletion                                               |
| 11     | Responsive UI and accessibility                                         |
| 12     | Integration coverage and automated CI checks                            |
| 13     | Dockerization, `.dockerignore`, SonarQube, and delivery documentation   |

Each module uses its own branch. Implementation and testing are followed by the
owner's approval before opening a PR from the fork to the mentor's repository.
After the mentor merges it, sync the fork's `main`, rebase the completed branch
onto that updated `main`, preserve the completed branch, and create the next
module branch **from `main`**. Review fixes stay on the relevant module branch.
