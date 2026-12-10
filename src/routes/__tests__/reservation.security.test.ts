import crypto = require("node:crypto");
import type { Express } from "express";
import jwt = require("jsonwebtoken");
import request = require("supertest");
import createApp = require("../../createApp");
import authConfig = require("../../config/auth");
import authService = require("../../services/auth.service");
import createAuthFixture = require("../../test/authFixtures");
import reservationModelModule = require("../../models/Reservation.model");
import resourceModelModule = require("../../models/Resource.model");
import type { AuthSession, ReservationResponse } from "../../../shared/types/api";

const { ReservationModel } = reservationModelModule;
const { ResourceModel } = resourceModelModule;
const accountA: string = "test-owner-a";
const accountB: string = "test-owner-b";
const path: string = "/api/v1/reservations";
const loginPath: string = "/api/v1/auth/login";
const passwordA: string = crypto.randomBytes(24).toString("base64");
const passwordB: string = crypto.randomBytes(24).toString("base64");
const fixture = createAuthFixture([accountA, accountB]);
const { key, issuer, audience } = fixture.configuration;
let app: Express;
let resourceId: string;

function payload(userId: string = accountA): Record<string, string> {
  return { resourceId, userId, startTime: "2026-10-19T10:00:00Z", endTime: "2026-10-19T11:00:00Z" };
}

beforeAll(async (): Promise<void> => {
  const [verifierA, verifierB] = await Promise.all([
    authService.hashPassword(passwordA), authService.hashPassword(passwordB),
  ]);
  const configuration = authConfig.readAuthConfiguration({
    CAMPUSHUB_JWT_KEY: key.toString("base64"),
    CAMPUSHUB_JWT_ISSUER: issuer,
    CAMPUSHUB_JWT_AUDIENCE: audience,
    CAMPUSHUB_AUTH_USERS: JSON.stringify([
      { userId: accountA, salt: verifierA.salt.toString("base64"), hash: verifierA.hash.toString("base64") },
      { userId: accountB, salt: verifierB.salt.toString("base64"), hash: verifierB.hash.toString("base64") },
    ]),
  });
  app = createApp(configuration);
});

beforeEach(async (): Promise<void> => {
  const resource = await ResourceModel.create({
    name: "Isolated Lab Room", location: "Test campus", type: "ROOM", isAvailable: true,
  });
  resourceId = resource._id.toString();
});

test("application authentication configuration fails closed for an absent key", (): void => {
  expect((): unknown => authConfig.readAuthConfiguration({ NODE_ENV: "production" }))
    .toThrow("CAMPUSHUB_JWT_KEY");
});

test("the configured frontend origin receives narrow CORS permissions without bypassing login", async (): Promise<void> => {
  const origin = "https://campushub-frontend.example";
  const crossOriginApp: Express = createApp(fixture.configuration, origin);
  const route = `/api/v1/reservations/user/${accountA}`;
  const preflight = await request(crossOriginApp).options(route).set("Origin", origin)
    .set("Access-Control-Request-Method", "GET").set("Access-Control-Request-Headers", "authorization");
  expect(preflight.status).toBe(204);
  expect(preflight.get("access-control-allow-origin")).toBe(origin);
  expect(preflight.get("access-control-allow-headers")).toBe("Authorization, Content-Type");
  expect(preflight.get("access-control-allow-credentials")).toBeUndefined();
  expect(preflight.get("vary")).toContain("Origin");

  const unauthenticated = await request(crossOriginApp).get(route).set("Origin", origin);
  expect(unauthenticated.status).toBe(401);
  expect(unauthenticated.get("access-control-allow-origin")).toBe(origin);
  expect(unauthenticated.get("access-control-expose-headers")).toBe("X-Next-Cursor");

  const unsupported = await request(crossOriginApp).options(route).set("Origin", origin)
    .set("Access-Control-Request-Method", "DELETE");
  expect(unsupported.get("access-control-allow-origin")).toBeUndefined();

  const untrustedOrigin = origin + ".example";
  const rejected = await request(crossOriginApp).options(route).set("Origin", untrustedOrigin)
    .set("Access-Control-Request-Method", "GET");
  expect(rejected.get("access-control-allow-origin")).toBeUndefined();
  const untrustedRead = await request(crossOriginApp).get("/api/v1/resources").set("Origin", untrustedOrigin);
  expect(untrustedRead.status).toBe(200);
  expect(untrustedRead.get("access-control-allow-origin")).toBeUndefined();
});

