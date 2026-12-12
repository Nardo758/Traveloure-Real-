/**
 * Dev-only local staff account. Creates qa-owner@traveloure-qa.test (default) or
 * qa-platform-admin@traveloure-qa.test (--role platform_admin) with the SAME scrypt hashing and
 * users insert shape as email sign-up.
 *
 * Refuses on any deployed/production environment and unless DATABASE_URL points at loopback.
 * Writes the generated credentials only to an untracked, git-ignored file. It never prints the
 * password and never prints DATABASE_URL.
 *
 *   npm run dev:create-owner
 *   npm run dev:create-owner -- --role platform_admin
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function refuse(message: string): never {
  console.error(`[dev:create-owner] refuse: ${message}`);
  process.exit(1);
}

if (process.env.NODE_ENV === "production") refuse("NODE_ENV=production");
if ((process.env.ENVIRONMENT ?? "").toUpperCase() === "PROD") refuse("ENVIRONMENT=PROD");
if ("REPLIT_DEPLOYMENT" in process.env) refuse("REPLIT_DEPLOYMENT is set");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) refuse("DATABASE_URL is not set");
let dbHost: string;
try {
  dbHost = new URL(databaseUrl).hostname.toLowerCase();
} catch {
  refuse("DATABASE_URL is not a valid URL");
}
if (!["localhost", "127.0.0.1", "::1"].includes(dbHost)) refuse("DATABASE_URL host is not loopback");

const roleIndex = process.argv.indexOf("--role");
const roleArg = roleIndex >= 0 ? process.argv[roleIndex + 1] : "owner";
if (roleArg !== "owner" && roleArg !== "platform_admin") refuse("--role must be owner or platform_admin");
const role = roleArg as "owner" | "platform_admin";
const isPlatform = role === "platform_admin";
const email = isPlatform ? "qa-platform-admin@traveloure-qa.test" : "qa-owner@traveloure-qa.test";
const credentialsPath = path.resolve(
  isPlatform
    ? "deepseek-rebuild-pack/local-platform-admin-login.txt"
    : "deepseek-rebuild-pack/local-owner-login.txt",
);

const { hashPassword } = await import("../../server/replit_integrations/auth/emailAuth");
const { db } = await import("../../server/db");
const { users } = await import("@shared/models/auth");
const { eq } = await import("drizzle-orm");

const [existing] = await db
  .select({ id: users.id, role: users.role })
  .from(users)
  .where(eq(users.email, email))
  .limit(1);

if (existing) {
  console.log(`[dev:create-owner] ${email} already exists; nothing changed.`);
  process.exit(0);
}

const password = crypto.randomBytes(24).toString("base64url");
const hashedPassword = await hashPassword(password);

await db.insert(users).values({
  email,
  password: hashedPassword,
  firstName: "QA",
  lastName: isPlatform ? "Platform Admin" : "Owner",
  role,
  authProvider: "email",
  emailVerified: new Date(),
  isTest: true,
});

fs.mkdirSync(path.dirname(credentialsPath), { recursive: true });
fs.writeFileSync(credentialsPath, `email=${email}\npassword=${password}\n`, { encoding: "utf8", mode: 0o600 });
console.log(`[dev:create-owner] created ${email}; credentials written to ${credentialsPath}`);
process.exit(0);
