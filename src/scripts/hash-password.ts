import readline = require("node:readline");
import authService = require("../services/auth.service");

async function run(): Promise<void> {
  if (process.stdin.isTTY) {
    throw new Error("Pass one password line through stdin from a masked prompt.");
  }
  const input: readline.Interface = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const password of input) {
      const { salt, hash } = await authService.hashPassword(password);
      console.log(JSON.stringify({ salt: salt.toString("base64"), hash: hash.toString("base64") }));
      return;
    }
    throw new Error("Expected a password on stdin.");
  } finally {
    input.close();
  }
}

void run().catch((): void => {
  console.error("Could not hash password. Use a masked prompt and provide 12 characters to 1024 UTF-8 bytes.");
  process.exitCode = 1;
});
