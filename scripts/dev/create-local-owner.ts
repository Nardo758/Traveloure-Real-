/**
 * Dev-only local owner account. Creates qa-owner@traveloure-qa.test with the SAME scrypt hashing
 * and users insert shape as email sign-up, but with role "owner" so the owner-only market-builder
 * screens can be exercised locally.
 *
 * Refuses on any deployed/production environment. Writes the generated credentials only to the
 * untracked, git-ignored deepseek-rebuild-pack/local-owner-login.txt. It never prints the password.
 *
 *   npm run dev:create-owner
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const EMAIL = "qa-owner@traveloure-qa.test";
const CREDENTIALS_PATH = path.resolve("deepseek-rebuild-pack/local-owner-login.txt");

function refuse(message: string): never {
  console.error(`[dev:create-owner] refuse: ${message}`);
  process.exit(1);
}

if (process.env.NODE_ENV === "production") refuse("NODE_ENV=production");
if ((process.env.ENVIRONMENT ?? "").toUpperCase() === "PROD") refuse("ENVIRONMENT=PROD");
if ("REPLIT_DEPLOYMENT" in process.env) refuse("REPLIT_DEPLOYMENT is set");

const { hashPassword } = await import("../../server/replit_integrations/auth/emailAuth");
const { db } = await import("../../server/db");
const { users } = await import("@shared/models/auth");
const { eq } = await import("drizzle-orm");

const [existing] = await db
  .select({ id: users.id, role: users.role })
  .from(users)
  .where(eq(users.email, EMAIL))
  .limit(1);

if (existing) {
  console.log(`[dev:create-owner] ${EMAIL} already exists; nothing changed.`);
  process.exit(0);
}

const password = crypto.randomBytes(24).toString("base64url");
const hashedPassword = await hashPassword(password);

await db.insert(users).values({
  email: EMAIL,
  password: hashedPassword,
  firstName: "QA",
  lastName: "Owner",
  role: "owner",
  authProvider: "email",
  emailVerified: new Date(),
  isTest: true,
});

fs.mkdirSync(path.dirname(CREDENTIALS_PATH), { recursive: true });
fs.writeFileSync(CREDENTIALS_PATH, `email=${EMAIL}\npassword=${password}\n`, { encoding: "utf8", mode: 0o600 });
console.log(`[dev:create-owner] created ${EMAIL}; credentials written to ${CREDENTIALS_PATH}`);
process.exit(0);
