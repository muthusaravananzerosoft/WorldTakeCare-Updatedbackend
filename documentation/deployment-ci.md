# CI/CD deploy (GitHub Actions → MilesWeb cPanel)

Two separate pipelines:

| Part     | Repo                        | What it is                                   | Where it goes on the server                                  |
| -------- | --------------------------- | -------------------------------------------- | ------------------------------------------------------------ |
| Frontend | `jerilzerosoft/worldtaker-frontend` | **Static site** (Next.js `output: "export"`, folder `out/`) | `/home/uqdggrqf/public_html/dev/WorldTaker` (web root) |
| Backend  | this repo                   | **Node app** (cPanel "Setup Node.js App", Node 24, startup `server.cjs`) | `/home/uqdggrqf/public_html/dev/WorldTaker/Api` (subfolder of the web root) |

The frontend is **not** a Node app. Like the manual flow (build, zip the contents of `out/`, extract on the server),
its workflow only copies static files. Only the API runs under Passenger.

## Backend workflow (`.github/workflows/deploy.yml`, "Deploy API")

- **Trigger:** push to `main`, or run it by hand (Actions → Deploy API → Run workflow).
- **Concurrency:** one deploy at a time; a newer push waits for the running one.
- **Pipeline:** `npm ci` → `npm run verify` (typecheck, lint, tests, build) → package → upload →
  server swap → health check. If `verify` fails nothing is deployed.

A tar.gz with `dist/`, `server.cjs`, `package.json`, `package-lock.json` (and `.nvmrc`). On the server, **inside `APP_PATH` (= `.../WorldTaker/Api`) only**:

1. `dist` → `dist.prev` (also `package.json.prev`, `package-lock.json.prev`), then the archive is extracted
   (`dist/` is replaced cleanly).
2. cPanel Node virtualenv is activated: `$HOME/nodevenv/public_html/dev/WorldTaker/Api/24/bin/activate`.
   If that file does not exist, the workflow looks at `$HOME/nodevenv/public_html/dev/WorldTaker/Api/*/bin/activate`
   and uses the highest version; if none exist it stops with a clear message (nothing is changed).
3. `npm ci --omit=dev` (falls back to `npm install --omit=dev`). If `node_modules` is cPanel's symlink into the
   nodevenv, `npm install --omit=dev` is used directly so the link is kept.
4. `mkdir -p tmp && touch tmp/restart.txt` → Passenger restarts the app on the next request.
5. The runner calls `https://api.worldtaker.zerosoft.in/api/v1/health` with retries.

**The backend deploy never touches anything outside `Api/`** — not the frontend `index.html`, `_next/`, `.htaccess`,
`.well-known/` etc. in the parent web root. Inside `Api/` it never touches `.env`, `uploads/` (or `MEDIA_STORAGE_DIR`), `tmp/`;
`node_modules` is only changed by npm. If extraction or `npm` fails, `dist.prev` is moved back automatically.
The uploaded archive sits briefly in the SSH user's home directory and is deleted afterwards.

**Database migrations are NOT run by CI.** Apply new files in `database/migrations/` manually in phpMyAdmin
(in filename order) _before_ merging code that needs them.

## Frontend workflow (frontend repo `.github/workflows/deploy.yml`, "Deploy Web (static)")

- Node 24 → `npm ci --legacy-peer-deps` → `npm run build` → check `out/index.html` → tar.gz of the **contents** of `out/` → upload → update the web root.
- **Protected paths** in the web root, never deleted or overwritten: `Api/` (the backend), `.htaccess`, `.well-known/`, `cgi-bin/`,
  `.user.ini`, `php.ini`, `tmp/`, `.deploy/`. The deploy aborts before changing anything if the archive contains a path starting
  with `Api/` or an `.htaccess`.
- **Manifest:** `.deploy/manifest.txt` lists the files deployed last time.
  1. Back up the current frontend files (except protected paths) to `.deploy/prev-build.tar.gz`.
  2. Extract the new build.
  3. Delete only files from the old manifest that are not in the new build (emptied folders are removed too).
  4. Write the new manifest.
  On the first run there is no manifest, so nothing is deleted — files are only overwritten/added. Files that were uploaded
  by hand before CI existed are therefore never removed automatically.
- No restart step (static files). No Node app, no `npm install` on the server.

## GitHub secrets (each repo → Settings → Secrets and variables → Actions)

| Secret     | Backend repo value                                   | Frontend repo value                              |
| ---------- | ---------------------------------------------------- | ------------------------------------------------ |
| `SSH_KEY`  | OpenSSH ed25519 private key, no passphrase           | same (can be the same key)                       |
| `SSH_HOST` | `103.102.234.15`                                     | `103.102.234.15`                                 |
| `SSH_USER` | `uqdggrqf`                                           | `uqdggrqf`                                       |
| `SSH_PORT` | `22999`                                              | `22999`                                          |
| `APP_PATH` | `/home/uqdggrqf/public_html/dev/WorldTaker/Api`      | `/home/uqdggrqf/public_html/dev/WorldTaker`      |

Frontend only, optional: `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_API_ORIGIN` (build-time; defaults point at
`https://api.worldtaker.zerosoft.in`). Optional repository variables: `API_HEALTH_URL` (backend), `WEB_HEALTH_URL` (frontend smoke test).

The matching public key must be in `~/.ssh/authorized_keys` of `uqdggrqf`. The runner trusts the host key it sees on first connect (`ssh-keyscan`).

## One-time cPanel setup

1. **API only:** cPanel → **Setup Node.js App**: Node.js **24**, mode *Production*, application root `public_html/dev/WorldTaker/Api`,
   **startup file = `server.cjs`**. Keep the production `.env` and `uploads/` in `Api/` (never overwritten by CI).
2. **Frontend:** no Node app. The static files live directly in `public_html/dev/WorldTaker`.
3. First deploys: run each workflow once (Actions → Run workflow) and check the site and `GET /api/v1/health`.

## Roll back

**Backend** — over SSH:

```bash
cd /home/uqdggrqf/public_html/dev/WorldTaker/Api
rm -rf dist && mv dist.prev dist
cp -p package.json.prev package.json && cp -p package-lock.json.prev package-lock.json
source "$HOME/nodevenv/public_html/dev/WorldTaker/Api/24/bin/activate" && npm install --omit=dev   # only if dependencies changed
mkdir -p tmp && touch tmp/restart.txt
```

**Frontend** — over SSH (restores the files saved before the last deploy; does not touch `Api/`):

```bash
cd /home/uqdggrqf/public_html/dev/WorldTaker
tar -xzf .deploy/prev-build.tar.gz
```

Only one previous build is kept. To go further back, re-run the workflow from an older commit (or revert on `main`).
A database migration that was already applied is **not** reverted.

## Notes

- Shared hosting limits (CloudLinux LVE) can kill `npm ci` if memory/processes are low; re-run the workflow.
- The deploy key should be dedicated to this account; rotate by replacing `SSH_KEY` and the authorized key.