test("CORS stays disabled while the frontend origin is pending and rejects invalid settings", async (): Promise<void> => {
  const pendingApp: Express = createApp(fixture.configuration, "pending");
  const response = await request(pendingApp).get("/api/v1/health").set("Origin", "https://frontend.example");
  expect(response.get("access-control-allow-origin")).toBeUndefined();
  for (const invalid of ["*", "https://frontend.example/path", "http://frontend.example", "null"]) {
    expect((): Express => createApp(fixture.configuration, invalid)).toThrow("CLIENT_ORIGIN");
  }
});

test("authentication provisioning rejects malformed records and duplicate accounts", (): void => {
  const verifier = {
    userId: accountA,
    salt: crypto.randomBytes(16).toString("base64"),
    hash: crypto.randomBytes(32).toString("base64"),
  };
  const environment: NodeJS.ProcessEnv = {
    CAMPUSHUB_JWT_KEY: key.toString("base64"),
    CAMPUSHUB_JWT_ISSUER: issuer,
    CAMPUSHUB_JWT_AUDIENCE: audience,
  };
  const malformed: unknown[] = [
    [],
    [{ ...verifier, unexpected: true }],
    [{ ...verifier, salt: "invalid" }],
    [{ ...verifier, hash: "invalid" }],
    [{ ...verifier, userId: "." }],
    [verifier, verifier],
  ];
  for (const accounts of malformed) {
    expect((): unknown => authConfig.readAuthConfiguration({
      ...environment, CAMPUSHUB_AUTH_USERS: JSON.stringify(accounts),
    })).toThrow("CAMPUSHUB_AUTH_USERS");
  }
});

test("the login endpoint issues usable short-lived credentials only after password verification", async (): Promise<void> => {
  const wrongAccount = await request(app).post(loginPath).send({ userId: accountB, password: passwordA });
  const unknownAccount = await request(app).post(loginPath).send({ userId: "unprovisioned", password: passwordA });
  expect(wrongAccount.status).toBe(401);
  expect(unknownAccount.status).toBe(401);
  expect(wrongAccount.body as unknown).toEqual(unknownAccount.body as unknown);
  expect(wrongAccount.body as unknown).toEqual({
    code: "INVALID_CREDENTIALS", message: "The user ID or password is incorrect.",
  });
  const signedIn = await request(app).post(loginPath).send({ userId: accountA, password: passwordA });
  expect(signedIn.status).toBe(200);
  expect(signedIn.get("cache-control")).toBe("no-store");
  expect(signedIn.get("x-powered-by")).toBeUndefined();
  const session = signedIn.body as AuthSession;
  expect(session.userId).toBe(accountA);
  expect(session.expiresIn).toBe(900);
  const created = await request(app).post(path).set("Authorization", "Bearer " + session.accessToken).send(payload());
  expect(created.status).toBe(201);
  const stored = await ReservationModel.findOne().exec();
  expect(stored?.userId).toBe(accountA);
});

test("the sign-in rate limit bounds repeated requests even when forwarding headers differ", async (): Promise<void> => {
  const isolatedApp: Express = createApp(fixture.configuration);
  for (let index: number = 0; index < 10; index++) {
    const response = await request(isolatedApp).post(loginPath)
      .set("X-Forwarded-For", "192.0.2." + (index + 1)).send({});
    expect(response.status).toBe(400);
  }
  const limited = await request(isolatedApp).post(loginPath)
    .set("X-Forwarded-For", "192.0.2.11").send({});
  expect(limited.status).toBe(429);
  expect(Number(limited.get("retry-after"))).toBeGreaterThan(0);
});

