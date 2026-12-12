# CampusHub

CampusHub helps students find campus spaces and equipment and reserve available time slots. Anyone can filter resources by type and see which ones are available. With a provisioned account, students can sign in, book an available resource, view their own reservations, and cancel a booking to release its slot. The API rejects overlapping bookings for the same resource, including competing requests submitted at the same time.

The frontend uses React, TypeScript, and Vite. The backend uses Node.js, Express, and Mongoose with MongoDB. Nginx serves the production frontend and forwards API requests.

**Live services** · [CampusHub frontend](https://campushub-lab11-web-h0r8.onrender.com/) · [Direct API health](https://campushub-lab11-api-h0r8.onrender.com/api/v1/health) · [Proxied API health](https://campushub-lab11-web-h0r8.onrender.com/api/v1/health)

## Architecture

```mermaid
flowchart TD
    Browser["Browser: React UI and typed API client"]
    Entry["Frontend entry: Nginx on Render or Compose, Vite for native development"]
    subgraph API["Express API"]
        Routes["Request middleware and routes"]
        Controllers["Controllers: HTTP validation and responses"]
        Services["Services: booking rules and data access"]
        Models["Mongoose models: persistence schemas"]
        Routes --> Controllers --> Services --> Models
    end
    Atlas[("MongoDB Atlas: production")]
    Local[("Single-node MongoDB replica set: local")]
    Contracts["Shared TypeScript API contracts"]

    Browser -->|"App assets and relative /api requests"| Entry
    Entry -->|"/api/v1 proxy (HTTPS on Render)"| Routes
    Models -->|"Render API"| Atlas
    Models -->|"Native or Compose API"| Local
    Contracts -.->|"Type declarations"| Browser
    Contracts -.->|"Type declarations"| Controllers
```

At runtime the frontend sends relative API requests through Nginx or Vite. On Render, Nginx and Express run as separate services and the API connects to Atlas. Express middleware parses and checks requests, and the routes select the controllers. Controllers handle HTTP and delegate to services. Services coordinate booking rules and database operations through Mongoose models. Those boundaries keep status and JSON handling separate from reservation logic, so both can be checked independently. The local app uses its own replica set. OpenAPI, shared types, and GitHub Actions support development and verification. [Typed API client](client/src/api/) · [Shared contracts](shared/types/api.d.ts) · [OpenAPI](docs/openapi.yaml) · [CI workflow](.github/workflows/ci.yml)

## Prerequisites and checkout

| Path | Requirements |
| --- | --- |
| All | Git and a supported PowerShell 7 release (`pwsh`, 7.3 or later for native command argument handling). Use the same command blocks on Windows, Linux, and macOS with those tools on `PATH`. |
| Native Node and tests | Node.js **24 LTS**, at least **24.15.0** on the 24.x line for the locked frontend tooling, and npm 11. Root and client have separate lockfiles. The technical baseline used Node 24.21.0 locally and 24.23.0 on hosted CI. |
| Native database | MongoDB Community Server `mongod` and MongoDB Shell `mongosh` on `PATH`. Use a current 8.0 patch release for this setup. The API requires a replica set or sharded cluster. The instructions create a single-member replica set. |
| Docker | Docker Desktop in Linux container mode or Docker Engine with BuildKit and the Compose plugin supporting `up --wait` and `--wait-timeout`. Phase 2C verified Engine 29.9.3 and Compose 5.7.1. You can run the Compose app without a host Node or MongoDB installation. |
| Browser tests | Playwright's Chromium, Firefox, and WebKit, plus browser OS libraries on Linux. npm provisions the pinned MongoDB **8.0.40** test binary during root installation. See [Run the test suite](#run-the-test-suite). |

On Windows, install MongoDB and MongoDB Shell and add their `bin` directories to `PATH`. On macOS or Linux, use MongoDB's instructions for your OS and run the project commands in `pwsh`. If your installer offers a system service, these steps use a dedicated foreground process and a new data directory. [MongoDB Community installation](https://www.mongodb.com/docs/manual/installation/) · [MongoDB Shell installation](https://www.mongodb.com/docs/mongodb-shell/install/)

```powershell
git clone https://github.com/jiatongzhu123/campushub-backend.git
Set-Location campushub-backend
```

Choose one local setup below. Compose uses loopback ports `3000`, `5000`, and `27017`. Native development uses `3000`, `5173`, and `27017`. Stop only your own stack before switching paths so those ports are free. Both setups use synthetic accounts and local MongoDB.

## Run locally with Docker Compose

From the repository root, choose a unique project name. The small temporary override gives this project's API and frontend separate image tags. The tracked Compose file still defines the builds, networks, health checks, ports, and data volume. Both Docker builds use the repository root as context for the shared types. [Compose file](docker-compose.yml) · [API Dockerfile](Dockerfile) · [Frontend Dockerfile](client/Dockerfile)

```powershell
if (Test-Path -LiteralPath .env) { throw 'A local .env already exists. Keep it for your existing stack.' }
Copy-Item -LiteralPath .env.example -Destination .env
$project = 'campushub-dev-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$composeOverride = Join-Path ([IO.Path]::GetTempPath()) "$project.compose.yml"
@"
services:
  backend:
    image: ${project}-backend:local
  frontend:
    image: ${project}-frontend:local
"@ | Set-Content -LiteralPath $composeOverride -Encoding utf8
$compose = @('-p', $project, '-f', 'docker-compose.yml', '-f', $composeOverride)

docker compose @compose build --pull
if ($LASTEXITCODE -ne 0) { throw 'Compose image build failed.' }
```

Replace the template placeholders before startup. At the masked prompt, choose a synthetic password of at least 12 characters. Keep it for local sign-in as `local-student`. The helper produces the verifier, and the commands capture the verifier and signing key without printing them.

```powershell
$key = docker run --rm --network none "${project}-backend:local" node -p "require('node:crypto').randomBytes(32).toString('base64')"
if ($LASTEXITCODE -ne 0 -or -not $key) { throw 'Signing key generation failed.' }
$verifierJson = Read-Host -Prompt 'Local account password' -MaskInput |
  docker run --rm -i --network none "${project}-backend:local" node dist/scripts/hash-password.js
if ($LASTEXITCODE -ne 0 -or -not $verifierJson) { throw 'Password verifier generation failed.' }
$verifier = $verifierJson | ConvertFrom-Json
$accounts = ConvertTo-Json -Compress -InputObject @(
  @{ userId = 'local-student'; salt = $verifier.salt; hash = $verifier.hash }
)
@(
  'MONGODB_URI=mongodb://db:27017/campushub_local?replicaSet=campushub'
  "CAMPUSHUB_JWT_KEY=$key"
  'CAMPUSHUB_JWT_ISSUER=campushub-local'
  'CAMPUSHUB_JWT_AUDIENCE=campushub-api-local'
  "CAMPUSHUB_AUTH_USERS='$accounts'"
) | Set-Content -LiteralPath .env -Encoding utf8

docker compose @compose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Compose configuration is invalid.' }
docker compose @compose up --no-build --detach --wait --wait-timeout 180
if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed. Inspect the service logs.' }
docker compose @compose ps
docker compose @compose exec -T backend node dist/scripts/seed-demo-resources.js --database campushub_local
```

Compose starts MongoDB, initializes `campushub` on a fresh volume, and waits for a writable primary. The API health check reads resources before the frontend starts. Open [the local Compose frontend](http://127.0.0.1:3000/), sign in, and try **Demo Study Room** or **Demo 3D Printer**. The direct and proxied API health checks should both return `{"status":"ok"}`.

```powershell
Invoke-RestMethod 'http://127.0.0.1:5000/api/v1/health'
Invoke-RestMethod 'http://127.0.0.1:3000/api/v1/health'
docker compose @compose logs --tail 40 db backend frontend
docker compose @compose stop
```

`stop` retains containers and the project's `mongo_data` volume, including resources and reservations. Save the project name and override path and reuse them with `up --no-build --detach --wait` to reopen the same database. `docker compose down -v` deletes named volume data. Keep the unauthenticated local MongoDB port on loopback and keep the generated `.env` out of Git.

## Run locally with standard Node

**Terminal 1.** Start a native MongoDB process with its own fresh directory. Leave it running.

```powershell
$mongoDataPath = Join-Path ([IO.Path]::GetTempPath()) ('campushub-dev-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $mongoDataPath | Out-Null
mongod --replSet campus-local --bind_ip 127.0.0.1 --port 27017 --dbpath $mongoDataPath
```

**Terminal 2.** From the repository root, initialize the replica set and wait for a primary. The MongoDB shell connects directly for initialization. Retain the replica-set URI in this shell for the seed command and API.

```powershell
$mongoAdmin = 'mongodb://127.0.0.1:27017/admin?directConnection=true'
mongosh $mongoAdmin --quiet --norc --eval 'rs.initiate({_id:"campus-local",members:[{_id:0,host:"127.0.0.1:27017"}]})'
if ($LASTEXITCODE -ne 0) { throw 'Replica set initialization failed.' }
mongosh $mongoAdmin --quiet --norc --eval 'for (let i = 0; i < 30 && !db.hello().isWritablePrimary; i++) sleep(1000); quit(db.hello().isWritablePrimary ? 0 : 1)'
if ($LASTEXITCODE -ne 0) { throw 'MongoDB did not elect a primary.' }
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/campushub_local?replicaSet=campus-local'

npm ci
npm ci --prefix client
npm run build
node dist/scripts/seed-demo-resources.js --database campushub_local
```

In the same shell, provision the local account and start the API. The API reads process environment variables. This path configures them directly in the shell. Use a masked prompt for a synthetic password of at least 12 characters.

```powershell
$env:PORT = '3000'
$env:NODE_ENV = 'development'
$env:CLIENT_ORIGIN = ''
$env:CAMPUSHUB_JWT_ISSUER = 'campushub-local'
$env:CAMPUSHUB_JWT_AUDIENCE = 'campushub-api-local'
$key = node -p "require('node:crypto').randomBytes(32).toString('base64')"
if ($LASTEXITCODE -ne 0 -or -not $key) { throw 'Signing key generation failed.' }
$env:CAMPUSHUB_JWT_KEY = $key
$verifierJson = Read-Host -Prompt 'Local account password' -MaskInput |
  npm run auth:hash-password --silent
if ($LASTEXITCODE -ne 0 -or -not $verifierJson) { throw 'Password verifier generation failed.' }
$verifier = $verifierJson | ConvertFrom-Json
$env:CAMPUSHUB_AUTH_USERS = ConvertTo-Json -Compress -InputObject @(
  @{ userId = 'local-student'; salt = $verifier.salt; hash = $verifier.hash }
)
npm start
```

**Terminal 3.** From the repository root, start Vite and open [the native frontend](http://127.0.0.1:5173/). Vite proxies `/api` to `http://localhost:3000`. The API listens on `0.0.0.0`, so use this setup on a trusted local development machine. [Vite proxy configuration](client/vite.config.ts)

```powershell
npm run dev --prefix client -- --host 127.0.0.1 --port 5173 --strictPort
```

From another terminal, check the direct and proxied API. Both should return `{"status":"ok"}`.

```powershell
Invoke-RestMethod 'http://127.0.0.1:3000/api/v1/health'
Invoke-RestMethod 'http://127.0.0.1:5173/api/v1/health'
```

For either path, sign in as `local-student` and book a future slot on a seeded resource. Request the same slot again to see the double-booking message. Under **My Bookings**, cancel the first reservation, then request the same slot and check that the new booking appears. Keep the account and database local. For native shutdown, press **Ctrl+C** in the Vite and API terminals, then stop the dedicated `mongod` the same way. Reusing its data directory retains local data. The automated test databases are separate and disposable.

## Environment variables

Use the generated `.env` for Compose, backend shell variables for native development, and the existing Render service environment for production. Keep database credentials, the signing key, and password verifiers out of Git and out of frontend variables. The frontend uses relative API URLs and requires no `VITE_*` settings. The shared template contains placeholders. [.env.example](.env.example) · [Backend configuration](src/config/) · [Nginx template](client/nginx.conf.template) · [Render Blueprint](render.yaml)

| Setting | Component and requirement | Purpose and safe example | Sensitive |
| --- | --- | --- | --- |
| `MONGODB_URI` | API and seed utility, required | Replica-set URI. Native `mongodb://127.0.0.1:27017/campushub_local?replicaSet=campus-local`, Compose `mongodb://db:27017/campushub_local?replicaSet=campushub`. Use `<Atlas driver URI>` in production. | Treat as secret when it carries credentials |
| `PORT` | API and Nginx, optional with defaults | Native API defaults to `3000`. Compose uses API `5000` and internal Nginx `80`. Render sets `10000` for both services. | No |
| `NODE_ENV` | API, optional locally | Container and Render set `production`. Native example uses `development`. | No |
| `CLIENT_ORIGIN` | API, optional explicit cross-origin allowlist. Configured on Render | Exact frontend origin with no path or trailing slash. Example `http://127.0.0.1:5173`. Leave empty for the local same-origin proxy. | No |
| `CAMPUSHUB_JWT_KEY` | API, required | Exactly 32 random bytes in standard base64. Generate locally with the commands above. Production keeps a deployment-specific key. | Yes |
| `CAMPUSHUB_JWT_ISSUER` | API, required | Token issuer, e.g. `campushub-local`. | No |
| `CAMPUSHUB_JWT_AUDIENCE` | API, required | Token audience, e.g. `campushub-api-local`. | No |
| `CAMPUSHUB_AUTH_USERS` | API, required | Non-empty JSON array of case-sensitive `userId` values and base64 scrypt `salt` and `hash` fields. Use the masked helper and keep real verifiers private. | Yes |
| `CAMPUSHUB_API_UPSTREAM` | Nginx, required for API forwarding | Upstream HTTP(S) origin with no path. Compose uses `http://backend:5000` and Render uses the API's public HTTPS origin. The image defaults to `pending`, which returns 503 for API requests. | No |
| `MONGOMS_SYSTEM_BINARY`, `MONGOMS_DOWNLOAD_DIR` | Test tooling, optional | Path to a compatible `mongod` executable or a dedicated binary cache directory. Keep the project test binary at `8.0.40`. | No |
| `PLAYWRIGHT_BROWSERS_PATH` | Browser tooling, optional | Custom browser cache directory, e.g. `<browser-cache-dir>`. Use the same path for installation and test execution. | No |
| `CAMPUSHUB_E2E_PASSWORD`, `CAMPUSHUB_E2E_RUN_ID` | Browser harness, provisioned automatically | Per-run synthetic password and run ID. The host app accounts are separate. | Password only |

The Nginx image manages its resolver and environment substitution settings. The API image build disables the MongoDB test postinstall download, since the production image connects through `MONGODB_URI` and the tests run separately.

The API uses 15-minute HS256 bearer tokens. The browser holds its token in memory until sign-out, expiry, or reload. Each account gets its own verifier. IDs are case-sensitive and support up to 128 letters, digits, periods, underscores, at signs, or hyphens. The account IDs `.` and `..` are reserved. Use HTTPS outside loopback. Keep runtime secrets in the API environment so they stay out of source control, build contexts, and the public browser bundle. [Authentication configuration](src/config/auth.ts) · [Security audit](docs/security-audit.md)

## API and booking behavior

Routes below share the `/api/v1` prefix. Responses use JSON. API errors have `code` and `message` fields. For full schemas, query parameters, and error responses, see the [OpenAPI contract](docs/openapi.yaml) and [shared API contracts](shared/types/api.d.ts).

| Operation | Access and result |
| --- | --- |
| `GET /health` | Public health response, HTTP 200. |
| `POST /auth/login` | Provisioned user ID and password. Returns a session at 200, invalid credentials at 401, and rate-limit responses at 429. |
| `GET /resources` | Public list, HTTP 200. Supports `type` (`ROOM`, `EQUIPMENT`, `LAB`), `isAvailable`, and pagination. |
| `POST /reservations` | Owner's bearer token and matching `userId` required. Valid bookings return 201. Missing resources return 404. Overlapping bookings and unavailable resources return 409 with distinct error codes. |
| `GET /reservations/user/{userId}` | Bearer token must match the requested user. Returns 200 with a JSON array, including cancelled bookings. A different user receives 403. |
| `PATCH /reservations/{id}/cancel` | Owner's bearer token required. Returns 200 on cancellation and on a repeat cancellation. A missing reservation or one belonging to another user returns 404. |

Protected routes return 401 for a missing or invalid bearer token. Booking requests accept the documented scalar fields, and Express limits JSON bodies to 16 KiB. The reservation transaction updates the resource before checking active overlaps and inserting a reservation. Competing requests for that resource contend on the same document. Adjacent slots can meet at an endpoint, and cancelled reservations no longer block the slot. The list endpoints support `limit` and `after` and keep the array response shape. A paged response with more results includes `X-Next-Cursor`. [Reservation service](src/services/reservation.service.ts) · [List pagination](src/controllers/listPagination.ts)

## Run the test suite

From a fresh checkout, run the following in the repository root after stopping the local app. Playwright needs ports `3000` and `5173` available. Root `npm ci` downloads MongoDB `8.0.40` via the `mongodb-memory-server` postinstall hook before testing. Test-time downloads are disabled. If setup did not provision the binary, retry with `npm rebuild mongodb-memory-server`, or set `MONGOMS_SYSTEM_BINARY` to a compatible local `8.0.40` executable before running tests. On supported Linux hosts replace the browser installation line with `npm exec -- playwright install --with-deps chromium firefox webkit` to install OS libraries too.

```powershell
npm ci
npm ci --prefix client
npm exec -- playwright install chromium firefox webkit
npm test
```

The single root test command runs these suites once, in order. The isolated test harnesses use local databases and synthetic authentication, including the E2E replica set that ignores any ambient `MONGODB_URI`.

| Order | Suite | Tests in the verified baseline |
| ---: | --- | ---: |
| 1 | Backend Jest unit and integration with coverage | 141 |
| 2 | Backend legacy Node | 27 |
| 3 | Frontend Node | 7 |
| 4 | Frontend Vitest with coverage | 31 |
| 5 | Playwright Chromium, Firefox, and WebKit | 12 (4 per browser) |
| | **Total** | **218 passing, zero failures** |

| Full-source coverage | Statements | Branches | Functions | Lines | Minimums |
| --- | ---: | ---: | ---: | ---: | --- |
| Backend Jest | 85.43% | 92.76% | 88.46% | 85.43% | 81% on each metric across `src/`, plus 90% statements and branches separately for controllers and services |
| Frontend Vitest | 97.36% | 92.98% | 100.00% | 97.30% | 85% on each metric |

Coverage summaries are written to `coverage/coverage-summary.json` and `client/coverage/coverage-summary.json`. Playwright owns its temporary MongoDB directory and cleans it up on normal completion. The Phase 2C repeated run passed 24 cases. Use `npm run test:backend` or `npm run test:frontend` to run that package's suites with coverage. [Hosted tests and coverage](https://github.com/jiatongzhu123/campushub-backend/actions/runs/48717655301) · [Jest config](jest.config.ts) · [Vitest config](client/vitest.config.ts) · [Playwright config](playwright.config.ts)

```powershell
npm run test:jest
npm run test:legacy
npm run test:node --prefix client
npm run test:coverage
npm run test:coverage --prefix client
npm run test:e2e
npm run test:e2e -- --repeat-each=2
npm run lint
npm run lint --prefix client
npm run build
npm run build --prefix client
npm run test:types --prefix client
```

Run both dependency scopes in each package. The full check includes development packages. The production-only report is supplemental. Phase 2C's four live checks returned zero findings. Rerun them when reviewing dependency changes.

```powershell
npm audit --json --include=dev --offline=false --registry=https://registry.npmjs.org/ --loglevel=http
npm audit --json --omit=dev --offline=false --registry=https://registry.npmjs.org/ --loglevel=http
npm audit --prefix client --json --include=dev --offline=false --registry=https://registry.npmjs.org/ --loglevel=http
npm audit --prefix client --json --omit=dev --offline=false --registry=https://registry.npmjs.org/ --loglevel=http
```

## CI and production handoff

GitHub Actions installs both lockfiles and Playwright's browsers, then verifies lint, types, all tests, coverage, and production builds. Separate jobs audit both packages against the live npm registry and build and smoke-test the Docker stack using isolated data. The Lab 8 repair workflow is scoped to the exercise branch and validates the generated source change before opening a repair PR for review. The production API uses the pinned Node 24.23.0 image, production dependencies, and the non-root `node` user. Render supplies runtime secrets to the API. [CI workflow](.github/workflows/ci.yml) · [Repair exercise](https://github.com/jiatongzhu123/campushub-backend/pull/2) · [Deployment guide](docs/deployment.md)

The verified deployed technical commit is `56e424f0c18f7ff92dd4362d8a6742550d2d8f6f` on both existing Render Free services. Deployments are manual after matching GitHub checks pass. Later documentation commits have their own Git history. The services can spin down after inactivity and take about a minute to wake. Check API health and refresh the frontend if the first resource load times out. [Technical commit](https://github.com/jiatongzhu123/campushub-backend/commit/56e424f0c18f7ff92dd4362d8a6742550d2d8f6f) · [Render Free service behavior](https://render.com/docs/free#spinning-down-on-idle)

## Prompt trajectory and screencast

The [Prompt Trajectory Report](docs/prompt-trajectory-report.md) covers the evolution of agent rules, reservation conflict logic, Playwright steering, and the SDLC reflection.

### Screencast

[Watch the CampusHub Lab 12 screencast](https://youtu.be/E1g3fJ7J6Qo). The walkthrough demonstrates the live reservation workflow, agent steering, and CI and local tests.
