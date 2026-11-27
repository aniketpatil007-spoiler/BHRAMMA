import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { providerCredentials } from "@/db/schema";
import type { ProviderId } from "@/lib/assistant-prompt";

/**
 * Server-side credential vault.
 *
 * Provider keys may arrive via environment variables or be pasted into Settings.
 * Environment variables are lost whenever a sandbox is rebuilt, so keys pasted in
 * the UI are stored in PostgreSQL, encrypted with AES-256-GCM. The encryption key
 * is derived from the server's own database URL, so ciphertext is useless outside
 * this deployment. Plaintext keys are never returned to the browser, never logged
 * and never written to the activity log — only a masked form is exposed.
 */

const SALT = "bhrama.credentials.v1";

function encryptionKey(): Buffer | null {
  const source = process.env.DATABASE_URL;
  if (!source) return null;
  try {
    return scryptSync(source, SALT, 32);
  } catch {
    return null;
  }
}

export function encryptSecret(plain: string): string | null {
  const key = encryptionKey();
  if (!key) return null;
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
  } catch {
    return null;
  }
}

export function decryptSecret(payload: string): string | null {
  const key = encryptionKey();
  if (!key) return null;
  const [ivHex, tagHex, dataHex] = payload.split(":");
  if (!ivHex || !tagHex || !dataHex) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** sk-****abcd — safe to show in the UI. */
export function maskKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 8) return "****";
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

function envKey(provider: ProviderId): string | undefined {
  if (provider === "openrouter") return process.env.OPENROUTER_API_KEY;
  if (provider === "openai") return process.env.OPENAI_API_KEY;
  if (provider === "gemini") return process.env.GEMINI_API_KEY;
  if (provider === "groq") return process.env.GROQ_API_KEY;
  return undefined;
}

export type CredentialStatus = {
  provider: ProviderId;
  configured: boolean;
  masked: string | null;
  origin: "environment" | "vault" | null;
};

/**
 * Resolves a provider key. Environment variables win, the encrypted vault is the
 * durable fallback. Returns null when the provider has no usable key.
 */
export async function resolveProviderKey(provider: ProviderId): Promise<{ key: string; origin: "environment" | "vault" } | null> {
  const fromEnv = envKey(provider)?.trim();
  if (fromEnv) return { key: fromEnv, origin: "environment" };

  try {
    const [row] = await db
      .select({ cipherText: providerCredentials.cipherText })
      .from(providerCredentials)
      .where(eq(providerCredentials.provider, provider))
      .limit(1);
    if (!row) return null;
    const decrypted = decryptSecret(row.cipherText);
    return decrypted?.trim() ? { key: decrypted.trim(), origin: "vault" } : null;
  } catch {
    return null;
  }
}

export async function credentialStatuses(providers: ProviderId[]): Promise<CredentialStatus[]> {
  return Promise.all(
    providers.map(async (provider) => {
      const resolved = await resolveProviderKey(provider);
      return {
        provider,
        configured: Boolean(resolved),
        masked: resolved ? maskKey(resolved.key) : null,
        origin: resolved?.origin ?? null,
      };
    }),
  );
}

export async function saveCredential(provider: ProviderId, key: string): Promise<{ ok: boolean; masked: string; error?: string }> {
  const cipherText = encryptSecret(key.trim());
  if (!cipherText) return { ok: false, masked: "", error: "The server could not encrypt this key. Check DATABASE_URL." };
  const masked = maskKey(key);
  await db
    .insert(providerCredentials)
    .values({ provider, cipherText, mask: masked })
    .onConflictDoUpdate({
      target: providerCredentials.provider,
      set: { cipherText, mask: masked, updatedAt: new Date() },
    });
  return { ok: true, masked };
}

export async function clearCredential(provider: ProviderId) {
  await db.delete(providerCredentials).where(eq(providerCredentials.provider, provider));
}
