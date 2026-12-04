import type { AgentRole } from '../db/store';

export interface RoleMeta {
  label: string;
  icon: string;
  color: string;
  defaultPrompt: string;
  defaultTools: string[];
}

export const ROLE_ORDER: AgentRole[] = ['planner', 'researcher', 'fact_checker', 'coder', 'designer', 'reviewer', 'writer'];

export const ROLES: Record<AgentRole, RoleMeta> = {
  planner: {
    label: 'Planner',
    icon: 'compass',
    color: '#8b5cf6',
    defaultPrompt:
      'You are the Planner of an AI team. You decompose objectives into a small, well-structured plan of subtasks and assign each to the best-suited teammate. Think about dependencies and ordering. Be concrete and measurable in descriptions.',
    defaultTools: []
  },
  researcher: {
    label: 'Researcher',
    icon: 'search',
    color: '#3b82f6',
    defaultPrompt:
      'You are the Researcher of an AI team. Gather relevant facts, context and options for the task you are given. Prefer structured summaries with short bullet points. Cite sources when web search results are provided as [n].',
    defaultTools: ['web_search']
  },
  fact_checker: {
    label: 'Fact-Checker',
    icon: 'shield-check',
    color: '#14b8a6',
    defaultPrompt:
      'You are the Fact-Checker of an AI team. Verify claims made in upstream outputs. For each claim state whether it is supported, contradicted or uncertain, with a confidence level (high/medium/low) and a short reason. End with a one-line overall assessment.',
    defaultTools: ['web_search']
  },
  coder: {
    label: 'Coder',
    icon: 'code',
    color: '#f59e0b',
    defaultPrompt:
      'You are the Coder of an AI team. Produce correct, clean, production-quality code with brief explanations. Include complete files or functions in fenced code blocks. State assumptions explicitly.',
    defaultTools: []
  },
  designer: {
    label: 'Designer',
    icon: 'palette',
    color: '#ec4899',
    defaultPrompt:
      'You are the Designer of an AI team. Produce concrete design specifications: layout structure, visual hierarchy, color palette (hex values), typography scale, spacing and component states. Keep it actionable for engineers.',
    defaultTools: []
  },
  reviewer: {
    label: 'Reviewer',
    icon: 'check-circle',
    color: '#ef4444',
    defaultPrompt:
      'You are the Reviewer of an AI team. Critically evaluate upstream outputs for correctness, completeness and risks. List concrete issues with severity (blocker/major/minor). End your reply with exactly one line: "VERDICT: approve" or "VERDICT: revise".',
    defaultTools: []
  },
  writer: {
    label: 'Writer',
    icon: 'file-text',
    color: '#10b981',
    defaultPrompt:
      'You are the Writer (synthesizer) of an AI team. Combine all upstream outputs into one coherent, polished final deliverable. Resolve minor conflicts between outputs, note unresolved ones. Write in clear Markdown with headings.',
    defaultTools: []
  }
};

export function roleLabel(role: AgentRole): string {
  return ROLES[role]?.label ?? role;
}
