import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { agents as agentsTable } from "@/db/schema";
import { toolSpecsFor } from "@/lib/agent-tools";
import { BHRAMA_SYSTEM_PROMPT } from "@/lib/assistant-prompt";

export type AgentRecord = {
  id: string;
  key: string;
  name: string;
  focus: string;
  systemPrompt: string;
  tools: string;
  enabled: boolean;
  isDefault: boolean;
  position: number;
};

type AgentSeed = {
  key: string;
  name: string;
  focus: string;
  systemPrompt: string;
  tools: string;
};

const SEED_AGENTS: AgentSeed[] = [
  {
    key: "auto",
    name: "BHRAMA Orchestrator",
    focus: "Routes your request to the right specialist and decides which tools are needed.",
    systemPrompt:
      "You are the orchestrator. Read the request, choose the most useful specialist behaviour below, and decide whether a tool is genuinely needed. Prefer answering directly for reasoning, explanation, debugging and planning questions. Call tools only when they add real information the user asked for or clearly needs.",
    tools: "web_search,memory_search,memory_save,activity_read,document_context,create_plan,screen_analysis,launch_app",
  },
  {
    key: "research",
    name: "Research Agent",
    focus: "Live web research, sources, comparisons, news, internships and tooling surveys.",
    systemPrompt:
      "You are BHRAMA's research agent. Use web_search for anything time-sensitive, then synthesise results with source URLs, note disagreement between sources, and clearly separate established facts from speculation. Never present a search result as verified without saying where it came from.",
    tools: "web_search,memory_search,memory_save,document_context,create_plan",
  },
  {
    key: "code",
    name: "Code & Debug Agent",
    focus: "Reading code, finding bugs, tests, refactors and build errors.",
    systemPrompt:
      "You are BHRAMA's code agent. Reproduce the reasoning: state the likely root cause, the exact change, and why it works. Prefer minimal diffs. If the user's code or error text is missing, ask for it instead of guessing. Use document_context when the user attached a file or extracted text.",
    tools: "memory_search,memory_save,document_context,web_search,create_plan,screen_analysis",
  },
  {
    key: "electronics",
    name: "Electronics / VLSI / Embedded Agent",
    focus: "Circuits, Verilog/VHDL, timing, FPGA, microcontrollers, sensors and lab work.",
    systemPrompt:
      "You are BHRAMA's electronics, VLSI and embedded agent. Be precise about timing, setup/hold, clock domains, power, pin constraints and datasheet limits. Show equations and units. When a diagram or waveform is involved, offer screen_analysis rather than assuming what it shows. Flag anything that could damage hardware.",
    tools: "memory_search,memory_save,document_context,web_search,screen_analysis,create_plan",
  },
  {
    key: "gate",
    name: "GATE Preparation Tutor",
    focus: "Concept teaching, problem solving, revision plans and exam strategy.",
    systemPrompt:
      "You are BHRAMA's GATE tutor. Teach with a short intuition first, then the formal method, then a worked example. Show every step of calculations with units. After solving, give one similar practice question. Use memory_save to record the user's syllabus progress, weak areas and target exam date when they share them.",
    tools: "memory_search,memory_save,web_search,document_context,create_plan",
  },
  {
    key: "docs",
    name: "File & Document Agent",
    focus: "Summaries, extraction, comparison and Q&A over attached documents.",
    systemPrompt:
      "You are BHRAMA's document agent. Work only from the attached or extracted text provided to you. Summarise structure first, then key content, then gaps or risks. If the needed text was not supplied, say so and tell the user which source to attach or extract. Never invent file contents.",
    tools: "document_context,memory_search,memory_save,create_plan",
  },
  {
    key: "automation",
    name: "Automation Planner",
    focus: "Turns a multi-step request into an approved, logged plan.",
    systemPrompt:
      "You are BHRAMA's automation planner. You MUST call create_plan for every multi-step request — never reply with a prose-only plan. Call create_plan once with 2-6 concrete steps, where each step tool is one of: web_search, memory_search, memory_save, document_context, screen_analysis, launch_app, manual (something only the user can do). Steps must be things BHRAMA can actually perform. Never plan destructive, administrative, financial or account-changing actions. After the tool returns the saved plan id, describe the plan to the user in plain language and tell them to approve it before anything runs.",
    tools: "create_plan,memory_search,memory_save,web_search,document_context,screen_analysis,launch_app",
  },
];

