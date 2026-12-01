# CampusHub security audit and threat model

**INITIAL / PRE-REMEDIATION · Phase 1 · November 30, 2026 (Pacific Time)**

## Scope and methodology

This review covers the CampusHub `/api/v1` backend at `85e520e2d0ab08a3b6f4a360298b6aa0307942b1` on `main`. The worktree started clean. The three-page CS 5500 Lab 10 handout informs the audit requirements. This Phase 1 review covers its scanning and threat-modeling work, with patching and delivery scheduled for later phases. The review uses [OWASP Top 10:2021](https://top10.owasp.org/2021/).

Code review followed request data through `src/routes/reservation.routes.ts`, `src/controllers/reservation.controller.ts`, and `src/services/reservation.service.ts` into Mongoose. It also covered app startup and middleware, resources, models, shared types, the React client, OpenAPI, existing Jest/Supertest and legacy tests, Playwright fixtures, and the CI workflow. Evidence comes from source traces, the existing local test suites, live npm advisory responses, and a TypeScript ESLint scan. The regression plan specifies defensive assertions against isolated synthetic fixtures. No vulnerability reproduction or deployment testing was performed.

Findings marked **confirmed** have direct source, test, or version evidence. A confirmed package advisory establishes that the version is affected. Reachability through CampusHub is assessed separately. **Potential** findings depend on conditions that remain unverified. **False positive** indicates a scanner alert whose affected expression lacks the necessary security conditions. Priorities use P0 for the first remediation batch, P1 for the next security work, and P2 for hardening or policy decisions. Severity reflects impact and exposure. Scanner warning levels and upstream advisory ratings are recorded separately.

## System and trust boundaries

| Boundary | Actors, assets, and flow | Existing controls and gaps |
| --- | --- | --- |
| Browser or direct API client → Express | Campus users and unauthenticated callers submit resource filters and booking requests. Reservation IDs, owner identifiers, time windows, and status are sensitive. React uses the typed API client. Vite proxies `/api` in development. | Requests use JSON and versioned routes. The server trusts a demo user ID for create and list. It accepts cancellation by reservation ID alone. A trusted identity boundary is absent. |
| Express → controllers → services | The app parses JSON and routes requests. Controllers validate shape, date-times, and resource filter values. Services check ID syntax and overlap and produce response DTOs. | Controllers and services project known fields. Error middleware returns structured validation failures and generic unexpected errors. Owner policy, a complete input schema, and request and result bounds are absent. |
| Services → Mongoose → MongoDB | The API process uses an environment-provided connection to read resources and read or write reservation documents. Protect DB credentials, records, and booking integrity. | Schemas require core fields and constrain status. The overlap read and insert are separate operations. DB network policy, access roles, transport, and at-rest protections require deployment review. |
| Operator and CI → dependencies and build | Maintainers control trusted code, secrets, package resolution, and GitHub workflow permissions. Registry maintainers publish dependencies and advisories. | Separate lockfiles, `npm ci`, scoped workflow permissions, and local tests exist. The main CI job runs root lint and Jest/legacy tests. No dependency audit gate is configured. The source repair workflow has narrowly gated jobs and a separate publishing job. |
| Playwright → local fixture server → in-memory DB | The browser suite uses a dedicated entry point and synthetic data. Its fixture reset affects test reservations. | `src/e2e/server.ts:54–96` binds to loopback, clears the inherited DB URI, creates isolated storage, and mounts fixture routes only in that entry point. `src/e2e/fixture.service.ts:22–31` guards the database before cleanup. Production `src/app.ts` uses `createApp()` without fixture routes. |

The four principal scenarios are identity spoofing at booking, disclosure of another owner's schedule, cancellation without owner authority, and double booking under concurrent writes. Parser availability and expensive or unbounded database work also threaten service availability. A campus administrator role and delegated booking are policy decisions for future work.

## Automated dependency scan

Registry-backed npm audits found **23 backend package findings** before and after scanner installation: **1 critical, 2 high, 20 moderate, 0 low**. The backend production-only result contains both high findings. The frontend reported zero package findings in both scopes and both runs. The scanner installation added three development-only lockfile entries and introduced zero audit findings. [Security scan results](security-scan-results.md#dependency-audit) records versions, advisory IDs, paths, remediation options, and command output.

## Static analysis

ESLint 10.11.0 ran `eslint-plugin-security` 4.2.1 across `src/**/*.ts` and `shared/**/*.ts`. Effective configuration for `src/controllers/reservation.controller.ts` showed the TypeScript parser, the existing TypeScript rule options, and all 15 recommended security rules at warning level. The scan produced **4 warnings, 0 errors, and 0 confirmed vulnerabilities from those alerts**. The access-control and concurrency findings below came from manual review. [Static scan and alert triage](security-scan-results.md#static-security-scan).

## NoSQL injection and input audit

| Input and entry point | Trace to query or write | Assessment |
| --- | --- | --- |
| Body on `POST /reservations` | `reservation.controller.ts:31–64` requires an object and four nonempty string fields and checks the date-time syntax and calendar. `reservation.service.ts:22–48` checks and constructs an ObjectId, creates dates, and queries fixed fields with server-chosen operators. Lines 54–60 create a document from named fields. | Nested objects and arrays in selected fields fail the string guards. Extra and nested unknown fields are ignored. Client-controlled `userId` is a scalar identity issue (CH-01). There is no whole-body pass-through to the model. |
| Path on `GET /reservations/user/:userId` | `reservation.controller.ts:85–96` requires a nonempty string. `reservation.service.ts:75–89` uses scalar equality on the fixed `userId` field and explicitly serializes each result. | No operator injection sink identified. The entire owner selection is unauthorized (CH-02). |
| Path on `PATCH /reservations/:id/cancel` | `reservation.controller.ts:99–113` requires a string. `reservation.service.ts:93–106` validates and constructs an ObjectId and uses literal status predicates and an update. | No client-controlled operators or update keys reach MongoDB. Both the update and the fallback lookup omit owner scope (CH-03). |
| Query on `GET /resources` | `resource.controller.ts:14–41` accepts exact scalar enum and boolean strings. `resource.service.ts:6–14` creates a query from two named keys. The Express 5 simple query parser is enabled by default. | Repeated supported query parameters become arrays and fail the scalar checks. Unsupported keys, including bracketed variants of known keys, are ignored. No broad query object reaches Mongoose. |
| Headers and other query/body values | The route controllers read no header for identity or database predicates. `createApp.ts:10` uses the JSON parser, whose body-processing behavior depends on transport headers. The reservation routes use no query parameters and cancellation uses no body fields. | No header-to-query flow was found. Parser dependency exposure is tracked under DEP-01. Require a single well-formed credential after introducing authentication. |

No application-level NoSQL injection or prototype-pollution sink was confirmed in the reviewed HTTP paths. The runtime allowlists, ObjectId conversion, and fixed operators are meaningful controls. TypeScript annotations alone offer no runtime validation for new internal callers. Unknown-field handling remains permissive, and JSON parsing can collapse duplicate keys before controller validation. No component disagreement or effect on query structure was established. Explicit schemas can reject unexpected keys and wrong value types at the boundary. Assess duplicate-member detection at the parser if the contract requires it. The two Mongoose prototype-pollution-related advisory paths and the `sanitizeFilter` advisory remain dependency findings.

## Authentication, authorization, RBAC, and IDOR

`src/createApp.ts:10–14` registers JSON/error middleware and routes. `src/routes/reservation.routes.ts:7–10` registers resource and reservation handlers directly. There is no JWT verifier, trusted principal, login flow, account or role model, or owner-aware authorization. `docs/openapi.yaml:8` declares `security: []`. The React demo selector supplies a user label and the API client sends no credentials.

| Endpoint under `/api/v1` | Current identity and access | Confirmed security effect |
| --- | --- | --- |
| `POST /reservations` | Persists the caller-provided `userId` after checking that it is a nonempty string. | A booking can be attributed to an identity the requester has not authenticated as. |
| `GET /reservations/user/:userId` | Selects all rows whose `userId` equals the path string. | A caller without proof of ownership can receive IDs, resource IDs, times, and all reservation statuses for that owner. |
| `PATCH /reservations/:id/cancel` | Updates a matching active ID and falls back to an ID-only read for idempotency. | A caller without proof of ownership can cancel a reservation or receive an already-cancelled reservation's details. |
| `GET /resources` and `GET /health` | Public catalog and health handlers. | Preserve public access if these are the intended deployment policies. Confirm that catalog locations and availability are approved for that audience. |

No general reservation edit endpoint is declared. Changing state through cancellation is the available modification path. No role bypass or JWT validation flaw was assessed because neither mechanism exists. The confirmed gap is the absence of the authentication and object-level authorization those routes need.

## Prioritized vulnerability register

| ID | Severity / priority | OWASP 2021 | Evidence and prerequisite | Impact and recommended fix | Status |
| --- | --- | --- | --- | --- | --- |
| CH-01 | High / P0 | A01, A07 | `src/routes/reservation.routes.ts:8`, `src/controllers/reservation.controller.ts:37–64`, `src/services/reservation.service.ts:54–60`. Valid booking data can reach the API without an authenticated principal. | Booking attribution and resource allocation can be corrupted. Derive owner from a verified token subject or its account mapping. | Confirmed |
| CH-02 | High / P0 | A01, A07 | `src/routes/reservation.routes.ts:9`, `src/controllers/reservation.controller.ts:85–96`, `src/services/reservation.service.ts:75–89`. Listing requires a reachable API and an owner label with records. | Reservation history, schedules, and IDs may be disclosed. Scope list operations to the verified owner. | Confirmed |
| CH-03 | High / P0 | A01, A07 | `src/routes/reservation.routes.ts:10`, `src/controllers/reservation.controller.ts:99–113`, `src/services/reservation.service.ts:93–123`. Cancellation needs a reachable API and a valid existing ID. | Unauthorized state change or disclosure. Scope both the atomic update and idempotency read by owner and ID. | Confirmed |
| DEP-01 | High / P0 | A06 | `package-lock.json`, `src/createApp.ts:10`. `express@5.2.1` resolves `body-parser@2.3.0`, and the JSON parser runs before the routes. | An affected compressed-body code path can threaten request availability. Resolve `body-parser` to a patched version and verify parser behavior. | Confirmed affected version |
| DEP-02 | High / P0 | A06 | `package-lock.json`, `src/config/database.ts:14–17`, `src/services/reservation.service.ts:39–59,75–106`. `mongoose@9.11.0` has two high and two moderate advisories. Reachability of each requires its affected feature and data path. | Vendor-reported risks include ineffective filter sanitization and inherited-property handling. Upgrade to a patched 9.x release and keep explicit scalar validation. | Confirmed affected version, HTTP reachability unverified |
| DEP-03 | Critical / P1 | A06 | `package-lock.json`, `package.json:10–14`, `.github/workflows/ci.yml:20–53`. `cross-spawn@7.0.6` is development-only. The advisory requires affected Windows process spawning and untrusted arguments. | Windows developer or build tooling may execute unintended commands where those conditions hold. Resolve the patched version across ESLint, Jest-related, and coverage paths. | Confirmed affected version, project-specific reachability unverified |
| CH-04 | Medium / P1 | A04 | `src/services/reservation.service.ts:39–60`, `src/services/__tests__/reservation.service.test.ts:300–324`, `docs/openapi.yaml:63–66`. The overlap read and write are separate, and overlapping requests can run concurrently. | Two reservations can occupy the same resource slot. Serialize booking writes per resource and check overlap within that boundary. | Confirmed by source and existing tests |
| DEP-04 | Moderate / P1 | A06 | `package-lock.json`, `package.json:10–14`. `glob` and `minimatch` advisories affect the dev graph and propagate through ESLint and Jest. Exposure depends on tooling processing untrusted patterns or filesystem trees. | Test or lint jobs may do excessive work. Review compatible parent upgrades before considering scoped overrides or npm's Jest downgrade. | Confirmed affected versions, runtime path outside API |
| CH-05 | Medium / P1 | A04 | `src/services/reservation.service.ts:75–89`, `src/services/resource.service.ts:6–23`, `src/createApp.ts:10–14`. Queries materialize full result sets and the app sets no request throttling. The practical effect requires sizable datasets or sustained traffic and depends on upstream limits. | Elevated database and application load. Bound page size and request rates, maintain useful indexes, and verify the deployment limits. | Potential availability impact |
| CH-06 | Medium / P1 | A09 | `src/controllers/reservation.controller.ts:59–82,94–96,105–113`, `src/middleware/errorHandler.ts:42–59`. The app has no structured reservation security events or unexpected-request-error logs in these paths. | Reduced ability to detect abuse or investigate state changes where external telemetry lacks equivalent signals. Log protected action outcome and correlation ID with redaction. | Confirmed app-level gap |
| CH-07 | Low / P2 | A03, A04 | `src/controllers/reservation.controller.ts:32–64`, `src/controllers/resource.controller.ts:14–39`, `src/createApp.ts:10`. Named scalar validation works, while whole-request schemas and duplicate JSON member policy are absent. | Ambiguous input across future components may lead to inconsistent interpretation. Reject unsupported keys and shapes on protected routes and document duplicate handling. | Confirmed validation gap, injection unconfirmed |
| CH-08 | Low / P2 | A05 | `src/createApp.ts:7–14`, `src/app.ts:7–19`. Express retains its default framework header. Startup logs emit the raw error message to operators. A log disclosure would require a sensitive message and readers without a need to know. | Framework fingerprinting and potential internal detail in startup logs. Disable unnecessary headers and redact startup diagnostics. | Header confirmed, sensitive disclosure unverified |
| CH-09 | Low / P2 | A04 | `src/services/reservation.service.ts:22–60`, `src/models/Reservation.model.ts:13–17`, `src/routes/__tests__/reservation.routes.test.ts:116–129`. The booking service checks ID syntax and skips resource existence and availability checks. | Referential or allocation integrity can diverge from the UI. Decide the intended booking policy and enforce it server-side with coordinated contract changes. | Confirmed current behavior, policy impact pending |

## OWASP Top 10 review

| Category | Result |
| --- | --- |
| A01 Broken Access Control | CH-01 through CH-03 cover ownership and client-controlled identity. |
| A02 Cryptographic Failures | TLS termination and MongoDB encryption are deployment questions. No stored credential or hardcoded secret was identified in the scoped application review. |
| A03 Injection | Query construction is fixed and uses validated typed values. Body mass assignment and request-driven prototype writes were unconfirmed. CH-07 tracks schema hardening. |
| A04 Insecure Design | Booking concurrency, resource eligibility, bounded reads, and trust in the UI are addressed by CH-04, CH-05, CH-07, and CH-09. |
| A05 Security Misconfiguration | CH-08 covers application defaults and startup logging. Test-only reset is isolated by its entry point, loopback binding, and DB guard. Deployment configuration remains unverified. |
| A06 Vulnerable and Outdated Components | DEP-01 through DEP-04 map live npm advisories to runtime or development use. |
| A07 Identification and Authentication Failures | No trusted request identity is established for reservations. JWT-specific code is absent. |
| A08 Software and Data Integrity Failures | Lockfiles and CI install controls exist. The audit covered the dependency graph and inspected workflow wiring. Third-party provenance and CI execution integrity were outside this review. |
| A09 Security Logging and Monitoring Failures | CH-06 covers application telemetry. Infrastructure-side detections were not available for review. |
| A10 Server-Side Request Forgery | No request-controlled outbound URL sink was identified. MongoDB configuration is operator-supplied. |

**Controller exception handling.** All three reservation controllers await their service calls. Express 5 forwards rejections from async handlers to the registered error middleware, which maps expected failures, emits generic `INTERNAL_ERROR` JSON for unexpected failures, and delegates after headers are sent. A cancellation race or database failure may reach the 500 path. No unhandled rejection or routine HTTP stack/DB error disclosure was found. Existing tests exercise sanitized failure responses. [Express 5 error handling](https://expressjs.com/en/5x/guide/error-handling/).

## Proposed Phase 2 remediation

1. **Patch runtime dependencies and establish trusted identity.** Refresh the smallest compatible production graph for `body-parser` and Mongoose, then address the development-only critical advisory. Set up an approved issuer and maintained verifier using deployment-provided keys. Validate one bearer credential, allowlist algorithms, verify the signature, issuer and audience, require a short-lived `exp`, honor `nbf` when present, and map a verified stable subject to a CampusHub account. Deny issuance based on arbitrary demo labels. Plan rotation and never log credentials. [JWT Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725.html).
2. **Implement `src/middleware/auth.ts` and enforce owner scope in services.** Apply authentication to all reservation routes. Derive create ownership from the authenticated principal. Preserve the list route during transition by requiring the legacy path owner to match the principal, or introduce a coordinated self-list route. Include the authenticated owner alongside `_id` in both cancellation queries. Keep the owner's cancellation idempotent. Use `401` for invalid or missing credentials and a consistent `404` for absent or out-of-scope reservation IDs. Use `403` where route policy explicitly denies the authenticated caller, without disclosing reservation existence. Only add roles for defined duties, require server-verified grants, and default to owner-only access. Decide how to map legacy arbitrary `userId` values before exposing records to authenticated users.
3. **Implement `src/middleware/sanitize.ts`.** Make route-specific validation explicit for body, parameters, and query. Reject unsupported shapes and operator, dotted, and prototype-related keys at the boundary. Build validated inputs and preserve the controller/service separation. Keep intended server-constructed MongoDB operators and use explicit parser and input bounds. Phase in stricter handling with the existing error contract and clients in view.
4. **Coordinate the API and clients.** Update `docs/openapi.yaml` bearer security requirements and `401`/`403` JSON responses. Keep `/api/v1`, established successful responses, `400` validation, `409` booking conflict, and owner cancellation behavior. Split the create input type from the response owner field in `shared/types/api.d.ts` if client-supplied ownership is removed. Replace the React demo selector with authenticated session state and update `client/src/api/campushubApi.ts`, `BookingForm`, and `useReservations` with credential-aware calls and session-change cleanup. Provide deterministic test-issued credentials for Jest/Supertest, legacy Node tests, and Playwright. Leave public resource filtering and response/loading states available.
5. **Resolve booking and exposure gaps.** Introduce a per-resource serialization mechanism or transactional coordination that guarantees competing writes contend on shared state, then evaluate interval conflicts and insert. A transaction around independent writes alone does not enforce the invariant. Confirm availability policy, bound list sizes, review indexes, add redacted security events, and clean up startup diagnostics. Review broader tooling fixes in isolated dependency changes with coverage verified.

## Proposed security regression tests

| Findings | Assertions in the isolated test environment |
| --- | --- |
| CH-01–CH-03 | Missing or invalid credentials return generic `401` and leave MongoDB unchanged. Verify expiry, timing claims, algorithm, issuer, audience, and subject mapping with synthetic tokens. Two authenticated synthetic owners receive only their own data. Assert server-assigned ownership on creates and denial of cross-owner reads and cancellation without data disclosure or state change. Owner cancellation succeeds once, stays idempotent on retry, and releases the slot. |
| CH-04, CH-09 | A concurrency invariant test permits at most one overlapping booking for a resource, returns a conflict for the other request, and verifies one persisted row. Adjacent slots and reuse after cancellation still work. Add missing/unavailable resource assertions once the eligibility policy is defined. |
| CH-05, CH-06, CH-08 | Verify maximum page sizes, stable paging, rate-limit responses, and logs for permitted and denied actions. Check that security events and generic HTTP 500 responses exclude tokens, credentials, and raw database error details. Verify expected deployment header behavior. |
| CH-07, DEP-01, DEP-02 | Schema tests reject non-scalar fields, unexpected nested keys, repeated query values, and invalid IDs before model calls. Reservation schema protects server-assigned fields. Keep malformed JSON, oversized bodies, unsupported encoding, database rejection, and accepted resource-filter behavior covered through the app entry point. |
| DEP-01–DEP-04 | Repeat the online full and production-only audits. Run backend and frontend lint, tests, builds, and Playwright with legitimate authenticated flows. Verify Jest and Supertest compatibility after tooling updates. Record before/after findings and preserve this evidence. |

## Limitations and unresolved decisions

This is a source and package review at one revision. No deployment access, production configuration, penetration test, load profile, infrastructure telemetry, or campus identity provider was available for assessment. Dependency advisories are version evidence, and scanner alerts have limited semantic context. Runtime conditions for the Windows development advisory and all Mongoose advisories still need confirmation. Await decisions on the JWT issuer, legacy owner mapping, resource visibility and eligibility, and production limits. Playwright cases were enumerated. Browser execution and post-patch regressions are pending.

## Assignment checklist

| Lab handout requirement | Phase 1 status | Evidence |
| --- | --- | --- |
| Part 1. Dependency vulnerability scan | PASS | Live baseline and post-install audits cover root and client, including production-only runs. |
| Part 1. AI-assisted static analysis and rule configuration | PASS | `eslint.config.mjs` enables the recommended scanner preset. Effective config and 28-file result are recorded. |
| Part 1. Record high and critical findings | PASS | Dependency results, scanner triage, and independently prioritized source findings are documented. |
| Part 2. NoSQL injection and authorization/RBAC review | PASS | Source-to-MongoDB traces cover the required service and routes, with confirmed owner gaps. |
| Part 2. OWASP controller review and prioritized report | PASS | Exception handling, parameter pollution, and broken access controls are assessed above. |
| Part 3. Input sanitization and JWT ownership middleware | PENDING | Planned `sanitize.ts` and `auth.ts` belong to remediation. |
| Part 3. Post-patch Jest and Supertest verification | PENDING | Phase 1 verifies the existing baseline and scanner integration. Patch verification follows implementation. |
| Part 4. Threat model in `docs/security-audit.md` | PASS | This report contains evidence, priorities, and proposed fixes. |
| Part 4. Clean post-remediation scan | PARTIAL | Initial scan evidence is preserved. Backend high/critical advisories remain. |
| Part 4. Security scanning in CI (optional) | PENDING | CI was inspected. The audit gate is deferred. |
| Part 4. GitHub push and Canvas submission | PENDING | Delivery is reserved for Phase 4. |

## Phase 2 remediation evidence

**POST-REMEDIATION · November 30, 2026 (Pacific Time)**

The sections above preserve the reviewed Phase 1 findings and baseline. The fixes below were implemented against the same worktree and exercised with the local suites. [Phase 2 scan and verification results](security-scan-results.md#phase-2-post-remediation-results).

| ID | Original severity | Implemented change and regression evidence | Current status |
| --- | --- | --- | --- |
| CH-01 | High | The POST route requires a verified JWT. `createReservation` in `src/controllers/reservation.controller.ts` checks the compatibility `userId` field against the authenticated account and supplies server-derived ownership to the service. The login integration test creates an owned record with an issued token. The owner-isolation test gets `403` for mismatched ownership and checks that MongoDB received no insert. | Fixed |
| CH-02 | High | The GET route authenticates before the controller checks the path owner. The controller queries the verified account only. The owner-isolation and pagination tests assert that a different account's records are excluded and cross-owner requests receive `403`. | Fixed |
| CH-03 | High | `cancelReservation` in `src/services/reservation.service.ts` includes owner ID in its atomic active-to-cancelled update and its cancelled-only fallback. Supertest checks that a nonowner gets matching `404` responses before and after cancellation, sees no private data, and leaves the stored state unchanged. The owner can repeat cancellation and the slot remains reusable. | Fixed |
| CH-04 | Medium | Reservation creation increments an internal resource version, checks active overlaps, and inserts within one MongoDB transaction. Competing transactions touch the same resource and retry on write conflict. Replica-set tests observe one committed active booking for overlapping calls and two committed bookings for adjacent calls. Writes use the same protocol across API processes. Existing records are eligible without a data rewrite because the first increment creates the version field. | Fixed for writers using this service |
| CH-05 | Medium | Express caps JSON bodies at 16 KiB. Indexed reservation reads and both list endpoints support bounded cursor pages of at most 100 records, a database time budget for pages, and an explicit next cursor. The React client walks pages with cancellation on filter or account change. Supertest verifies owner scope, resource filters, cursor order, the cap, and the legacy full array. | Mitigated. Legacy unpaged reads remain available and can be large. |
| CH-06 | Medium | `src/middleware/securityEvents.ts` emits fixed event labels and server-generated correlation IDs for sign-in and credential failures, denied requests, reservation writes, and unexpected failures. A Supertest assertion checks the exact redacted log shape. | Fixed in the application. Deployment aggregation and alerting are unverified. |
| CH-07 | Low | `src/middleware/sanitize.ts` enforces route-local scalar allowlists without mutating Express requests. Controllers retain semantic checks. Tests cover disallowed request keys, incorrect shapes, repeated query filters, malformed URL encoding, and oversized JSON. The JSON parser resolves duplicate member names before the schema checks, so duplicate JSON keys are outside the middleware's detection. | Fixed for reviewed query pollution and request-field controls |
| CH-08 | Low | `src/createApp.ts` disables the Express identification header. `src/app.ts` emits a safe startup failure message, and HTTP error paths use structured, generic errors. Tests check header absence and sanitized failures. | Fixed in the application. HTTPS and proxy headers require deployment configuration. |
| CH-09 | Low | The transaction requires a real bookable resource with the existing `isAvailable` flag. A syntactically invalid ID still yields `400`. A missing resource yields `404` and an unavailable resource yields `409 RESOURCE_UNAVAILABLE`. The revised service and route fixtures assert that these cases write no reservation. | Fixed |
| DEP-01 | High | Express's existing range resolved to `body-parser@2.4.0`. Registry-backed full and production-only audits report zero. Parser and booking regressions exercised the dependency. | Fixed at the audited versions |
| DEP-02 | High | Mongoose upgraded within 9.x to `9.13.1`. All four Mongoose advisories are absent from the live audits. The Jest and Playwright suites use the upgraded real driver. | Fixed at the audited versions |
| DEP-03 | Critical | All reported Windows development paths deduplicated to `cross-spawn@7.1.2` through compatible transitive resolution. The full audit includes development packages and reports zero. | Fixed at the audited versions |
| DEP-04 | Moderate | ESLint upgraded to `10.16.0`. Narrow overrides of the affected glob package and the test-exclude minimatch edge resolve to `glob@14.0.7` and `minimatch@11.0.10`. Jest and ts-jest retain their installed versions. The live audit reports zero. | Fixed at the audited versions |

### Authentication and request handling

Operators provision existing account IDs with unique random 16-byte salts and 32-byte scrypt verifiers in `CAMPUSHUB_AUTH_USERS`. `CAMPUSHUB_JWT_KEY`, `CAMPUSHUB_JWT_ISSUER`, and `CAMPUSHUB_JWT_AUDIENCE` are required. The API fails closed on missing configuration. The credential endpoint checks a provisioned password using Node's asynchronous scrypt and constant-time digest comparison. An unknown account follows the same hash path and gets the same error as a wrong password. Per-address and aggregate attempt limits and a four-check concurrency bound protect the sign-in endpoint. [Password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The service uses `jsonwebtoken` to sign and verify 15-minute HS256 access tokens. Verification checks algorithm, signature, issuer, audience, a currently provisioned subject, and bounded integer time claims including expiry and issue time. It honors not-before when present. The middleware requires one bearer header and places its verified account ID in response locals. The API client attaches the token to protected requests and clears its in-memory session at sign-out or expiry. Real credentials and signing keys are server-specific. Jest and Playwright provision synthetic accounts and ephemeral keys against isolated databases. [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725.html).

### Residual risks and Phase 3 work

- A MongoDB replica set or sharded cluster is now required for normal startup and transactional writes. Direct database writes or other writers must keep the same booking invariant. Multi-node failover was outside local test scope.
- Legacy callers that omit the pagination parameters still receive the complete array. Adopt paging for those clients before enforcing a server-wide page requirement. Configure shared edge rate limits and verify TLS, proxy trust, and monitoring in deployment.
- Existing owner IDs must be mapped and verified by the operator before provisioning corresponding accounts. Browser sign-out removes the local token. Previously issued tokens retain their short validity until expiry, account removal, or key rotation.
- Preserve the six scanner warnings with their source triage. Keep the final scan evidence and independently review the new API and setup docs. Workflow changes, publication, and assignment submission remain in later phases.

## Phase 3 independent verification

**FINAL LOCAL CANDIDATE · November 30, 2026 (Pacific Time)**

The initial and Phase 2 sections above are preserved as historical evidence. The second pass reviewed the Phase 2 worktree, including its 40 modified and 14 untracked paths, and followed input and account identity from the normal app entry point through Express, controllers, and Mongoose. It checked existing business behavior through a separate candidate with clean npm installations. The threat categories remain [OWASP Top 10:2021](https://top10.owasp.org/2021/). [Final scans, local verification, and CI details](security-scan-results.md#phase-3-final-verification).

### Authentication and authorization

- `src/services/auth.service.ts` verifies signatures with `jsonwebtoken` and a single HS256 allowlist. It checks the configured issuer and audience, a provisioned subject, required integer expiry and issue time, the maximum token lifetime, and not-before when present. Startup requires a canonical base64 key that decodes to 32 bytes. The setup command generates those bytes with Node's CSPRNG. Key entropy and protection after provisioning depend on the deployment operator. [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725.html).
- `src/config/auth.ts` requires an array of accounts with exactly the prescribed ID, salt, and hash fields. Duplicate IDs and invalid encodings are rejected. Only the normal login controller issues tokens in the production import graph, after scrypt password verification. The verifier uses N=32,768, r=8, p=3 and constant-time digest comparison. Unknown and wrong-password logins follow the same hash path, return the same JSON error, and emit only an outcome and correlation ID. [Password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- `src/middleware/auth.ts` now keys the sign-in limit directly to the socket peer. Each instance allows up to 10 attempts per peer and 100 total per 60-second window, clearing the map on rollover. This bounds tracked keys to 100. The service caps simultaneous password checks at four. In the integration test, changing forwarded-address headers did not change the limit. Proxies can group users in one local bucket and should enforce shared limits at a trusted edge.
- The router authenticates all three reservation operations. Creation compares the compatibility field with the verified subject and passes the principal to the write. Listing checks subject equality before the owner-scoped query. Cancellation atomically filters by reservation ID, owner, and active status, and the retry lookup also filters by owner and cancelled status. The tests confirm unchanged state on denial, matching foreign/absent responses, and owner idempotency. The normal app reaches none of the test auth modules, and the production-entry smoke returned `404` for the E2E reset route. Owner-only policy gives no administrator bypass.

### Input handling and transaction review

The registered JSON parser checks body size and format before routing. The route-local sanitizer in `src/middleware/sanitize.ts` inspects allowed scalar query, path, and body fields without mutating Express 5 request properties. Array-shaped duplicate query values, operator-shaped or dotted property names, prototype-related keys, and nested scalar values are invalid. The controller validates dates and path labels. Services convert validated IDs and build literal filters with only server-defined operators. Existing tests cover malformed JSON, oversized JSON, invalid encodings and identifiers, and consistent JSON errors.

Duplicate JSON member names are resolved by the one JSON parser before schema validation. The owner comparison uses that parsed value and a separate signed principal. The login, validation, and database paths all consume the same parsed interpretation. The review found no inconsistent interpretation across those components. A gateway or other future parser consuming raw JSON would require its own review.

`src/services/reservation.service.ts` updates the same resource document under a MongoDB transaction before reading overlaps or inserting. The eligibility fallback, overlap read, and insert all use the transaction session. A conflicting resource write can be retried by the driver's transaction wrapper. The failed-insert test verifies both that no reservation is stored and that the internal resource revision is rolled back. The repeated real-database tests cover overlapping and adjacent bookings and bookings on separate resources. Cancellation and slot reuse remain covered. This protection applies across processes that use the same transaction protocol. Existing conflicting data and out-of-band writers require deployment review. [Mongoose transaction semantics](https://mongoosejs.com/docs/transactions.html).

### Final finding dispositions

| ID and original severity | Phase 2 status → Phase 3 status | Verified evidence and residual risk |
| --- | --- | --- |
| CH-01 High | Fixed → Fixed | JWT-derived create owner. Mismatched owner test returns `403` and stores nothing. Existing owner labels still require a trusted account mapping. |
| CH-02 High | Fixed → Fixed | Exact principal and owner-scoped list query, including cursor requests. Cross-account reads return `403`. |
| CH-03 High | Fixed → Fixed | Both cancellation filters include the verified owner. Tests assert privacy-preserving `404`, stored-state preservation, and authorized retry. |
| CH-04 Medium | Fixed for service writers → Fixed for service writers | Actual replica-set overlaps have one winner. Adjacent intervals and separate resources can commit. Abort rolls back the resource update. Multi-node failover and out-of-band writers remain deployment considerations. |
| CH-05 Medium | Mitigated → Mitigated | Both list services now give MongoDB a five-second execution budget for paged and unpaged queries. Tests verify the budget and preserve full legacy arrays. The React client uses bounded pages. A time budget does not cap the number of results or Node serialization cost. Mandatory paging or a hard result cap would change valid legacy requests, so the API retains explicit opt-in pagination. Large catalogs should use it. [MongoDB query execution budget](https://www.mongodb.com/docs/manual/reference/method/cursor.maxtimems/). |
| CH-06 Medium | Fixed in app → Fixed in app | Failed login and denied authorization logs contain only fixed event names and server-generated IDs. Deployment aggregation, alerting, and retention remain external. |
| CH-07 Low | Fixed for reviewed input paths → Fixed for reviewed input paths | Allowlist and parser tests reject invalid shapes and repeated scalar query parameters. Duplicate JSON member detection is outside the existing JSON parser contract. |
| CH-08 Low | Fixed in app → Fixed in app | Production entry rejects missing or invalid auth configuration and emits a safe startup error. Tests check framework header absence and generic request errors. TLS and ingress controls are deployment requirements. |
| CH-09 Low | Fixed → Fixed | Resource status and existence are checked under the booking transaction. Invalid, missing, and unavailable fixtures preserve storage state. |
| DEP-01 High | Fixed → Fixed at audited versions | Express resolves `body-parser@2.4.0`. Live full and production audits are clean. |
| DEP-02 High | Fixed → Fixed at audited versions | `mongoose@9.13.1` runs against a real isolated replica set. Live audits are clean. |
| DEP-03 Critical | Fixed → Fixed at audited versions | All development parents resolve `cross-spawn@7.1.2`. Live audits include development packages. |
| DEP-04 Moderate | Fixed → Fixed at audited versions | `glob@14.0.7` and `minimatch@11.0.10` retain Jest, coverage, lint, and direct `test-exclude` behavior on Node 24. Live audits are clean. |

All six final static warnings were independently classified as false positives. The regex on an HTTP timestamp is the only warning on an attacker-controlled value. Its input length and repetition structure bound matching work. Test-only endpoint configuration and computed fixture operations account for the other warnings. [Source-level dispositions](security-scan-results.md#phase-3-static-warning-review).

### Rubric and delivery status

| Handout requirement | Status | Evidence |
| --- | --- | --- |
| Part 1 dependency check, security scanner configuration and execution, and high/critical capture | PASS | Original npm and static evidence is retained. Final registry and effective ESLint output are recorded. |
| Part 2 NoSQL, owner authorization/IDOR, and OWASP controller review | PASS | Original prioritized register, trust boundaries, source traces, and independent dispositions are in this report. |
| Part 3 input and JWT ownership remediation | PASS | Both required middleware files are registered and exercised on normal routes. |
| Part 3 post-remediation Jest and Supertest verification | PASS | The clean local candidate passed the complete existing suite plus added provisioning, logging, and concurrency checks. |
| Part 4 threat model and clean security scan deliverables | PASS | This report and the preserved final scan report provide the required evidence. |
| Part 4 optional automated CI security scan | PASS | Both package audits and gate rejection behavior were verified locally. Hosted verification of the new workflow is pending. |
| Part 4 push to GitHub and submit the repository URL to Canvas | PENDING | Phase 4 owns publication, verification from the delivered remote, and submission. |
