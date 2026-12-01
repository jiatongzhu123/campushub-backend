# CampusHub security scan results

**INITIAL / PRE-REMEDIATION · Phase 1 · November 30, 2026 (Pacific Time)**

Baseline commit `85e520e2d0ab08a3b6f4a360298b6aa0307942b1` (`main`, tracking `origin/main`). Initial `git status --short --branch` returned `## main...origin/main` with no tracked or untracked changes. Both `package-lock.json` files were present and both npm packages were installed.

## Environment and baseline inventory

| Area | Observed baseline |
| --- | --- |
| Runtime | Windows PowerShell, Node.js 24.21.0, npm 11.19.1. |
| Backend | CommonJS npm package, Express 5.2.1, Mongoose 9.11.0. `src/app.ts` starts the DB connection and HTTP listener. `src/createApp.ts` wires parsing, `/api/v1` routers, and JSON errors. |
| Backend tooling | ESLint 10.11.0, `typescript-eslint` 8.73.0, TypeScript 6.0.2 (`@typescript/typescript6` alias). Flat `eslint.config.mjs` uses JS and TypeScript recommended presets, two TypeScript rule overrides, and common build/dependency ignores. `tsconfig.json` uses strict NodeNext compilation, includes `src/**/*.ts`, and emits to `dist/`. |
| Backend scripts and tests | `build` runs `tsc`, `dev` builds then starts, `start` runs `dist/app.js`, and `lint` targets `src/**/*.ts` and `shared/**/*.ts`. `test` runs `test:jest` then `test:legacy`. Jest 30.5.2 uses `ts-jest`, Supertest 7.3.2, and `mongodb-memory-server` 11.3.0. The legacy Node runner builds first, then exercises resource filters, validation/errors, booking, exact-user listing, and cancellation. |
| Client | Separate ESM npm package with React 19.3.1, Vite 8.3.5, TypeScript 6.0.3, and Oxlint 1.89.0 with `client/.oxlintrc.json`. The client uses referenced strict app and tool TypeScript configurations, with no TypeScript emit and a Vite build. Scripts are `dev`, `preview`, `lint`, `test` (two Node test files for date/time and API errors), and `build`. |
| Browser tests | `npm run test:e2e` is separate. Playwright 1.65.1 lists 9 cases in 2 files across Chromium, Firefox, and WebKit. Coverage includes resource loading, booking success, and a booking conflict. Configuration uses the local Vite proxy and isolated E2E API with memory MongoDB. |
| API docs and CI | Handwritten `docs/openapi.yaml` documents resource and reservation paths, JSON responses and errors, and the absence of security requirements. `.github/workflows/ci.yml` runs on main pushes/PRs, uses Node 24, runs root `npm ci`, lint and tests, and keeps a narrowly gated Copilot repair/publish flow. `.github/workflows/copilot-smoke.yml` is manual. No npm audit gate was found. |

## Baseline verification

| Directory | Command | Exit | Observed result |
| --- | --- | --- | --- |
| Root | `npm test` | 0 | Jest 4/4 suites, 90/90 tests. Legacy Node 27/27 tests including subtests. Mongoose warns about the existing `new` option on updates. The Jest total includes the existing expected-failure test that documents the booking race. |
| Root | `npm run lint` | 0 | No diagnostics. |
| Root | `npm run build` | 0 | TypeScript compiled successfully. |
| `client/` | `npm test` | 0 | 6/6 tests. |
| `client/` | `npm run lint` | 0 | Oxlint completed without diagnostics. |
| `client/` | `npm run build` | 0 | TypeScript and Vite production build succeeded. |
| Root | `npm run test:e2e -- --list` | 0 | 9 cases discovered. Browser tests were enumerated only. |

These results come from local runs after resolving execution-environment restrictions. On the initial sandboxed run, the backend `npm test` exited 1 because the `mongodb-memory-server` setup could not spawn MongoDB (`spawn EPERM`). The `&&` test script therefore skipped the legacy suite on that attempt. The sandboxed client `npm run build` exited 1 during Vite config resolution. Both commands passed on the native retry before scanner installation. The backend lint and build passed in the sandbox as well.

## Dependency audit