test("a failed credential check logs only the outcome and the server correlation ID", async (): Promise<void> => {
  const captured = jest.spyOn(console, "info").mockImplementation((): void => {});
  try {
    const response = await request(app).post(loginPath).send({ userId: accountB, password: passwordA });
    expect(response.status).toBe(401);
    expect(captured.mock.calls).toHaveLength(1);
    const event: unknown = JSON.parse(String(captured.mock.calls[0]?.[0]));
    expect(event).toEqual({ event: "login_rejected", requestId: response.get("x-request-id") });
  } finally {
    captured.mockRestore();
  }
});

test("password provisioning rejects weak length and credential checks have a bounded concurrency", async (): Promise<void> => {
  await expect(authService.hashPassword("short")).rejects.toThrow("at least 12 characters");
  const service = authService.createAuthService(fixture.configuration);
  const checks: Array<ReturnType<typeof service.authenticate>> = Array.from({ length: 4 },
    (): ReturnType<typeof service.authenticate> => service.authenticate(accountA, passwordA));
  try {
    expect(await service.authenticate(accountA, passwordA)).toEqual({ kind: "busy" });
  } finally {
    await Promise.all(checks);
  }
  expect(await service.authenticate(accountA, passwordA)).toEqual({ kind: "denied" });
});

function signedHeader(options: jwt.SignOptions, signingKey: Buffer = key, claims: jwt.JwtPayload = {}): string {
  return "Bearer " + jwt.sign(claims, signingKey, { issuer, audience, ...options });
}

function damagedHeader(): string {
  const valid: string = fixture.authorization(accountA);
  const signatureStart: number = valid.lastIndexOf(".") + 1;
  return valid.slice(0, signatureStart) + (valid.charAt(signatureStart) === "A" ? "B" : "A") + valid.slice(signatureStart + 1);
}

const tokenOptions: jwt.SignOptions = { subject: accountA, expiresIn: 900 };
const invalidCredentials: ReadonlyArray<{ label: string; header: () => string | undefined }> = [
  { label: "missing bearer", header: () => undefined },
  { label: "malformed header", header: () => "Basic invalid" },
  { label: "invalid signature", header: () => signedHeader(tokenOptions, crypto.randomBytes(32)) },
  { label: "tampered signature", header: damagedHeader },
  { label: "expired token", header: () => signedHeader({ ...tokenOptions, expiresIn: -1 }) },
  { label: "disallowed algorithm", header: () => signedHeader({ ...tokenOptions, algorithm: "HS384" }) },
  { label: "wrong issuer", header: () => signedHeader({ ...tokenOptions, issuer: "other-issuer" }) },
  { label: "wrong audience", header: () => signedHeader({ ...tokenOptions, audience: "other-audience" }) },
  { label: "missing subject", header: () => signedHeader({ expiresIn: 900 }) },
  { label: "unprovisioned subject", header: () => signedHeader({ ...tokenOptions, subject: "unprovisioned" }) },
  { label: "invalid subject", header: () => signedHeader({ ...tokenOptions, subject: "invalid subject" }) },
  { label: "missing expiration", header: () => signedHeader({ subject: accountA }) },
  { label: "future not-before claim", header: () => signedHeader({ ...tokenOptions, notBefore: 60 }) },
  { label: "excessive token lifetime", header: () => signedHeader({ ...tokenOptions, expiresIn: 901 }) },
  {
    label: "future issued-at claim",
    header: () => signedHeader(tokenOptions, key, { iat: Math.floor(Date.now() / 1000) + 60 }),
  },
];

for (const { label, header } of invalidCredentials) {
  test("POST rejects " + label + " without creating a reservation", async (): Promise<void> => {
    const authHeader: string | undefined = header();
    const operation = request(app).post(path).set("X-User-Id", accountA);
    if (authHeader !== undefined) {
      operation.set("Authorization", authHeader);
    }
    const response = await operation.send(payload());
    expect(response.status).toBe(401);
    expect(response.get("www-authenticate")).toBe("Bearer");
    expect(response.body as unknown).toEqual({
      code: "UNAUTHENTICATED", message: "Sign in to access reservations.",
    });
    expect(await ReservationModel.countDocuments()).toBe(0);
  });
}

