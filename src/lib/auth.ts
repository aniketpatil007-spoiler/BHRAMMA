import { createHash, randomBytes, scryptSync } from "node:crypto";
import { eq, and, gte, or, isNull, sql, type Column } from "drizzle-orm";
import { db } from "@/db";
import { oneTimeCodes, sessions, users } from "@/db/schema";

export type AuthUser = { id: string; email: string; name: string };

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const HANDOFF_TTL_MS = 90 * 1000; // 90 seconds

function sha256hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function parseJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const parts = jwt.split(".");
    if (parts.length !== 3) return null;
    const json = Buffer.from(parts[1], "base64url").toString("utf-8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function hashPassword(password: string, salt: string) {
  return scryptSync(password, salt, 64).toString("hex");
}

export function verifyPassword(password: string, salt: string, expectedHash: string) {
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && createHash("sha256").update(actual).digest("hex") === createHash("sha256").update(expected).digest("hex") ? actual.equals(expected) : false;
}

export function isValidEmail(email: string) {
  return /^[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,40}$/.test(email);
}

export function publicUser(row: { id: string; email: string; name: string }): AuthUser {
  return { id: row.id, email: row.email, name: row.name };
}

export async function createUser(name: string, email: string, password: string): Promise<{ user: AuthUser; token: string } | { error: string }> {
  const normalized = email.trim().toLowerCase();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, normalized)).limit(1);
  if (existing.length > 0) return { error: "An account with this email already exists. Sign in instead." };
  const salt = randomBytes(16).toString("hex");
  const [row] = await db
    .insert(users)
    .values({ email: normalized, name: name.trim().slice(0, 120), salt, passwordHash: hashPassword(password, salt) })
    .returning();
  const token = await createSessionFor(row.id);
  return { user: publicUser(row), token };
}

export async function loginUser(email: string, password: string): Promise<{ user: AuthUser; token: string } | { error: string }> {
  const normalized = email.trim().toLowerCase();
  const [row] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (!row) return { error: "No account exists for that email. Create one first." };
  if (!verifyPassword(password, row.salt, row.passwordHash)) return { error: "Incorrect password. Please try again." };
  const token = await createSessionFor(row.id);
  return { user: publicUser(row), token };
}

async function createSessionFor(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await db.insert(sessions).values({
    userId,
    tokenHash: sha256hex(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return token;
}

export async function syncFirebaseUser(email: string, name: string = "", _firebaseUid?: string): Promise<{ user: AuthUser; token: string }> {
  const normalized = email.trim().toLowerCase();
  let [row] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (!row) {
    const salt = randomBytes(16).toString("hex");
    const dummyPassword = randomBytes(32).toString("hex");
    const [created] = await db
      .insert(users)
      .values({
        email: normalized,
        name: (name || normalized.split("@")[0] || "User").slice(0, 120),
        salt,
        passwordHash: hashPassword(dummyPassword, salt),
      })
      .returning();
    row = created;
  }
  const token = await createSessionFor(row.id);
  return { user: publicUser(row), token };
}

export async function destroySession(token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256hex(token)));
}

export async function authUserFromRequest(request: Request): Promise<AuthUser | null> {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length < 32) return null;
  try {
    const [row] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, sha256hex(token)))
      .limit(1);
    if (row && row.expiresAt.getTime() >= Date.now()) {
      return publicUser(row);
    }

    // Support Firebase ID tokens transparently
    if (token.includes(".")) {
      const decoded = parseJwtPayload(token);
      if (decoded && typeof decoded.email === "string" && (!decoded.exp || Number(decoded.exp) * 1000 > Date.now())) {
        const syncRes = await syncFirebaseUser(
          decoded.email,
          String(decoded.name || decoded.display_name || ""),
          String(decoded.user_id || decoded.sub || ""),
        );
        return syncRes.user;
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Scope helper: signed-in users see their own rows plus legacy/anonymous rows
 * (user_id IS NULL) so existing local data stays visible after signing in.
 */
export function userScope(column: Column, user: AuthUser | null) {
  if (!user) return undefined;
  return or(and(eq(column, user.id)), isNull(column));
}

export async function createHandoffCode(userId: string): Promise<string> {
  const code = randomBytes(12).toString("hex");
  await db.insert(oneTimeCodes).values({
    userId,
    codeHash: sha256hex(code),
    purpose: "handoff",
    expiresAt: new Date(Date.now() + HANDOFF_TTL_MS),
  });
  return code;
}

export async function exchangeHandoffCode(code: string): Promise<{ user: AuthUser; token: string } | { error: string }> {
  const trimmed = code.trim();
  if (!/^[a-f0-9]{24}$/i.test(trimmed)) return { error: "That sign-in code is not valid." };
  const [row] = await db.select().from(oneTimeCodes).where(eq(oneTimeCodes.codeHash, sha256hex(trimmed))).limit(1);
  if (!row) return { error: "That sign-in code is not valid." };
  // The used_at IS NULL condition makes the update itself the single-use lock,
  // so two simultaneous exchanges cannot both succeed.
  const [used] = await db
    .update(oneTimeCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(oneTimeCodes.id, row.id),
        sql`${oneTimeCodes.usedAt} IS NULL`,
        gte(oneTimeCodes.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!used) return { error: "That sign-in code has expired or was already used. Try again from the extension." };
  const [userRow] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
  if (!userRow) return { error: "The account for this code no longer exists." };
  const token = await createSessionFor(userRow.id);
  return { user: publicUser(userRow), token };
}
