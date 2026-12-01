import crypto = require("node:crypto");
import jwt = require("jsonwebtoken");
import authConfig = require("../config/auth");
import type { AuthConfiguration, PasswordVerifier } from "../config/auth";
import type { AuthSession } from "../../shared/types/api";

type LoginResult =
  | { kind: "denied" }
  | { kind: "busy" }
  | { kind: "authenticated"; session: AuthSession };

export interface AuthService {
  authenticate(userId: string, password: string): Promise<LoginResult>;
  verifyToken(token: string): string | null;
}

const tokenLifetime: number = 15 * 60;
const signingAlgorithm: jwt.Algorithm = "HS256";

function isPasswordInput(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= 1024;
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject): void => {
    crypto.scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error: Error | null, key: Buffer): void => {
        if (error) {
          reject(error);
        } else {
          resolve(key);
        }
      });
  });
}

async function hashPassword(password: string): Promise<PasswordVerifier> {
  if (!isPasswordInput(password) || password.length < 12) {
    throw new Error("Use a password of at least 12 characters and at most 1024 UTF-8 bytes.");
  }
  const salt: Buffer = crypto.randomBytes(16);
  return { salt, hash: await deriveKey(password, salt) };
}

function createAuthService(configuration: AuthConfiguration): AuthService {
  const { key, issuer, audience, accounts } = configuration;
  if (accounts.size === 0) {
    throw new Error("At least one authentication account must be configured.");
  }
  const dummy: PasswordVerifier = { salt: crypto.randomBytes(16), hash: crypto.randomBytes(32) };
  let activeChecks: number = 0;

  async function authenticate(userId: string, password: string): Promise<LoginResult> {
    if (activeChecks >= 4) {
      return { kind: "busy" };
    }
    activeChecks++;
    try {
      const account: PasswordVerifier | undefined = accounts.get(userId);
      const verifier: PasswordVerifier = account ?? dummy;
      const derived: Buffer = await deriveKey(password, verifier.salt);
      const matches: boolean = crypto.timingSafeEqual(derived, verifier.hash);
      if (!matches || account === undefined) {
        return { kind: "denied" };
      }
      const accessToken: string = jwt.sign({}, key, {
        algorithm: signingAlgorithm,
        issuer,
        audience,
        subject: userId,
        expiresIn: tokenLifetime,
      });
      return { kind: "authenticated", session: { userId, accessToken, expiresIn: tokenLifetime } };
    } finally {
      activeChecks--;
    }
  }

  function verifyToken(token: string): string | null {
    const now: number = Math.floor(Date.now() / 1000);
    try {
      const claims: string | jwt.JwtPayload = jwt.verify(token, key, {
        algorithms: [signingAlgorithm],
        issuer,
        audience,
        maxAge: tokenLifetime,
        clockTimestamp: now,
      });
      if (typeof claims === "string" || !authConfig.isUserId(claims.sub) ||
          typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) ||
          typeof claims.iat !== "number" || !Number.isSafeInteger(claims.iat) ||
          claims.iat > now || claims.exp <= claims.iat || claims.exp - claims.iat > tokenLifetime ||
          (claims.nbf !== undefined && !Number.isSafeInteger(claims.nbf)) ||
          !accounts.has(claims.sub)) {
        return null;
      }
      return claims.sub;
    } catch {
      return null;
    }
  }

  return { authenticate, verifyToken };
}

export = { createAuthService, hashPassword, isPasswordInput };
