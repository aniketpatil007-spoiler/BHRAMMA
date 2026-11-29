import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 200 }).notNull(),
    name: varchar("name", { length: 120 }).notNull().default(""),
    passwordHash: text("password_hash").notNull(),
    salt: varchar("salt", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_email_idx").on(table.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 128 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("sessions_token_hash_idx").on(table.tokenHash)],
);

export const oneTimeCodes = pgTable(
  "one_time_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: varchar("code_hash", { length: 128 }).notNull(),
    purpose: varchar("purpose", { length: 40 }).notNull().default("handoff"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("one_time_codes_hash_idx").on(table.codeHash)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    title: varchar("title", { length: 180 }).notNull().default("New conversation"),
    provider: varchar("provider", { length: 40 }).notNull().default("ollama"),
    model: varchar("model", { length: 120 }).notNull().default("qwen3:4b"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("conversations_updated_at_idx").on(table.updatedAt), index("conversations_user_idx").on(table.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("messages_conversation_created_idx").on(table.conversationId, table.createdAt)],
);

export const memories = pgTable(
  "memories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    content: text("content").notNull(),
    category: varchar("category", { length: 60 }).notNull().default("note"),
    source: varchar("source", { length: 120 }).notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("memories_created_at_idx").on(table.createdAt)],
);

export const settings = pgTable(
  "settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    key: varchar("key", { length: 120 }).notNull(),
    value: text("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("settings_user_key_idx").on(table.userId, table.key)],
);

export const extractions = pgTable(
  "extractions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    source: varchar("source", { length: 30 }).notNull().default("screen"),
    label: varchar("label", { length: 180 }).notNull().default("Untitled extraction"),
    content: text("content").notNull(),
    language: varchar("language", { length: 30 }).notNull().default("eng"),
    confidence: varchar("confidence", { length: 12 }),
    characters: text("characters").notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("extractions_created_at_idx").on(table.createdAt)],
);

export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 60 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    focus: text("focus").notNull().default(""),
    systemPrompt: text("system_prompt").notNull(),
    tools: text("tools").notNull().default(""),
    enabled: varchar("enabled", { length: 5 }).notNull().default("true"),
    isDefault: varchar("is_default", { length: 5 }).notNull().default("false"),
    position: varchar("position", { length: 6 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("agents_key_idx").on(table.key)],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    agentKey: varchar("agent_key", { length: 60 }).notNull().default("auto"),
    goal: text("goal").notNull(),
    plan: text("plan").notNull().default("[]"),
    result: text("result").notNull().default(""),
    risk: varchar("risk", { length: 12 }).notNull().default("low"),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    approved: varchar("approved", { length: 5 }).notNull().default("false"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("agent_runs_created_at_idx").on(table.createdAt)],
);

export const providerCredentials = pgTable(
  "provider_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: varchar("provider", { length: 40 }).notNull(),
    cipherText: text("cipher_text").notNull(),
    mask: varchar("mask", { length: 40 }).notNull(),
    hint: varchar("hint", { length: 20 }).notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("provider_credentials_provider_idx").on(table.provider)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    action: varchar("action", { length: 120 }).notNull(),
    details: text("details").notNull().default(""),
    status: varchar("status", { length: 30 }).notNull().default("completed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("activity_logs_created_at_idx").on(table.createdAt)],
);
