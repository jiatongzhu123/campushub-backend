# CampusHub

CampusHub has an Express and Mongoose API at the repository root and a React, TypeScript, and Vite client in `client/`.

Use Node.js 24 LTS with npm 11. CI uses Node.js 24. The packages have separate lockfiles and both use `npm ci`.

## Run locally with Docker Compose

Start Docker Desktop with Linux containers, or use Docker Engine with BuildKit and the Compose plugin. Run these commands from the repository root. Both images use the root build context so the frontend can import the shared API types.

```powershell
docker build -t campushub-backend .
docker build -f client/Dockerfile -t campushub-frontend .
```

Use `.env.example` as the configuration reference. For a fresh setup, generate `.env` in PowerShell 7 with a local password of at least 12 characters. The file contains the signing key and password verifier. Retain it locally and use the same password to sign in as `compose-student`.

```powershell
if (Test-Path -LiteralPath .env) { throw 'A local .env already exists.' }
$key = docker run --rm campushub-backend node -p "require('node:crypto').randomBytes(32).toString('base64')"
if ($LASTEXITCODE -ne 0) { throw 'Could not generate the signing key.' }
$verifier = Read-Host -Prompt 'Local account password' -MaskInput |
  docker run --rm -i campushub-backend node dist/scripts/hash-password.js |
  ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $verifier) { throw 'Could not generate the password verifier.' }
$accounts = ConvertTo-Json -Compress -InputObject @(
  @{ userId = 'compose-student'; salt = $verifier.salt; hash = $verifier.hash }
)
$databaseUri = [UriBuilder]::new('mongodb', 'db', 27017, 'campushub_local')
$databaseUri.Query = 'replicaSet=campushub'
@(
  "MONGODB_URI=$($databaseUri.Uri.AbsoluteUri)"
  "CAMPUSHUB_JWT_KEY=$key"
  'CAMPUSHUB_JWT_ISSUER=campushub-local'
  'CAMPUSHUB_JWT_AUDIENCE=campushub-api-local'
  "CAMPUSHUB_AUTH_USERS='$accounts'"
) | Set-Content -LiteralPath .env -Encoding utf8
```

To change the local account password later, run the masked prompt and regenerate `$accounts`, update `CAMPUSHUB_AUTH_USERS` in `.env`, then rerun `docker compose up -d` to apply it. Keep all Compose credentials local.

```powershell
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
docker compose exec -T db mongosh --quiet campushub_local --eval 'db.resources.updateOne({name:"Local study room"},{$setOnInsert:{type:"ROOM",location:"Library",isAvailable:true}},{upsert:true})'
```

Open `http://127.0.0.1:3000/` and sign in to book the room. The API health endpoint is `http://127.0.0.1:5000/api/v1/health`. Compose waits for MongoDB to elect a primary and for the API to read from it before starting the frontend. The `mongo_data` volume keeps resources and reservations across container recreation. `docker compose stop` stops the stack and retains its data.

The React bundle uses relative API URLs and needs no Vite environment variables for Compose. Compose sets the frontend's runtime `CAMPUSHUB_API_UPSTREAM` to the backend service on its Docker network and reads backend settings from `.env`. Only the local host can reach the published ports, including the development MongoDB on `127.0.0.1:27017`, which runs without database authentication. Use the Docker stack only for local development and keep the app accounts separate from production accounts. For the cloud configuration, see [deployment setup](docs/deployment.md).

## Run locally

Set `MONGODB_URI` in the backend process environment to a MongoDB replica set or sharded cluster. Booking uses a transaction that locks the selected resource while checking the interval and inserting the reservation. A single-node replica set is sufficient for local development. The optional `PORT` variable defaults to `3000`. Set environment variables in the shell or deployment secret store. Keep the URI and authentication material out of Git.

### Prepare an empty local database

With MongoDB Server and `mongosh` available on your PATH, start a development replica set bound to loopback. Leave this terminal running. For an existing supported deployment, use its connection URI and skip this local setup.

```powershell
$mongoDataPath = Join-Path ([IO.Path]::GetTempPath()) ('campushub-dev-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $mongoDataPath | Out-Null
mongod --replSet campus-local --bind_ip 127.0.0.1 --port 27017 --dbpath $mongoDataPath
```

From another terminal, initialize the set. After it elects a primary, seed a bookable room in the new development database.

```powershell
mongosh 'mongodb://127.0.0.1:27017/admin?directConnection=true' --eval 'rs.initiate({_id:"campus-local",members:[{_id:0,host:"127.0.0.1:27017"}]})'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/campushub_local?replicaSet=campus-local'
mongosh $env:MONGODB_URI --eval 'db.resources.updateOne({name:"Local study room"},{$set:{type:"ROOM",location:"Library",isAvailable:true}},{upsert:true})'
```

### Provision local accounts

The API signs 15-minute HS256 tokens for explicitly provisioned accounts after verifying a password with scrypt. The browser holds the token in memory until sign-out, expiry, or reload. Use HTTPS when serving the app outside loopback.

