# Step 0.3 — Hosting the backend and database

Frontend: GitHub Pages at `https://<github-user>.github.io/transitops/` (built by CI).
Backend: any Node 22 host that offers a **deploy hook URL** (Render is one example).
Database: any **managed MySQL 8** service (Aiven for MySQL is one example).

The repository must be named `transitops` for the Pages path to match `base` in
`frontend/vite.config.js`. If it is named differently, change `base` to `/<repo-name>/`.

## 1. Database

1. Create a managed MySQL 8 instance. Note host, port, user, password, and whether TLS is required
   (it almost always is: set `DB_SSL=true`). If the provider gives you a CA certificate (Aiven does:
   *CA certificate → Download* on the service page), save it as `backend/ca.pem` and set `DB_SSL_CA=./ca.pem`
   for commands run on your machine; on the backend host, paste the certificate text into `DB_SSL_CA`.
   Without it you get *"self-signed certificate in certificate chain"*.
2. Load the schema and apply the migrations from your machine, with Node alone (no `mysql` client
   needed). Put the hosted `DB_*` values and `DB_SSL=true` in `backend/.env` (set `DB_NAME` to the
   provider's database, e.g. `defaultdb`), then:
   ```bash
   cd backend
   npm run db:setup              # schema.sql if the tables don't exist yet, then pending migrations
   npm run migrate -- --status   # every migration should say "applied"
   ```
   Put your local values back in `backend/.env` afterwards, so `npm run dev` doesn't use the hosted database.
3. Migrations are not run automatically on deploy: when a later deploy adds one, run `npm run db:setup`
   (or `npm run migrate`) against the hosted database again. For a database that already holds data,
   first prove the migration on a copy: `scripts/db/dump.sh`, then `scripts/db/migrate-copy.sh backups/<dump>.sql`
   (restores into a scratch database, migrates it, checks row counts; the real database is not touched).

## 2. Backend

Create a web service from this repository:

| Setting | Value |
|---------|-------|
| Root directory | `backend` |
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Auto-deploy | **Off**: CI deploys it only after the tests pass |

Environment variables (store as secrets on the host, never in the repository):

| Variable | Value |
|----------|-------|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | From step 1 |
| `DB_SSL` | `true` |
| `DB_SSL_CA` | Provider CA certificate text (`-----BEGIN CERTIFICATE-----` …), if it has one |
| `JWT_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CORS_ORIGIN` | `https://<github-user>.github.io` |
| `PORT` | Usually set by the host; otherwise `3001` |

Copy the service's **deploy hook URL**.

## 3. GitHub repository settings

| Where | Name | Value |
|-------|------|-------|
| Settings → Secrets and variables → Actions → **Variables** | `VITE_API_URL` | Backend origin, e.g. `https://<your-backend>.onrender.com` (no `/api`, no trailing slash) |
| Settings → Secrets and variables → Actions → **Secrets** | `BACKEND_DEPLOY_HOOK` | The deploy hook URL from step 2 |
| Settings → Pages | Source | Deploy from branch `gh-pages` |
| Settings → Branches → rule for `main` | Required status checks | `Backend tests (Jest + Supertest)` and `Frontend build` |

## 4. Check it

- Verify: `curl -i https://<backend>/api/health` returns `200` and `{"status":"ok","db":"up"}`.
- Verify: open `https://<github-user>.github.io/transitops/vehicles` directly. It should load the app
  (the 404.html fallback) and send you to the login page under `/transitops/`.
- Create the first Fleet Manager against the hosted database (not for the live demo, see below): put the hosted `DB_*` values
  (and `DB_SSL=true`) in `backend/.env` on your machine, then run
  `npm run create-user -- --name "..." --email ... --role FleetManager` in `backend/`.
- Validate: on your phone, log in on the Pages site and create a vehicle.

## Live demo (step 6.7)

The public demo is for visitors: one-click sign-in per role, made-up data, and a nightly reset so
everyone starts from the same fleet. Run it on its **own, disposable** database: the reset wipes every
table, users included.

1. **Database.** Set it up as in step 1, then load the reference dataset (5 vehicles, 3 drivers, 20 trips,
   one user per role) with the hosted values still in `backend/.env`:
   ```bash
   cd backend
   npm run db:setup
   npm run seed:reference -- --reset
   ```
   Skip `npm run create-user`: the demo users are the reference users, and the reset would delete any other account.
   Visitors can try the Team page (invite someone, change a role), but the four demo accounts themselves
   can't be changed or deactivated while `DEMO_MODE` is on, so nobody can lock the next visitor out.
2. **Backend host.** Add two environment variables to those in step 2:

   | Variable | Value |
   |----------|-------|
   | `DEMO_MODE` | `true` |
   | `DEMO_RESET_TOKEN` | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` (at least 32 characters) |

   On start-up the log says `DEMO_MODE is on`. If it also says the reset is off, the token is missing or too short.
3. **GitHub.** Settings → Secrets and variables → Actions → **Secrets** → `DEMO_RESET_TOKEN`, the same value
   as on the host. Paste it straight into GitHub and the host; never into a chat, an issue or a commit.
4. **First reset.** Actions → *Reset live demo data* → *Run workflow*. The log ends with
   `{"status":"ok","loaded":{"vehicles":5,"drivers":3,"trips":20,"users":4}}`. After that it runs every night
   at 02:00 India time (`.github/workflows/demo-reset.yml`).

Check it:

- Verify: in a private browser window, open `https://<github-user>.github.io/transitops/`. The login page
  shows *Try the live demo* with four role buttons; each signs in with one click, and the yellow banner
  names the role and offers *Try another role*.
- Verify: change something as the Fleet Manager (e.g. add a vehicle), run the workflow by hand, and see it gone.
- Validate: someone who has never seen the app tries every role in under 5 minutes without instructions.

Good to know:

- A free host that sleeps when idle takes up to a minute to answer the first request. The login page then
  says it is connecting, and the reset job retries for a few minutes.
- GitHub pauses scheduled workflows in a public repository after 60 days without a commit. Re-enable it
  from the Actions tab if the data stops resetting.
- To change the token, set a new value in both places. With `DEMO_MODE` unset (the default) every
  `/api/demo` route except the status check answers `404`, so a normal install has no demo logins and no reset.

## How CI deploys (step 0.4)

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

1. **Backend tests**: Jest + Supertest against a throwaway MySQL service container (`transitops_test`).
2. **Frontend build**: clean `npm ci` and `vite build` with `VITE_API_URL`.
3. **Deploy** (push to `main` only, and only if 1 and 2 passed): publishes `frontend/dist` to `gh-pages`
   and calls `BACKEND_DEPLOY_HOOK`.

To check the gate, open a pull request that breaks one test: the checks go red, and merging
it would not deploy, because the deploy job needs both jobs to pass.
