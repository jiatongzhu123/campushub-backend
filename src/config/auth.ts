export interface PasswordVerifier {
  salt: Buffer;
  hash: Buffer;
}

export interface AuthConfiguration {
  key: Buffer;
  issuer: string;
  audience: string;
  accounts: ReadonlyMap<string, PasswordVerifier>;
}

function isUserId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 &&
    value !== "." && value !== ".." && /^[A-Za-z0-9._@-]+$/.test(value);
}

function decodeBase64(value: unknown, length: number): Buffer | undefined {
  if (typeof value !== "string" || value.length !== Math.ceil(length / 3) * 4) {
    return undefined;
  }
  const bytes: Buffer = Buffer.from(value, "base64");
  return bytes.length === length && bytes.toString("base64") === value ? bytes : undefined;
}

function configurationError(name: string): Error {
  return new Error("Missing or invalid authentication configuration in " + name + ".");
}

function readAccounts(raw: string | undefined): ReadonlyMap<string, PasswordVerifier> {
  let entries: unknown;
  try {
    entries = JSON.parse(raw ?? "");
  } catch {
    throw configurationError("CAMPUSHUB_AUTH_USERS");
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw configurationError("CAMPUSHUB_AUTH_USERS");
  }
  const accounts = new Map<string, PasswordVerifier>();
  for (const entry of entries as unknown[]) {
    if (typeof entry !== "object" || entry === null || Object.keys(entry).length !== 3 ||
        !("userId" in entry) || !("salt" in entry) || !("hash" in entry)) {
      throw configurationError("CAMPUSHUB_AUTH_USERS");
    }
    const { userId } = entry;
    const salt: Buffer | undefined = decodeBase64(entry.salt, 16);
    const hash: Buffer | undefined = decodeBase64(entry.hash, 32);
    if (!isUserId(userId) || salt === undefined || hash === undefined || accounts.has(userId)) {
      throw configurationError("CAMPUSHUB_AUTH_USERS");
    }
    accounts.set(userId, { salt, hash });
  }
  return accounts;
}

function readAuthConfiguration(environment: NodeJS.ProcessEnv): AuthConfiguration {
  const key: Buffer | undefined = decodeBase64(environment.CAMPUSHUB_JWT_KEY, 32);
  const issuer: string | undefined = environment.CAMPUSHUB_JWT_ISSUER?.trim();
  const audience: string | undefined = environment.CAMPUSHUB_JWT_AUDIENCE?.trim();
  if (key === undefined) {
    throw configurationError("CAMPUSHUB_JWT_KEY");
  }
  if (!issuer || issuer.length > 128) {
    throw configurationError("CAMPUSHUB_JWT_ISSUER");
  }
  if (!audience || audience.length > 128) {
    throw configurationError("CAMPUSHUB_JWT_AUDIENCE");
  }
  return { key, issuer, audience, accounts: readAccounts(environment.CAMPUSHUB_AUTH_USERS) };
}

export = { isUserId, readAuthConfiguration };
