import type { ToolSpec } from "@/lib/provider-types";

/**
 * Tools BHRAMA's agents may call. Each tool has an explicit risk class so the
 * permission manager can decide what runs immediately, what needs approval,
 * and what is always refused.
 */
export const AGENT_TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the live web with Tavily for current facts, news, tools, internships, datasheets or prices. Use only when the answer may have changed since training.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "A precise search query" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_search",
      description: "Search the user's saved BHRAMA memories for prior project context, preferences or notes.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "What to look for in memory" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_save",
      description: "Save a durable fact, preference or project detail the user asked BHRAMA to remember.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "The fact to remember, written plainly" },
          category: { type: "string", enum: ["note", "project", "preference", "study", "idea"] },
        },
        required: ["content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "activity_read",
      description: "Read BHRAMA's recent activity log to answer questions about what was done earlier.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "document_context",
      description: "Confirm and summarize the document or extracted text the user attached for this turn. Do not invent file contents.",
      parameters: {
        type: "object",
        properties: { question: { type: "string", description: "What to look for in the attached text" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_plan",
      description: "Propose a multi-step action plan for a task that needs several actions or computer steps. The user must approve it before anything runs.",
      parameters: {
        type: "object",
        properties: {
          goal: { type: "string", description: "The outcome the user wants" },
          steps: { type: "string", description: "JSON array of 2-6 objects: {\"title\":string,\"detail\":string,\"tool\":\"web_search|memory_search|memory_save|document_context|screen_analysis|launch_app|manual\"}" },
        },
        required: ["goal", "steps"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "screen_analysis",
      description: "Ask the user for permission to capture and analyze their screen. This never runs automatically; it produces an approval request the user must accept in the browser.",
      parameters: {
        type: "object",
        properties: { reason: { type: "string", description: "Why the screen is needed" } },
        required: ["reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "launch_app",
      description: "Request an allowlisted handoff to open a local app (browser, VS Code, calculator, notepad, file explorer). Requires explicit user approval.",
      parameters: {
        type: "object",
        properties: {
          app: { type: "string", enum: ["chrome", "vscode", "calculator", "notepad", "explorer"] },
          reason: { type: "string", description: "Why this app should open" },
        },
        required: ["app", "reason"],
      },
    },
  },
];

export const TOOL_NAMES = AGENT_TOOLS.map((tool) => tool.function.name);

export type RiskLevel = "safe" | "approval" | "blocked";

export type RiskDecision = { risk: RiskLevel; reason: string };

const ALWAYS_BLOCKED = new Set([
  "delete_file", "remove_directory", "format_disk", "run_shell", "execute_command",
  "change_password", "send_payment", "transfer_money", "modify_account",
  "change_security_settings", "install_driver", "edit_registry", "disable_antivirus",
]);

const NEEDS_APPROVAL = new Set(["screen_analysis", "launch_app"]);

/** Permission manager: classify a requested tool call before it can run. */
export function classifyToolCall(name: string, args: Record<string, unknown>): RiskDecision {
  if (name === "manual" || name === "manual_step") {
    return { risk: "safe", reason: "The user performs this step themselves; BHRAMA runs nothing." };
  }
  if (ALWAYS_BLOCKED.has(name)) {
    return { risk: "blocked", reason: "Destructive or sensitive computer actions are never performed by BHRAMA." };
  }
  if (NEEDS_APPROVAL.has(name)) {
    if (name === "launch_app") {
      const allowlisted = ["chrome", "vscode", "calculator", "notepad", "explorer"];
      const app = typeof args.app === "string" ? args.app : "";
      if (!allowlisted.includes(app)) return { risk: "blocked", reason: "Only allowlisted apps can be requested." };
    }
    return { risk: "approval", reason: "This action touches your screen or operating system, so it needs your explicit approval." };
  }
  if (!TOOL_NAMES.includes(name)) {
    return { risk: "blocked", reason: "That tool is not part of BHRAMA's allowlist." };
  }
  return { risk: "safe", reason: "Read-only or memory-scoped tool; safe to run." };
}

export function toolSpecsFor(enabledTools: string[]): ToolSpec[] {
  const allowed = new Set(enabledTools.map((tool) => tool.trim()).filter(Boolean));
  if (allowed.size === 0) return AGENT_TOOLS;
  return AGENT_TOOLS.filter((tool) => allowed.has(tool.function.name));
}