| Variable | Required value |
| --- | --- |
| `CAMPUSHUB_JWT_KEY` | A deployment-specific random 32-byte key encoded in standard base64. |
| `CAMPUSHUB_JWT_ISSUER` | A stable deployment issuer identifier. |
| `CAMPUSHUB_JWT_AUDIENCE` | A stable identifier for the CampusHub API. |
| `CAMPUSHUB_AUTH_USERS` | A JSON array of objects with `userId`, `salt`, and `hash`. Each salt and hash is base64 and comes from the password-hash utility. |

From the repository root in PowerShell 7, install and build the API, generate the signing key, and hash a password using a masked prompt. Replace the angle-bracket placeholders before starting the server.

```powershell
npm ci
npm run build
$env:CAMPUSHUB_JWT_KEY = node -p "require('node:crypto').randomBytes(32).toString('base64')"
$env:CAMPUSHUB_JWT_ISSUER = '<deployment-issuer>'
$env:CAMPUSHUB_JWT_AUDIENCE = '<deployment-api-audience>'
$verifier = Read-Host -Prompt 'Account password' -MaskInput | npm run auth:hash-password --silent | ConvertFrom-Json
$env:CAMPUSHUB_AUTH_USERS = ConvertTo-Json -Compress -InputObject @(
  @{ userId = '<provisioned-user-id>'; salt = $verifier.salt; hash = $verifier.hash }
)
npm start
```

Use a separate masked prompt and verifier for each account. IDs are case-sensitive, use letters, digits, period, underscore, at sign, or hyphen, and can contain up to 128 characters. Reserve `.` and `..` for URL handling. Verify the owner mapping of any existing records before provisioning matching IDs. Accounts are loaded at startup. Remove an account and restart the API to revoke access for that subject. Key rotation invalidates tokens issued with the old key.

The app applies sign-in limits to the socket peer and to each server instance. Clients connected through the same proxy share its local bucket. Apply trusted, shared edge limits when deploying behind a proxy or across multiple instances.

In a second terminal:

```powershell
cd client
npm ci
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173/`). Vite forwards `/api` requests to `http://localhost:3000`. Sign in with the provisioned user ID and its password, select the seeded room, and book or cancel through the UI.

## Features and checks

The client lists resources with type filters. Sign in with a provisioned account to book a selected resource, view your bookings, and cancel active reservations. The API checks both the resource's `isAvailable` flag and the selected time slot. List endpoints support `limit` and `after` pagination while preserving their JSON array response. The React client follows each returned cursor. Paged and legacy unpaged reads share a five-second database execution budget. Unpaged requests still return the full array when the query succeeds. Use paging for large datasets. [OpenAPI contract](docs/openapi.yaml).

Request schemas accept known scalar fields only. The API rejects unexpected keys, nested objects or arrays in scalar fields, and repeated scalar query parameters. JSON bodies are limited to 16 KiB. The JSON parser resolves duplicate object-member names before schema validation.

Run `npm test`, `npm run lint`, and `npm run build` at the root. `npm test` runs Jest and Supertest through `npm run test:jest`, followed by the Node test runner through `npm run test:legacy`. Jest starts its own one-node MongoDB replica set and can download its MongoDB binary on the first run. Use `npm run test:jest -- --coverage` for the existing controller and service coverage gates. Run `npm test`, `npm run lint`, and `npm run build` in `client/` for frontend checks.

If the test MongoDB download is slow and a compatible `mongod` is already installed, set `MONGOMS_SYSTEM_BINARY` to the executable path before the root install and test commands. The test harness still starts its own isolated database.

### Security scans

Run the dependency scan from the root and again from `client/`. The full check includes development packages. The optional production-only report is supplemental.

```text
npm audit --audit-level=high --include=dev --offline=false --loglevel=http
npm audit --json --include=dev --offline=false --loglevel=http
npm audit --json --omit=dev --offline=false --loglevel=http
```

From the root, `npm run lint` runs the ESLint security rules. To save machine-readable results, use `npm run lint -- --format json --output-file <path-outside-the-repository>`. The workflow audits both lockfiles on pushes and pull requests targeting `main`. The audit job requires a successful response from the public npm registry and fails for high or critical findings.

## Browser E2E checks

From a fresh clone, run these commands at the repository root. The client has its own `package-lock.json`, so installing root dependencies does not install the frontend dependencies.

```powershell
npm ci
npm ci --prefix client
npx playwright install chromium firefox webkit
npm run test:e2e
```

Playwright builds and starts the Express app on `127.0.0.1:3000`, starts Vite on `127.0.0.1:5173`, and checks the app in Chromium, Firefox, and WebKit. Both ports must be free.

The E2E API uses a temporary `mongodb-memory-server` replica set, ignoring any ambient `MONGODB_URI`. It seeds three study rooms and three 3D printers and uses isolated accounts with a run-specific password and signing key. Each browser project uses its own room and printer. An endpoint mounted only by the E2E launcher clears reservations before each reservation test, including repeated runs in one Playwright session. It checks that Mongoose is connected to the E2E database before deleting anything. The conflict test signs in and creates its initial reservation through the real API. Browser tests use the `America/Los_Angeles` timezone and derive tomorrow's local booking window in the browser. A Playwright reporter removes the current run's marked MongoDB data directory after the web servers stop, including on Windows where Playwright force-terminates them. Cleanup depends on the runner completing and on the API writing the ownership marker.
