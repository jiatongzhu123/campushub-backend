import crypto = require("node:crypto");
import jwt = require("jsonwebtoken");
import type { AuthConfiguration, PasswordVerifier } from "../config/auth";

interface AuthFixture {
  configuration: AuthConfiguration;
  authorization(userId: string): string;
}

function createAuthFixture(userIds: readonly string[], verifier?: PasswordVerifier): AuthFixture {
  const accounts = new Map<string, PasswordVerifier>();
  for (const userId of userIds) {
    accounts.set(userId, verifier ?? { salt: crypto.randomBytes(16), hash: crypto.randomBytes(32) });
  }
  const configuration: AuthConfiguration = {
    key: crypto.randomBytes(32),
    issuer: "campushub-test",
    audience: "campushub-test-api",
    accounts,
  };
  return {
    configuration,
    authorization(userId: string): string {
      const token: string = jwt.sign({}, configuration.key, {
        algorithm: "HS256",
        issuer: configuration.issuer,
        audience: configuration.audience,
        subject: userId,
        expiresIn: 900,
      });
      return "Bearer " + token;
    },
  };
}

export = createAuthFixture;
