"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { apiFetch } from "@/lib/client-api";

type AgentRecord = {
  id: string;
  key: string;
  name: string;
  focus: string;
  systemPrompt: string;
  tools: string;
  enabled: boolean;
  isDefault: boolean;
};

type PlanStep = { title: string; detail: string; tool: string; input?: string };

type PlanRecord = {
  id: string;
  agentKey: string;
  goal: string;
  risk: string;
  status: string;
  approved: boolean;
  result: string;
  steps: PlanStep[];
  createdAt: string;
};

type StepResult = { index: number; title: string; tool: string; status: string; detail: string };

const iconPaths: Record<string, ReactNode> = {
  agents: <><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 7V4M8 4h8M9 12v2M15 12v2M9.5 16.5h5"/></>,
  bolt: <><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/></>,
  shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  close: <><path d="m18 6-12 12M6 6l12 12"/></>,
  check: <><path d="m5 12 4 4L19 6"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3"/></>,
  play: <><path d="M7 4.5v15l13-7.5-13-7.5Z"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  spark: <><path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
};

function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name] ?? iconPaths.spark}</svg>;
}

const PERMISSION_GROUPS = [
  { risk: "safe", title: "Runs immediately", note: "Read-only or memory-scoped. Logged in activity.", tools: ["web_search", "memory_search", "memory_save", "activity_read", "document_context", "create_plan"] },
  { risk: "approval", title: "Needs your approval", note: "Touches your screen or operating system.", tools: ["screen_analysis", "launch_app"] },
  { risk: "blocked", title: "Always refused", note: "Never performed, even if a model asks.", tools: ["delete_file", "format_disk", "run_shell", "change_password", "send_payment", "modify_account", "change_security_settings"] },
];