test("an authenticated owner cannot create, read, or cancel another account's reservation", async (): Promise<void> => {
  const authorizationA: string = fixture.authorization(accountA);
  const authorizationB: string = fixture.authorization(accountB);
  const deniedCreate = await request(app).post(path).set("Authorization", authorizationA).send(payload(accountB));
  expect(deniedCreate.status).toBe(403);
  expect(await ReservationModel.countDocuments()).toBe(0);

  const created = await request(app).post(path).set("Authorization", authorizationB).send(payload(accountB));
  expect(created.status).toBe(201);
  const ownerBooking = created.body as ReservationResponse;
  const ownList = await request(app).get(path + "/user/" + accountB).set("Authorization", authorizationB);
  expect(ownList.status).toBe(200);
  expect(ownList.body as unknown).toEqual([ownerBooking]);
  const emptyOwnList = await request(app).get(path + "/user/" + accountA).set("Authorization", authorizationA);
  expect(emptyOwnList.body as unknown).toEqual([]);
  const deniedList = await request(app).get(path + "/user/" + accountB).set("Authorization", authorizationA);
  expect(deniedList.status).toBe(403);
  expect(deniedList.body as unknown).toEqual({ code: "FORBIDDEN", message: "This request is outside your account." });

  const cancelPath: string = path + "/" + ownerBooking.id + "/cancel";
  const deniedCancel = await request(app).patch(cancelPath).set("Authorization", authorizationA);
  expect(deniedCancel.status).toBe(404);
  expect((await ReservationModel.findById(ownerBooking.id).exec())?.status).toBe("PENDING");
  const cancelled = await request(app).patch(cancelPath).set("Authorization", authorizationB);
  expect(cancelled.status).toBe(200);
  expect(cancelled.body as unknown).toEqual({ ...ownerBooking, status: "CANCELLED" });
  const deniedFallback = await request(app).patch(cancelPath).set("Authorization", authorizationA);
  expect(deniedFallback.status).toBe(404);
  expect(deniedFallback.body as unknown).toEqual(deniedCancel.body as unknown);
  const repeated = await request(app).patch(cancelPath).set("Authorization", authorizationB);
  expect(repeated.status).toBe(200);
  expect(repeated.body as unknown).toEqual(cancelled.body as unknown);
  expect(await ReservationModel.countDocuments()).toBe(1);
  expect((await ReservationModel.findById(ownerBooking.id).exec())?.status).toBe("CANCELLED");
});

const rejectedFields: ReadonlyArray<{ label: string; value: Record<string, unknown> }> = [
  { label: "operator-shaped field name", value: { "$unsupported": "test" } },
  { label: "object in a scalar reservation field", value: { resourceId: { unsupported: "test" } } },
  { label: "nested object with a reserved key", value: { startTime: { "$unsupported": { value: "test" } } } },
  { label: "dotted property", value: { "status.value": "test" } },
  { label: "prototype-related property", value: Object.fromEntries([["__proto__", "test"]]) },
  { label: "constructor property", value: { constructor: "test" } },
  { label: "array in a scalar reservation field", value: { resourceId: ["test"] } },
  { label: "server-owned status", value: { status: "CONFIRMED" } },
  { label: "unexpected field", value: { note: "test" } },
];

for (const { label, value } of rejectedFields) {
  test("POST rejects " + label + " before any reservation write", async (): Promise<void> => {
    const response = await request(app).post(path).set("Authorization", fixture.authorization(accountA))
      .send({ ...payload(), ...value });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await ReservationModel.countDocuments()).toBe(0);
  });
}

test("query schemas reject repeated scalar filters and unsupported reservation parameters", async (): Promise<void> => {
  const repeated = await request(app).get("/api/v1/resources").query({ type: ["ROOM", "LAB"] });
  expect(repeated.status).toBe(400);
  expect(repeated.body as unknown).toEqual({
    code: "VALIDATION_ERROR", message: "type must be ROOM, EQUIPMENT, or LAB.",
  });
  const unsupported = await request(app).get(path + "/user/" + accountA)
    .query({ "userId.extra": "test" }).set("Authorization", fixture.authorization(accountA));
  expect(unsupported.status).toBe(400);
  expect(await ReservationModel.countDocuments()).toBe(0);
});

