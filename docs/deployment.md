# CampusHub deployment

| Deliverable | Status |
| --- | --- |
| Live Application URL | Pending Phase 3 deployment |
| Live API Health Check URL | Pending Phase 3 deployment. Health path is `/api/v1/health`. |

## Architecture

The root `render.yaml` defines two free Docker Web Services in Render's Oregon region. Apply it to the existing CampusHub repository during Phase 3. Both build contexts are the repository root so the API and frontend can build with `shared/types/api.d.ts`. The API listens on `0.0.0.0` and uses Render's `PORT`. Nginx listens on its own `PORT` and forwards browser requests under `/api/` to the API's public HTTPS origin. Nginx uses the container's DNS resolver, sends the upstream HTTP host and TLS server name, and verifies the upstream certificate. Each Render Web Service receives its public HTTPS URL after creation. Free Render services use the public route for this proxy because they cannot receive private-network traffic. [Render Docker services](https://render.com/docs/docker) · [Render Web Services](https://render.com/docs/web-services) · [Render Free limitations](https://render.com/docs/free)

## Atlas configuration

Phase 2 provisioned `campushub-lab11` in the `CampusHub Lab 11` project on the Atlas Free tier in AWS Oregon. The `campushub-app` database user has `readWrite` on `campushub` and access to that cluster only. Both demo resources are present. The temporary verification IP was removed after testing.

1. Use an assignment-only Atlas project. Create or reuse a cluster shown as **Free** (`M0`). Prefer AWS Oregon (`us-west-2`) when offered in the Free tier selector. Confirm the tier and region in the Atlas project before proceeding. [Atlas Free cluster setup](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/)
2. Use `campushub` as the application database. Create a dedicated database user with a generated unique password and the `readWrite` role scoped to `campushub`. Use Atlas's cluster restriction for that user when the project has other clusters. This role supports the app's reads, writes, transactions, and index creation. The database is created on its first write. [Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)
3. In Atlas Network Access, add a temporary exact-IP entry for the machine performing local verification and seeding. For Render, use the API service's confirmed outbound CIDRs from its Dashboard **Connect** menu. Add only those CIDRs to Atlas and remove the temporary local entry after testing and seeding. [Atlas IP access lists](https://www.mongodb.com/docs/atlas/security/ip-access-list/) · [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses)
4. Use Atlas's driver connection settings with database `campushub` in `MONGODB_URI`. Keep Atlas credentials in Render's backend runtime secrets. The lab's local copy is encrypted for the current Windows user with DPAPI in the ignored `.env.production.local.dpapi` file. Verify connectivity and an isolated write, read, and delete before handing the database to the deployer.

From the repository root in PowerShell 7, the same Windows user can load the verified URI into the current PowerShell process for deployment or a controlled seed run.

```powershell
$atlasUriFile = Join-Path (Get-Location).Path '.env.production.local.dpapi'
$atlasSecureUri = ConvertTo-SecureString ([IO.File]::ReadAllText($atlasUriFile))
$env:MONGODB_URI = ConvertFrom-SecureString -SecureString $atlasSecureUri -AsPlainText
```

## Production environment

| Service | Variable | Configuration |
| --- | --- | --- |
| API | `NODE_ENV`, `PORT` | `production` and `10000` in the Blueprint. The local Compose API remains on `5000`. |
| API | `MONGODB_URI` | Supply the verified Atlas driver URI through the backend environment. |
| API | `CLIENT_ORIGIN` | Exact assigned frontend HTTPS origin, with no path or trailing slash. CORS grants are disabled while the value is `pending`. |
| API | `CAMPUSHUB_JWT_KEY` | Render generates a 256-bit base64 signing key. |
| API | `CAMPUSHUB_JWT_ISSUER`, `CAMPUSHUB_JWT_AUDIENCE` | Stable, production-specific identifiers in the Blueprint. |
| API | `CAMPUSHUB_AUTH_USERS` | JSON array of ordinary user IDs and scrypt verifiers, stored in the backend environment. |
| Frontend | `PORT` | `10000` on Render and `80` in the Compose container. |
| Frontend | `CAMPUSHUB_API_UPSTREAM` | Exact assigned public API HTTPS origin without a path. The `pending` value leaves static pages available and returns `503` for API requests. |

Render can supply service environment values to Docker builds as build arguments. The Dockerfiles declare no build arguments for database, signing, or account secrets. The React build uses relative URLs and the frontend receives only its port and public upstream setting. [Render Docker environment variables](https://render.com/docs/docker#environment-variables)

## Phase 3 sequence

1. After Phase 2 review, push the approved changes to the existing private repository. Use the scoped `jiatongzhu123/campushub-backend` connection in Render to create the Blueprint. Blueprint creation starts the initial deployments even though subsequent automatic deploys are disabled.
2. Enter the verified `MONGODB_URI` and the provisioned `CAMPUSHUB_AUTH_USERS` verifier JSON. For the initial Blueprint prompts, use `pending` for `CLIENT_ORIGIN` and `CAMPUSHUB_API_UPSTREAM` until both Dashboard URLs are assigned. Copy the actual HTTPS origins from the service dashboards and replace the corresponding values. Confirm the API service's outbound ranges and add them to Atlas before verifying API health. Manually deploy each service after updating the environment.
3. Open the backend's `/api/v1/health` directly and through the frontend. Expect `200` with `{"status":"ok"}`. Verify that `/api/v1/resources` returns the seeded resources, and make one real booking through the frontend. Sign in again, verify the booking in **My Bookings**, then cancel the verification booking. Check CORS with the actual frontend origin and with an unrelated origin.
4. Record the actual public URLs in the table above once verified. Free Render services can spin down after 15 minutes without incoming traffic. Waking an idle service can take about a minute. The frontend and API can wake independently. [Render Free service spin-down](https://render.com/docs/free#spinning-down-on-idle)

## Demonstration resources and grader sign-in

From a trusted machine temporarily allowed by Atlas, load the production `MONGODB_URI` into the process environment and run these commands from the repository root using the existing backend toolchain.

```powershell
npm run build
node dist/scripts/seed-demo-resources.js --database campushub
```

The seed checks the connected database name and creates a bookable study room and 3D printer using stable IDs. It only inserts missing records. A second run with the same fixtures reports zero inserts and preserves any later changes to availability.

Provision an ordinary account such as `lab11-grader` using the existing password hash utility. Use a unique password of at least 12 characters and a masked prompt. This example places only the verifier JSON in the process environment for an authorized deployment operator to transfer to Render.

```powershell
$passwordVerifier = Read-Host -Prompt 'Grader password' -MaskInput |
  npm run auth:hash-password --silent | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $passwordVerifier) { throw 'Password hashing failed.' }
$env:CAMPUSHUB_AUTH_USERS = ConvertTo-Json -Compress -InputObject @(
  @{ userId = 'lab11-grader'; salt = $passwordVerifier.salt; hash = $passwordVerifier.hash }
)
```

For a deployment with existing app accounts, retain their verifier entries when adding the grader. Share the ordinary account ID and password through the instructor's approved private channel. The grader can sign in, select either demo resource, choose an available time, and verify the resulting reservation in **My Bookings**.