export default function AgentsPanel({
  provider,
  model,
  documentText,
  documentName,
  activeAgentKey,
  notify,
  onUseAgent,
}: {
  provider: string;
  model: string;
  documentText?: string;
  documentName?: string;
  activeAgentKey: string;
  notify: (message: string) => void;
  onUseAgent: (key: string) => void;
}) {
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [availableTools, setAvailableTools] = useState<string[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [goal, setGoal] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [plannerNote, setPlannerNote] = useState("");
  const [runningPlanId, setRunningPlanId] = useState<string | null>(null);
  const [planResults, setPlanResults] = useState<Record<string, StepResult[]>>({});
  const [editingPrompt, setEditingPrompt] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState("");

  const refresh = useCallback(async () => {
    const [agentResult, planResult] = await Promise.allSettled([
      apiFetch("/api/agents", { cache: "no-store" }).then((response) => response.json()),
      apiFetch("/api/agent/plans", { cache: "no-store" }).then((response) => response.json()),
    ]);
    if (agentResult.status === "fulfilled") {
      const data = agentResult.value as { agents?: AgentRecord[]; availableTools?: string[] };
      setAgents(data.agents ?? []);
      setAvailableTools(data.availableTools ?? []);
    }
    if (planResult.status === "fulfilled") {
      setPlans((planResult.value as { plans?: PlanRecord[] }).plans ?? []);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function updateAgent(key: string, patch: Record<string, unknown>) {
    try {
      const response = await apiFetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, ...patch }),
      });
      const data = (await response.json()) as { agents?: AgentRecord[]; error?: string };
      if (!response.ok) throw new Error(data.error || "That agent could not be updated.");
      setAgents(data.agents ?? []);
    } catch (error) {
      notify(error instanceof Error ? error.message : "That agent could not be updated.");
    }
  }

  function toggleTool(agent: AgentRecord, tool: string) {
    const current = agent.tools.split(",").map((item) => item.trim()).filter(Boolean);
    const next = current.includes(tool) ? current.filter((item) => item !== tool) : [...current, tool];
    if (next.length === 0) {
      notify("An agent needs at least one tool grant.");
      return;
    }
    void updateAgent(agent.key, { tools: next });
  }

  async function draftPlan() {
    const text = goal.trim();
    if (!text) {
      notify("Describe the outcome you want first.");
      return;
    }
    setDrafting(true);
    setPlannerNote("");
    try {
      const response = await apiFetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          agentKey: "automation",
          provider,
          model,
          documentText,
          documentName,
          fallbackEnabled: true,
        }),
      });
      const data = (await response.json()) as { answer?: string; error?: string; planId?: string };
      if (!response.ok) throw new Error(data.error || "The plan could not be drafted.");
      setPlannerNote(data.answer ?? "");
      setGoal("");
      await refresh();
      notify(data.planId ? "Plan drafted. Review the steps, then approve to run it." : "The planner replied without saving a plan. Ask for concrete steps.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The plan could not be drafted.");
    } finally {
      setDrafting(false);
    }
  }

  async function runPlan(plan: PlanRecord) {
    setRunningPlanId(plan.id);
    try {
      if (!plan.approved) {
        const approval = await apiFetch(`/api/agent/plans/${plan.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", approved: true }),
        });
        const approvalData = (await approval.json()) as { error?: string };
        if (!approval.ok) throw new Error(approvalData.error || "This plan could not be approved.");
      }
      const response = await apiFetch(`/api/agent/plans/${plan.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "execute", documentText, documentName }),
      });
      const data = (await response.json()) as { results?: StepResult[]; status?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "This plan could not be executed.");
      setPlanResults((current) => ({ ...current, [plan.id]: data.results ?? [] }));
      await refresh();
      notify(`Plan finished (${data.status}). Approval-gated steps were reported, not run.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "This plan could not be executed.");
    } finally {
      setRunningPlanId(null);
    }
  }

  async function deletePlan(id: string) {
    try {
      const response = await apiFetch(`/api/agent/plans/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("That plan could not be deleted.");
      setPlanResults((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      await refresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "That plan could not be deleted.");
    }
  }

  return (
    <div className="page-content agents-page">
      <div className="page-kicker"><Icon name="agents" size={14}/> AGENT ROSTER & AUTOMATION</div>
      <h1 className="page-title">A team that knows its limits.</h1>
      <p className="page-subtitle">Each agent has its own instructions and an explicit set of tools it may call. BHRAMA decides when a tool is genuinely needed; anything touching your screen or system waits for your approval.</p>

      <div className="agents-toolbar">
        <div className="agents-toolbar-copy">
          <strong>{agents.filter((agent) => agent.enabled).length} of {agents.length} agents active</strong>
          <span>Default: {agents.find((agent) => agent.isDefault)?.name ?? "BHRAMA Orchestrator"} · provider {provider}</span>
        </div>
        <button className="outline-button" onClick={() => void refresh()}><Icon name="clock" size={14}/> Refresh roster</button>
      </div>

      <div className="agents-grid">
        {agents.map((agent) => {
          const granted = agent.tools.split(",").map((tool) => tool.trim()).filter(Boolean);
          return (
            <article className={`agent-card ${agent.enabled ? "" : "is-disabled"} ${activeAgentKey === agent.key ? "is-active" : ""}`} key={agent.key}>
              <div className="agent-card-head">
                <span className={`agent-avatar ${agent.key === "auto" ? "avatar-auto" : ""}`}><Icon name={agent.key === "auto" ? "spark" : "agents"} size={17}/></span>
                <div className="agent-title"><strong>{agent.name}</strong><span>{agent.focus}</span></div>
                <button className={`toggle-switch ${agent.enabled ? "on" : ""}`} role="switch" aria-checked={agent.enabled} aria-label={`Enable ${agent.name}`} onClick={() => void updateAgent(agent.key, { enabled: !agent.enabled })}><i></i></button>
              </div>

              <div className="agent-tools-label">ALLOWED TOOLS <span>{granted.length}</span></div>
              <div className="agent-tools">
                {availableTools.map((tool) => (
                  <button className={`tool-chip ${granted.includes(tool) ? "granted" : ""}`} key={tool} onClick={() => toggleTool(agent, tool)} aria-pressed={granted.includes(tool)} title={granted.includes(tool) ? "Revoke this tool" : "Grant this tool"}>
                    {granted.includes(tool) ? <Icon name="check" size={11}/> : <Icon name="close" size={11}/>}{tool}
                  </button>
                ))}
              </div>

              <div className="agent-card-actions">
                <button className="small-outline-button" onClick={() => onUseAgent(agent.key)}>{activeAgentKey === agent.key ? "In use" : "Chat with agent"} <Icon name="arrow" size={12}/></button>
                <button className={`small-outline-button ${agent.isDefault ? "is-default" : ""}`} onClick={() => void updateAgent(agent.key, { isDefault: true })}>{agent.isDefault ? "Default agent" : "Make default"}</button>
                <button className="small-outline-button" onClick={() => { setEditingPrompt(editingPrompt === agent.key ? null : agent.key); setPromptDraft(agent.systemPrompt); }}>{editingPrompt === agent.key ? "Close prompt" : "Edit prompt"}</button>
              </div>

              {editingPrompt === agent.key && (
                <div className="agent-prompt-editor">
                  <textarea value={promptDraft} onChange={(event) => setPromptDraft(event.target.value)} rows={7} aria-label={`${agent.name} system prompt`}/>
                  <div className="agent-prompt-actions">
                    <span>{promptDraft.length} characters · instructions only, never credentials</span>
                    <div>
                      <button className="outline-button" onClick={() => { setPromptDraft(agent.systemPrompt); }}>Reset</button>
                      <button className="primary-button" onClick={() => { void updateAgent(agent.key, { systemPrompt: promptDraft }); setEditingPrompt(null); notify(`${agent.name} instructions saved.`); }}>Save prompt</button>
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <div className="permission-manager">
        <div className="permission-heading"><span className="permission-icon"><Icon name="shield" size={17}/></span><div><h2>Permission manager</h2><p>Every tool call is classified before it can run, and every outcome is written to the activity log.</p></div></div>
        <div className="permission-columns">
          {PERMISSION_GROUPS.map((group) => (
            <div className={`permission-column risk-${group.risk}`} key={group.risk}>
              <div className="permission-column-head"><span className={`permission-badge badge-${group.risk}`}>{group.risk.toUpperCase()}</span><strong>{group.title}</strong></div>
              <p>{group.note}</p>
              <div className="permission-tools">{group.tools.map((tool) => <span key={tool}>{tool}</span>)}</div>
            </div>
          ))}
        </div>
        <div className="permission-footnote"><Icon name="lock" size={14}/><span>Agents cannot escalate their own permissions. A tool that is not granted to an agent is never offered to the model, and blocked actions are refused even if requested.</span></div>
      </div>

      <div className="planner">
        <div className="planner-heading"><span className="planner-icon"><Icon name="bolt" size={17}/></span><div><h2>Automation planner</h2><p>Describe an outcome. The planner drafts concrete steps; nothing runs until you approve.</p></div></div>
        <div className="planner-composer">
          <textarea value={goal} onChange={(event) => setGoal(event.target.value)} rows={3} placeholder="e.g. Research current FPGA internship requirements, save what I should learn, and open my code editor so I can start the demo." aria-label="Plan goal"/>
          <div className="planner-composer-actions">
            <span><Icon name="info" size={13}/> Plans are saved to PostgreSQL and listed below with their risk level.</span>
            <button className="primary-button" disabled={drafting || !goal.trim()} onClick={() => void draftPlan()}>{drafting ? <><span className="mini-loader"></span> Drafting…</> : <><Icon name="bolt" size={14}/> Draft plan</>}</button>
          </div>
        </div>
        {plannerNote && <div className="planner-note"><div className="planner-note-label">PLANNER</div><p>{plannerNote}</p></div>}

        {plans.length > 0 && (
          <div className="plan-list">
            {plans.map((plan) => {
              const results = planResults[plan.id];
              return (
                <article className={`plan-card risk-${plan.risk}`} key={plan.id}>
                  <div className="plan-card-head">
                    <span className={`risk-badge risk-badge-${plan.risk}`}>{plan.risk.toUpperCase()} RISK</span>
                    <strong>{plan.goal}</strong>
                    <span className={`plan-status status-${plan.status}`}>{plan.status.replace(/_/g, " ")}</span>
                    <button className="icon-button subtle" title="Delete plan" onClick={() => void deletePlan(plan.id)}><Icon name="trash" size={14}/></button>
                  </div>
                  <ol className="plan-steps">
                    {plan.steps.map((step, index) => {
                      const result = results?.find((item) => item.index === index);
                      return (
                        <li key={`${step.title}-${index}`}>
                          <span className="plan-step-index">{index + 1}</span>
                          <div className="plan-step-copy">
                            <strong>{step.title}</strong>
                            {step.detail && <span>{step.detail}</span>}
                            {result && <em className={`step-result result-${result.status}`}>{result.status.replace(/_/g, " ")} — {result.detail}</em>}
                          </div>
                          <span className={`plan-step-tool tool-${step.tool}`}>{step.tool}</span>
                        </li>
                      );
                    })}
                  </ol>
                  <div className="plan-card-actions">
                    <span className="plan-agent">{plan.agentKey} agent · {plan.steps.length} steps</span>
                    <button className="primary-button" disabled={runningPlanId === plan.id || plan.status === "completed"} onClick={() => void runPlan(plan)}>
                      {runningPlanId === plan.id ? <><span className="mini-loader"></span> Running…</> : <><Icon name="play" size={13}/>{plan.approved ? "Run approved plan" : "Approve & run"}</>}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {plans.length === 0 && <div className="empty-state-card"><div className="empty-orbit"><Icon name="bolt" size={22}/></div><strong>No plans yet</strong><span>Draft one above. Approval-gated steps such as screen analysis and app handoffs will be reported for you to action, never run silently.</span></div>}
      </div>
    </div>
  );
}