test("invalid URL encoding returns the generic validation error", async (): Promise<void> => {
  const response = await request(app).get(path + "/user/%FF").set("Authorization", fixture.authorization(accountA));
  expect(response.status).toBe(400);
  expect(response.body as unknown).toEqual({ code: "VALIDATION_ERROR", message: "Invalid URL parameter." });
});

test("reservation pagination keeps owner scope, order, and the legacy full array", async (): Promise<void> => {
  const startTime: string = "2026-10-19T10:00:00Z";
  const endTime: string = "2026-10-19T11:00:00Z";
  const first = await ReservationModel.create({ resourceId, userId: accountA, startTime, endTime, status: "CANCELLED" });
  await ReservationModel.create({ resourceId, userId: accountB, startTime, endTime, status: "CANCELLED" });
  const last = await ReservationModel.create({ resourceId, userId: accountA, startTime, endTime });
  const url: string = path + "/user/" + accountA;
  const authorization: string = fixture.authorization(accountA);
  const page = await request(app).get(url).query({ limit: 1 }).set("Authorization", authorization);
  expect(page.status).toBe(200);
  expect((page.body as ReservationResponse[]).map((item: ReservationResponse): string => item.id)).toEqual([first._id.toString()]);
  const cursor: string = page.get("x-next-cursor") ?? "";
  expect(cursor).toBe(first._id.toString());
  const finalPage = await request(app).get(url).query({ limit: 1, after: cursor }).set("Authorization", authorization);
  expect(finalPage.status).toBe(200);
  expect((finalPage.body as ReservationResponse[]).map((item: ReservationResponse): string => item.id)).toEqual([last._id.toString()]);
  expect(finalPage.get("x-next-cursor")).toBeUndefined();
  const full = await request(app).get(url).set("Authorization", authorization);
  expect((full.body as ReservationResponse[]).map((item: ReservationResponse): string => item.id).sort()).toEqual([
    first._id.toString(), last._id.toString(),
  ]);
  const excess = await request(app).get(url).query({ limit: 101 }).set("Authorization", authorization);
  expect(excess.status).toBe(400);
  const invalidCursor = await request(app).get(url).query({ limit: 1, after: "invalid" }).set("Authorization", authorization);
  expect(invalidCursor.status).toBe(400);
});

test("resource pagination preserves the filter and supplies a next cursor", async (): Promise<void> => {
  const last = await ResourceModel.create({ name: "Second room", location: "Test campus", type: "ROOM", isAvailable: true });
  await ResourceModel.create({ name: "Lab", location: "Test campus", type: "LAB", isAvailable: true });
  const url: string = "/api/v1/resources";
  const page = await request(app).get(url).query({ type: "ROOM", limit: 1 });
  expect(page.status).toBe(200);
  expect(page.get("x-next-cursor")).toBe(resourceId);
  const next = await request(app).get(url).query({ type: "ROOM", limit: 1, after: resourceId });
  expect(next.status).toBe(200);
  expect(next.body as unknown).toEqual([{
    id: last._id.toString(), name: "Second room", location: "Test campus", type: "ROOM", isAvailable: true,
  }]);
  expect(next.get("x-next-cursor")).toBeUndefined();
});

test("denied requests record a server-generated correlation ID with no credentials or request data", async (): Promise<void> => {
  const captured = jest.spyOn(console, "info").mockImplementation((): void => {});
  try {
    const authorization: string = fixture.authorization(accountA);
    const result = await request(app).post(path).set("Authorization", authorization).send(payload(accountB));
    expect(result.status).toBe(403);
    const event: unknown = JSON.parse(String(captured.mock.calls[0]?.[0]));
    expect(event).toEqual({ event: "authorization_rejected", requestId: result.get("x-request-id") });
    expect(await ReservationModel.countDocuments()).toBe(0);
  } finally {
    captured.mockRestore();
  }
});

test("production request parsing rejects an oversized booking body", async (): Promise<void> => {
  const response = await request(app).post(path).set("Authorization", fixture.authorization(accountA))
    .send({ ...payload(), userId: "x".repeat(16_384) });
  expect(response.status).toBe(413);
  expect(response.body as unknown).toEqual({ code: "VALIDATION_ERROR", message: "Request body is too large." });
  expect(await ReservationModel.countDocuments()).toBe(0);
});