In each package before and after installation, the live commands were `npm audit --offline=false --fetch-retries=0 --loglevel=http`, `npm audit --json --offline=false --fetch-retries=0 --loglevel=http`, and `npm audit --json --omit=dev --offline=false --fetch-retries=0 --loglevel=http`. `npm config get offline` initially returned `true`. The first default offline audit attempts printed zero with exit 0, with no live advisory evidence. Every live command received `POST 200` from the npm bulk advisory endpoint. The tables use the live results. [npm audit documentation](https://docs.npmjs.com/cli/audit/).

| Capture | Package/scope | Text exit | JSON exit | Critical | High | Moderate | Low | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | Root, full | 1 | 1 | 1 | 2 | 20 | 0 | 23 |
| Baseline | Root, `--omit=dev` | — | 1 | 0 | 2 | 0 | 0 | 2 |
| Baseline | Client, full | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Baseline | Client, `--omit=dev` | — | 0 | 0 | 0 | 0 | 0 | 0 |
| Post-install | Root, full | 1 | 1 | 1 | 2 | 20 | 0 | 23 |
| Post-install | Root, `--omit=dev` | — | 1 | 0 | 2 | 0 | 0 | 2 |
| Post-install | Client, full | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Post-install | Client, `--omit=dev` | — | 0 | 0 | 0 | 0 | 0 | 0 |

The root count is 23 affected package entries, including metavulnerabilities propagated through the dependency graph. The JSON has nine unique advisory IDs across five packages. Of the two high production package entries, Mongoose accounts for four advisories and `body-parser` for one. The critical entry is development-only. Full and production-only JSON vulnerability maps matched across pre/post runs for each package. Scanner installation introduced zero audit findings. The client reports had empty `vulnerabilities` maps.

### Advisory and package inventory

Installed versions were read from `package-lock.json` at each path in the audit JSON. Dependency ancestry was verified with `npm ls --all body-parser mongoose cross-spawn glob minimatch test-exclude`. Below, `node_modules/` is implicit for top-level package paths. Severity in this table is npm's per-advisory rating.

| Advisory / severity | Installed package and scope | Description and dependency path | Proposed remediation |
| --- | --- | --- | --- |
| [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828) / High | `body-parser` 2.3.0, transitive prod | Compressed request body handling can cause denial of service. `express@5.2.1 → body-parser`. | Resolve to 2.4.0 or a later compatible patched version. npm reports `fixAvailable: true` via regular audit fix. |
| [GHSA-gg4r-jv3p-qx3c](https://github.com/advisories/GHSA-gg4r-jv3p-qx3c) / High | `mongoose` 9.11.0, direct prod | Connection-level `sanitizeFilter` can be bypassed by the affected implementation. `root → mongoose`. | Upgrade Mongoose to 9.11.4 or later compatible patched 9.x. npm reports `fixAvailable: true`. |
| [GHSA-8332-j7wj-wjw4](https://github.com/advisories/GHSA-8332-j7wj-wjw4) / High | `mongoose` 9.11.0, direct prod | Inherited-property traversal can affect built-ins or shared schema state. `root → mongoose`. | Same Mongoose update. |
| [GHSA-wr5m-5jph-8m96](https://github.com/advisories/GHSA-wr5m-5jph-8m96) / Moderate | `mongoose` 9.11.0, direct prod | Inherited discriminator values can bypass schema casting. `root → mongoose`. | Same Mongoose update. |
| [GHSA-6972-9mcm-vhwj](https://github.com/advisories/GHSA-6972-9mcm-vhwj) / Moderate | `mongoose` 9.11.0, direct prod | Schema virtual definition can permit prototype pollution. `root → mongoose`. | Same Mongoose update. |
| [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) / Critical | `cross-spawn` 7.0.6, transitive dev | Windows batch-file spawning can permit command injection. Parents include `eslint`, `jest → @jest/core → jest-changed-files → execa`, and `ts-jest → @jest/transform → babel-plugin-istanbul → test-exclude → glob → foreground-child`. | Resolve to 7.1.0 or later compatible patched version across all parents. npm reports `fixAvailable: true`. |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) / Moderate | `glob` 10.5.0, transitive dev | AbortSignal handling can allow traversal after cancellation. Installed at `node_modules/test-exclude/node_modules/glob`, below `@jest/transform → babel-plugin-istanbul → test-exclude`. | Update the parent tooling to a graph outside affected ranges. Review any override for compatibility. npm's force plan targets Jest. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) / Moderate | `glob` 13.0.7, transitive dev | Ignore-pattern processing can bypass brace expansion limits. Installed at `node_modules/glob`, below `jest → @jest/core → @jest/reporters` and through `jest-config` and `jest-runtime`. | Choose a fixed graph for both `glob` copies and their `minimatch` dependencies. npm proposes changing Jest. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) / Moderate | `minimatch` 10.2.6 and 9.0.9, transitive dev | Glob processing can amplify work. The hoisted copy is reachable from `eslint`, `@eslint/config-array`, `glob`, and `test-exclude`. The nested copy is at `node_modules/test-exclude/node_modules/glob/node_modules/minimatch`. | Prefer patched parent updates. npm reports a regular fix for ESLint-related entries and its Jest replacement for the combined `minimatch` entry. |

The remaining 18 flagged entries are moderate development metavulnerabilities. `eslint` 10.11.0 is direct and `@eslint/config-array` 0.23.5 is transitive. Both have a regular fix available. `jest` 30.5.2 is direct. The following are transitive with a Jest replacement indicated by npm:

- At 30.5.2: `@jest/core`, `@jest/expect`, `@jest/globals`, `@jest/reporters`, `@jest/transform`, `babel-jest`, `jest-circus`, `jest-cli`, `jest-config`, `jest-resolve-dependencies`, `jest-runner`, `jest-runtime`, `jest-snapshot`.
- `babel-plugin-istanbul` 8.0.0 and `test-exclude` 7.0.2. These sit below `@jest/transform` in the coverage chain to `glob` and `minimatch`.

The regular fix paths are candidates for in-range resolution. Validate the actual lockfile plan and its collateral changes in Phase 2. For the Jest graph, npm proposes `jest@30.4.2` and flags `isSemVerMajor: true`. Here that version is a same-major downgrade outside the manifest's `^30.5.2` range. Review a patched compatible Jest/ts-jest graph first and verify tests and coverage before accepting a version change. No dependency remediation command was run during Phase 1.

### Actual output excerpts

The verified backend baseline and post-install text reports both contained:

```text
23 vulnerabilities (20 moderate, 2 high, 1 critical)
```

The backend full JSON result in both captures included this severity map:

```json
{"info":0,"low":0,"moderate":20,"high":2,"critical":1,"total":23}
```

The production-only backend JSON result in both captures showed `{"info":0,"low":0,"moderate":0,"high":2,"critical":0,"total":2}`. Both frontend text captures said `found 0 vulnerabilities`. HTTP status and exit codes above are from the actual live commands. Audit scope and version matching do not establish application exploitability or freshness beyond the registry response at the time of the run.

## Scanner installation and effective configuration

`npm view eslint-plugin-security version engines peerDependencies dependencies --json --offline=false --fetch-retries=0 --loglevel=http` returned version 4.2.1 and its supported Node versions. `npm install --save-dev eslint-plugin-security --offline=false --fetch-retries=0 --ignore-scripts --no-audit` exited 0 and reported `added 3 packages in 7s`. It added the root dev dependency `eslint-plugin-security@4.2.1`, `safe-regex@2.1.1`, and `regexp-tree@0.1.27`. The two added transitive packages are development-only. [Scanner flat config and rule reference](https://github.com/eslint-community/eslint-plugin-security).

`eslint.config.mjs` imports `eslint-plugin-security` and extends `security.configs.recommended` in the existing TypeScript-scoped block after the JavaScript and TypeScript presets. `npm exec -- eslint --print-config src/controllers/reservation.controller.ts` exited 0, identifying `security:eslint-plugin-security@4.2.1`, `typescript-eslint/parser@8.73.0`, and all 15 security rules at severity `1`. The existing rule settings still print as `[2,{"allowAsImport":true}]` for `@typescript-eslint/no-require-imports` and `[2,{"argsIgnorePattern":"^_"}]` for `@typescript-eslint/no-unused-vars`. Existing `files` and ignore patterns were preserved.

## Static security scan

`npm run lint -- --format json --output-file <temporary report path>` exited 0 and reported **28 files, 0 errors, 4 warnings**. This is the output of ESLint with the recommended security preset. Every warning is listed below. The project risk severity follows the manual evidence, independent of ESLint's warning levels.

| ID | File and location | Rule and actual message | Impact, precondition, and triage |
| --- | --- | --- | --- |
| SAST-01 | `src/controllers/reservation.controller.ts:7:3` | `security/detect-unsafe-regex` · `Unsafe Regular Expression` | An ambiguous regex on request input could consume CPU. Here the pattern is anchored, date/time groups have fixed widths, and the sole unbounded fractional digit sequence is followed by a disjoint timezone marker. Code inspection found no ambiguous nested unbounded match. **False positive** for catastrophic backtracking. A defensive test can enforce a date-time length bound and preserve accepted formats. |
| SAST-02 | `src/e2e/server.ts:69:31` | `security/detect-unsafe-regex` · `Unsafe Regular Expression` | All group widths and repetitions in the UUID-format pattern are bounded. Input is a Playwright-run environment variable in the loopback test entry point. **False positive**. Assert that the E2E startup rejects invalid run IDs and stays isolated. |
| SAST-03 | `src/routes/__tests__/reservation.routes.test.ts:140:12` | `security/detect-object-injection` · `Generic Object Injection Sink` | The test deletes a field from a fixture using a fixed allowlist of field names. There is no client-controlled property selection or runtime HTTP path. **False positive**. The existing tests verify required-field rejection. |
| SAST-04 | `src/services/__tests__/reservation.service.test.ts:178:12` | `security/detect-object-injection` · `Generic Object Injection Sink` | The test deletes one of two fixed time fields from an input fixture. A risk would require untrusted dynamic keys in application logic. **False positive**. The existing tests verify the invalid time result. |

This scanner primarily flags syntactic patterns. It does not determine identity or authorization, database consistency, or environment-specific advisory reachability. The prioritized manual findings and defensive regression plan are in the [security audit](security-audit.md#prioritized-vulnerability-register).

## Post-install verification

| Directory | Command | Exit | Observed result |
| --- | --- | --- | --- |
| Root | `npm test` | 0 | Jest 4/4 suites, 90/90 tests. Legacy Node 27/27 tests including subtests. Existing Mongoose deprecation warning recurred. |
| Root | `npm run build` | 0 | TypeScript compiled successfully. |
| Root | `npm run lint` | 0 | Same four security warnings as the JSON scan, with zero errors. All warnings remain visible. |
| `client/` | `npm test` | 0 | 6/6 tests. |
| `client/` | `npm run build` | 0 | TypeScript and Vite production build succeeded. |
| `client/` | `npm run lint` | 0 | Oxlint completed without diagnostics. |

The root lockfile comparison matched every baseline entry after accounting for the scanner declaration and its three development package entries. `git diff --exit-code HEAD -- src client shared e2e .github docs/openapi.yaml` exited 0. The worktree changes cover only the ESLint config and root npm manifest and lockfile, plus the two new audit documents. The application and existing test expectations were preserved.

## Phase 2 post-remediation results

**POST-REMEDIATION · November 30, 2026 (Pacific Time)**

The Phase 1 results above retain the original findings and initial exits. The following capture uses Node.js 24.21.0, npm 11.19.1, ESLint 10.16.0, and `eslint-plugin-security` 4.2.1. The existing GitHub Actions job targets Node 24. A clean temporary backend copy of the final manifest and lockfile passed `npm ci --dry-run --ignore-scripts --engine-strict --no-audit --offline=false --fetch-retries=0 --loglevel=error`.

### Verified dependency audit

For each package, at the dependency-only checkpoint and after the application changes, the registry-backed commands were:

```text
npm audit --offline=false --fetch-retries=0 --loglevel=http
npm audit --json --offline=false --fetch-retries=0 --loglevel=http
npm audit --json --omit=dev --offline=false --fetch-retries=0 --loglevel=http
```

Each request received HTTP `200` from the npm registry bulk advisory endpoint and each command exited `0`. Both full text audits returned `found 0 vulnerabilities`. All four final JSON audit scopes reported:

```json
{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}
```

| Scope | Phase 1 critical / high / moderate / low | Phase 2 critical / high / moderate / low | Final text / JSON exits |
| --- | --- | --- | --- |
| Backend full | 1 / 2 / 20 / 0 | 0 / 0 / 0 / 0 | 0 / 0 |
| Backend production-only | 0 / 2 / 0 / 0 | 0 / 0 / 0 / 0 | — / 0 |
| Frontend full | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 |
| Frontend production-only | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — / 0 |

| Finding | Before | Verified after | Resolution |
| --- | --- | --- | --- |
| DEP-01, GHSA-27r3-jxmh-p828 | `body-parser@2.3.0` | `2.4.0` | Compatible resolution through the existing Express range. |
| DEP-02, GHSA-gg4r-jv3p-qx3c, GHSA-8332-j7wj-wjw4, GHSA-wr5m-5jph-8m96, GHSA-6972-9mcm-vhwj | `mongoose@9.11.0` | `9.13.1` | Direct compatible 9.x upgrade. |
| DEP-03, GHSA-ghv9-86vm-4v8m | `cross-spawn@7.0.6` | `7.1.2` | Compatible resolution across all ESLint, Jest, and coverage parents. |
| DEP-04, GHSA-3g3m-2fjr-6pw4 and GHSA-qxr8-q827-836c | `glob@10.5.0`, `13.0.7` | `14.0.7` | Targeted `glob` override to `^14.0.6` because the affected parent ranges stop below the safe common version. The lockfile deduplicates both copies. |
| DEP-04, GHSA-g3hv-75wg-m249 | `minimatch@9.0.9`, `10.2.6` | `11.0.10` | Direct ESLint upgrade to `10.16.0`, updated glob resolution, and a `test-exclude`-scoped minimatch override. The `@eslint/config-array` resolution moved from `0.23.5` to `0.23.7`. |

The paths in the Phase 1 package inventory identify the same parent packages. Jest remains at `30.5.2` and ts-jest at `29.4.15`. The supported glob line exposes CommonJS entry points, and the existing Jest and coverage paths passed with the overrides. No force audit fix was used. `jsonwebtoken@9.0.3` and its development types `@types/jsonwebtoken@9.0.10` were added for authentication and showed no reported advisories. The frontend manifest and lockfile match the baseline.

### Static security scan

`npm run lint -- --format json --output-file <temporary report path>` exited `0`. ESLint inspected 40 files with zero errors and six warnings. `npm exec -- eslint --print-config src/controllers/reservation.controller.ts` exited `0` and reported the TypeScript parser and all 15 security rules. Existing ignore patterns and rule severities are preserved.

| Alert | Location | Scanner rule and message | Disposition |
| --- | --- | --- | --- |
| SAST-01 | `src/controllers/reservation.controller.ts:10:3` | `security/detect-unsafe-regex` · `Unsafe Regular Expression` | False positive. The anchored format has fixed-width time fields, one non-overlapping fractional digit run, and now a 64-character input limit. |
| SAST-02 | `src/e2e/server.ts:71:31` | `security/detect-unsafe-regex` · `Unsafe Regular Expression` | False positive. Fixed-width groups validate a test run ID. |
| SAST-03 | `src/routes/__tests__/reservation.routes.test.ts:155:12` | `security/detect-object-injection` · `Generic Object Injection Sink` | False positive. The test removes a known required field from a local fixture. |
| SAST-04 | `src/services/__tests__/reservation.service.test.ts:171:12` | `security/detect-object-injection` · `Generic Object Injection Sink` | False positive. The test removes one of two statically defined time fields. |
| SAST-05 | `src/e2e/server.ts:75:3` | `security/detect-possible-timing-attacks` · `Potential timing attack, left side: true` | False positive. A test-only server checks whether a run-scoped environment value exists. Actual credential comparison uses `crypto.timingSafeEqual`. |
| SAST-06 | `src/routes/__tests__/reservation.security.test.ts:111:44` | `security/detect-object-injection` · `Generic Object Injection Sink` | False positive. A test reads a character from its own ephemeral signed fixture to assert signature rejection. |

### Regression verification

| Directory | Command or verification | Exit | Observed result |
| --- | --- | --- | --- |
| Root | `npm test` | 0 | Jest 5/5 suites, 125/125 tests. Legacy Node 27/27 tests. |
| Root | `npm run lint` | 0 | Six scanner warnings and zero errors. |
| Root | `npm run build` | 0 | Strict TypeScript build passed. |
| Root | `npm run test:jest -- --coverage` | 0 | 125/125 tests. Services 98.95% statements and 95.65% branches. Controllers 96.87% statements and 96.66% branches. The existing directory thresholds passed. |
| `client/` | `npm test` | 0 | 7/7 tests. |
| `client/` | `npm run lint` | 0 | Oxlint completed without diagnostics. |
| `client/` | `npm run build` | 0 | TypeScript and Vite build passed. |
| Root | `npm run test:e2e` | 0 | 9/9 tests across Chromium, Firefox, and WebKit. Browser tests exercised login, booking, cancellation, conflicts, and the paginated catalog request. |
| Root | Local production entry point smoke | 0 | With auth variables absent, `node dist/app.js` exited 1 before listening. With generated test credentials and a loopback replica set, the production entry point signed in and persisted one correctly owned booking. |
| Root | OpenAPI document checks | 0 | YAML parsed without duplicate keys. Local schema references resolve and all three protected reservation operations declare bearer auth and a `401` response. |
| Root | `git diff --check` | 0 | No whitespace errors in tracked changes. |

The 35 new backend security tests cover the login and token contract, cross-account isolation and unchanged storage on denial, request field and size constraints, pagination, and redacted logging. Reservation service regressions assert the concurrency invariant against an actual replica set. Two historical race assertions were replaced by assertions for overlapping and adjacent commits. Updated resource tests verify the new availability and existence policy. Legacy tests keep their previous service failure and response assertions with authorized fixtures.

During verification, the first post-pagination build exposed a TypeScript cursor-filter overload mismatch. It passed after switching to a typed fixed-key filter. The first coverage run after paging fell below the existing service branch threshold. Added token-time and credential-queue checks brought the gate back above 90%. An intermediate browser run passed 6/9 because the smoke predicate matched the old exact resource URL. The updated predicate asserts the same endpoint and the expected pagination query, and all 9 passed on the final run.

The npm results describe the audited versions and registry response at capture time. Static rule coverage and local tests do not establish deployment or failover behavior. The remaining deployment and compatibility risks are in the [remediation register](security-audit.md#phase-2-remediation-evidence).

### Final worktree inventory

`git diff --stat` reported 40 tracked files changed, 1,092 insertions, and 811 deletions. That includes the approved Phase 1 ESLint config. The status below includes the two audit reports created in Phase 1 and extended in Phase 2, plus 12 new Phase 2 source and test files. No files were deleted.

```text
## main...origin/main
 M README.md
 M client/src/App.module.css
 M client/src/App.tsx
 M client/src/api/campushubApi.ts
 M client/src/components/BookingForm.tsx
 M client/src/components/ResourceList.tsx
 M client/src/components/UserReservations.tsx
 M client/src/hooks/useReservations.ts
 M client/src/types/api.ts
 M client/tests/apiErrors.test.ts
 M docs/openapi.yaml
 M e2e/reservation.spec.ts
 M e2e/scenarios/reservation.feature
 M e2e/smoke.spec.ts
 M eslint.config.mjs
 M package-lock.json
 M package.json
 M playwright.config.ts
 M shared/types/api.d.ts
 M src/app.ts
 M src/config/database.ts
 M src/controllers/reservation.controller.ts
 M src/controllers/resource.controller.ts
 M src/createApp.ts
 M src/e2e/server.ts
 M src/errors/HttpError.ts
 M src/middleware/errorHandler.ts
 M src/models/Reservation.model.ts
 M src/models/Resource.model.ts
 M src/routes/__tests__/reservation.routes.test.ts
 M src/routes/health.routes.ts
 M src/routes/reservation.routes.ts
 M src/services/__tests__/reservation.service.test.ts
 M src/services/reservation.service.ts
 M src/services/resource.service.ts
 M src/test/setup.ts
 M src/tests/cancellation.test.ts
 M src/tests/reservation.test.ts
 M src/tests/resource.test.ts
 M src/types/reservation.ts
?? docs/security-audit.md
?? docs/security-scan-results.md
?? src/config/auth.ts
?? src/controllers/auth.controller.ts
?? src/controllers/listPagination.ts
?? src/middleware/auth.ts
?? src/middleware/sanitize.ts
?? src/middleware/securityEvents.ts
?? src/routes/__tests__/reservation.security.test.ts
?? src/routes/auth.routes.ts
?? src/scripts/hash-password.ts
?? src/services/auth.service.ts
?? src/test/authFixtures.ts
?? src/tests/bookingStorageFixture.ts
```

## Phase 3 final verification

**FINAL LOCAL CANDIDATE · November 30, 2026 (Pacific Time)**

The Phase 1 and Phase 2 evidence above is preserved. This pass used Node.js 24.21.0, npm 11.19.1, ESLint 10.16.0 with `eslint-plugin-security` 4.2.1, Oxlint 1.89.0, Jest 30.5.2, and Playwright 1.65.1. The CI workflow selects Node 24 on Ubuntu 24.04. Local results were collected on Windows.

### Clean candidate and setup verification

The candidate started in an empty temporary directory. It copied tracked and intended untracked worktree files, including the security middleware, tests, and both audit reports. It excluded `.git`, dependency directories, generated builds, environment files, local artifacts, and the historical Lab 7 raw coverage log. The original repository retained the Lab 7 log. Both npm package trees were freshly installed from their respective lockfiles with `npm ci` and engine enforcement. Neither tree was copied from the original checkout.

The first root install was interrupted during the slow 781 MB MongoDB postinstall download and exited `-1`. The retry used a verified version-matched MongoDB 8.2.6 executable staged outside both dependency directories and supplied through `MONGOMS_SYSTEM_BINARY`. The root retry completed with all package lifecycle scripts enabled. Playwright's installer completed with the host's browser cache available.

The production-route smoke used the documented environment variables, a generated signing key, the repository's password verifier CLI, and the normal `dist/app.js` entry point. A disposable one-node replica set was created using the installed test infrastructure. The standalone `mongod` and `mongosh` setup sequence in the README was reviewed but not run verbatim because `mongosh` was unavailable on this machine.

The entry point exited 1 before listening for missing and invalid authentication configuration. On the isolated replica set, login returned `200`, owned creation returned `201`, and authorized list and cancellation returned `200`. Anonymous accesses returned `401`. The denied cancellation left the stored reservation `PENDING` and the allowed cancellation changed it to `CANCELLED`. The test-only reset route returned `404` through the production entry point. The runtime import review reached 23 local modules and no test authentication helper.

### Final live dependency scans

Run from the candidate root and from `client/`:

```text
npm audit --offline=false --registry=https://registry.npmjs.org/ --loglevel=http --fetch-retries=0 --include=dev
npm audit --offline=false --registry=https://registry.npmjs.org/ --loglevel=http --fetch-retries=0 --json --include=dev
npm audit --offline=false --registry=https://registry.npmjs.org/ --loglevel=http --fetch-retries=0 --json --omit=dev
```

All six commands exited `0` and each run logged an HTTP `200` from the public npm bulk advisory endpoint. Both full text reports contained this line:

```text
found 0 vulnerabilities
```

The final backend full JSON starts with this actual excerpt:

```text
{
  "auditReportVersion": 2,
  "vulnerabilities": {},
  "metadata": {
    "vulnerabilities": {
      "info": 0,
      "low": 0,
      "moderate": 0,
      "high": 0,
      "critical": 0,
      "total": 0
    },
```

| Scope | Phase 1 critical / high / moderate / low | Phase 2 | Phase 3 final | Final text / JSON exit |
| --- | --- | --- | --- | --- |
| Backend, full | 1 / 2 / 20 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 |
| Backend, production only | 0 / 2 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — / 0 |
| Frontend, full | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 |
| Frontend, production only | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — / 0 |

No package or lockfile changed in Phase 3. The candidate's `npm ls --all body-parser mongoose cross-spawn glob minimatch eslint jsonwebtoken test-exclude` exited 0. It confirmed `body-parser@2.4.0`, `mongoose@9.13.1`, `cross-spawn@7.1.2`, `glob@14.0.7`, `minimatch@11.0.10`, `eslint@10.16.0`, `jsonwebtoken@9.0.3`, and `test-exclude@7.0.2`. All declared engine ranges include Node 24.

The package-wide glob override currently applies to the four affected installed parents `@jest/reporters`, `jest-config`, `jest-runtime`, and `test-exclude`. The minimatch override is scoped to the `test-exclude` edge, while other parents resolve the patched version through their normal constraints. Both synchronous and asynchronous `test-exclude` calls returned the same filtered source set. Jest execution, coverage, lint, and TypeScript build passed with these resolutions.

### Phase 3 static warning review

`npm run lint -- --format json --output-file <temporary-report>` exited `0`. It inspected 40 files and reported six warnings and zero errors. `npm exec -- eslint --print-config src/controllers/reservation.controller.ts` exited `0` and confirmed the TypeScript parser and all 15 active security rules. The rules and their coverage remain intact.

| ID | Final file and location | Rule | Why it triggers and disposition |
| --- | --- | --- | --- |
| SAST-01 | `src/controllers/reservation.controller.ts:10:3` | `security/detect-unsafe-regex` | The regex has repeated groups and receives attacker-controlled timestamps. The pre-match 64-character cap, fixed-width time fields, and disjoint delimiter after the fractional digits bound work. False positive for uncontrolled regex backtracking. Existing cap retained. |
| SAST-02 | `src/e2e/server.ts:71:31` | `security/detect-unsafe-regex` | The heuristic flags a repeated group in a fixed-width run-ID format. Input is launcher configuration and the app uses the expression only in E2E. False positive. |
| SAST-03 | `src/routes/__tests__/reservation.routes.test.ts:155:12` | `security/detect-object-injection` | A computed property is deleted from a required-field fixture. The key comes from the test's fixed list of expected fields. False positive. |
| SAST-04 | `src/services/__tests__/reservation.service.test.ts:171:12` | `security/detect-object-injection` | A computed property is deleted while constructing a missing-field fixture. Only two test-defined time fields are possible. False positive. |
| SAST-05 | `src/e2e/server.ts:75:3` | `security/detect-possible-timing-attacks` | The flagged comparison checks whether a test credential was supplied in the environment. It does not compare incoming credential bytes or expose a timing oracle. Actual verifier comparison uses `crypto.timingSafeEqual`. False positive. |
| SAST-06 | `src/routes/__tests__/reservation.security.test.ts:152:44` | `security/detect-object-injection` | The test indexes a string using an offset computed from its own signed fixture. It generates a rejected test credential. No property key comes from a request. False positive. |

No source change was necessary for the warning dispositions. The source changes for provisioning validation, sign-in rate limiting, and read time budgets address the independent audit findings.

### CI gate and local verification

`.github/workflows/ci.yml` retains push and pull request triggers for `main`, the original backend lint and tests, and all repair and publishing job conditions. The main job now runs an explicit backend build. A separate audit matrix uses `npm ci` in the root and `client/` and disables fail-fast across packages. Its frontend job runs the existing lint, test, and build commands.

The audit gate runs the following command and shows the transport log and JSON output in CI:

```text
npm audit --json --audit-level=high --include=dev --offline=false --registry=https://registry.npmjs.org/ --loglevel=http
```

The step propagates npm failures, requires a live successful advisory response, and verifies zero high and critical counts in the JSON result. The current YAML parsed successfully and the extracted Bash script passed `bash -n`. The exact script passed for both candidate packages. Local fault checks rejected registry failure (exit 7), an otherwise clean result without live transport evidence (exit 1), high and critical counts (exit 1 each), and an error report (exit 1). Hosted workflow execution is pending Phase 4.

### Final regression matrix

| Command or check | Exit | Observed result |
| --- | --- | --- |
| Root `npm ci` | 0 | Fresh retry installed 546 packages using the staged MongoDB executable. |
| Root `npm test` | 0 | 128/128 Jest tests in five suites and 27/27 legacy Node tests. |
| Root `npm run lint` | 0 | Six triaged warnings and zero errors. |
| Root `npm run build` | 0 | TypeScript compiled. |
| Root `npm run test:jest -- --coverage` | 0 | 128/128 tests. Services 98.95% statements and 95.65% branches. Controllers 96.87% statements and 96.66% branches. Existing thresholds passed. |
| Focused concurrency repetitions | 0 each | Five runs of all three concurrency cases, 15/15. The full runs above exercised the other cases. |
| Root `node --test --test-isolation=none .github/scripts/validate-ai-patch.test.mjs` | 0 | 18 passed, 2 pre-existing platform-conditioned skips on Windows, zero failures. |
| Client `npm ci` | 0 | Fresh install of 27 packages. |
| Client `npm test` | 0 | 7/7. |
| Client `npm run lint` and `npm run build` | 0 each | Oxlint and Vite build passed. |
| Root `npx playwright install chromium firefox webkit` | 0 | Installer completed with host browser cache available. |
| Root `npm run test:e2e` | 0 | 9/9 across Chromium, Firefox, and WebKit. Playwright logged its existing color-environment warning. |
| Production-entry smoke and OpenAPI validation | 0 each | Isolated login and reservation lifecycle passed. YAML local references and bearer declarations resolved. |
| Full and supplemental npm audits | 0 each | Six live scans. Zero findings at every severity. |
| Static JSON scan and `--print-config` | 0 each | 40 files, six warnings, zero errors, 15 active security rules. |

The focused repeat command was `npm run test:jest -- --runTestsByPath src/services/__tests__/reservation.service.test.ts --testNamePattern '^concurrent '`. Local tests exercised the candidate snapshot. They do not establish results for a hosted runner, a fresh remote clone, multi-node failover, or a deployed proxy.