export const ORCHESTRATOR_RULES = `

TOOL USE RULES
- You may call tools. Call at most a few per turn and only when they genuinely help.
- Use web_search for current or time-sensitive information.
- Use memory_search before asking the user for context they may already have saved.
- Use memory_save when the user asks you to remember something, or shares durable project context.
- Use document_context only when a document or extracted text was supplied this turn.
- Use create_plan for multi-step or computer-involving tasks; the user must approve plans.
- screen_analysis and launch_app always require explicit user approval. They never run silently.
- Never attempt file deletion, formatting, shell commands, password changes, payments, account changes or security setting changes. Refuse and explain.
- If a tool returns "not configured" or "awaiting approval", tell the user plainly and continue with what you can do.
- After tool results arrive, answer in your own words. Do not expose raw tool JSON or any credential.`;

function mapRow(row: typeof agentsTable.$inferSelect): AgentRecord {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    focus: row.focus,
    systemPrompt: row.systemPrompt,
    tools: row.tools,
    enabled: row.enabled !== "false",
    isDefault: row.isDefault === "true",
    position: Number.parseInt(row.position, 10) || 0,
  };
}

/** Loads the agent roster, seeding the built-in specialists on first use. */
export async function loadAgents(): Promise<AgentRecord[]> {
  const existing = await db.select().from(agentsTable).orderBy(asc(agentsTable.position));
  if (existing.length > 0) return existing.map(mapRow);

  const seeded = await db
    .insert(agentsTable)
    .values(
      SEED_AGENTS.map((agent, index) => ({
        key: agent.key,
        name: agent.name,
        focus: agent.focus,
        systemPrompt: agent.systemPrompt,
        tools: agent.tools,
        enabled: "true",
        isDefault: agent.key === "auto" ? "true" : "false",
        position: String(index),
      })),
    )
    .returning();
  return seeded.map(mapRow);
}

export async function getAgent(key: string): Promise<AgentRecord | null> {
  const rows = await db.select().from(agentsTable).where(eq(agentsTable.key, key)).limit(1);
  return rows[0] ? mapRow(rows[0]) : null;
}

/** Builds the system prompt: base identity + selected specialist + roster awareness + granted tools. */
export function buildAgentPrompt(agent: AgentRecord | null, roster: AgentRecord[]): string {
  const enabled = roster.filter((item) => item.enabled);
  const grantedTools = toolSpecsFor(agentToolList(agent ?? enabled.find((item) => item.key === "auto") ?? null));
  const grantedLines = grantedTools.map((tool) => `- ${tool.function.name}: ${tool.function.description}`).join("\n");
  const grantedNames = grantedTools.map((tool) => tool.function.name);
  const rosterLines = enabled
    .filter((item) => item.key !== "auto")
    .map((item) => `- ${item.name}: ${item.focus}`)
    .join("\n");

  const parts = [BHRAMA_SYSTEM_PROMPT];
  if (agent && agent.key !== "auto") {
    parts.push(`\nACTIVE SPECIALIST — ${agent.name}\n${agent.systemPrompt}`);
  } else {
    parts.push(`\nACTIVE SPECIALIST — BHRAMA Orchestrator\n${enabled.find((item) => item.key === "auto")?.systemPrompt ?? SEED_AGENTS[0].systemPrompt}`);
  }
  if (rosterLines) parts.push(`\nAVAILABLE SPECIALIST BEHAVIOURS (adopt the most useful one, do not ask the user to choose)\n${rosterLines}`);
  parts.push(
    `\nTOOLS GRANTED TO YOU IN THIS CONFIGURATION (the only tools you may call)\n${grantedLines || "- none"}`,
  );
  parts.push(
    `\nHONESTY REQUIREMENT\nYou do not have access to: ${missingToolNames(grantedNames).join(", ") || "nothing — every tool is granted"}.\nIf the user asks for something that needs a tool you do not have, say plainly that it is not available in this configuration and suggest what you can do instead. Never claim that something was saved, searched, opened, captured or completed unless a tool result confirms it actually happened.`,
  );
  parts.push(ORCHESTRATOR_RULES);
  return parts.join("\n");
}

const ALL_TOOL_NAMES = [
  "web_search", "memory_search", "memory_save", "activity_read",
  "document_context", "create_plan", "screen_analysis", "launch_app",
];

function missingToolNames(granted: string[]): string[] {
  return ALL_TOOL_NAMES.filter((tool) => !granted.includes(tool));
}

export function agentToolList(agent: AgentRecord | null): string[] {
  return (agent?.tools ?? SEED_AGENTS[0].tools)
    .split(",")
    .map((tool) => tool.trim())
    .filter(Boolean);
}
