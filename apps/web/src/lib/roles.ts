import type { AgentRole, RoleMeta } from './types';

/** Client-side copy of role metadata (labels, colors, default prompts). */
export const ROLES_CLIENT: Record<AgentRole, RoleMeta> = {
  planner: {
    label: 'Planner',
    icon: 'compass',
    color: '#8b5cf6',
    defaultPrompt: 'You are the Planner of an AI team. Decompose objectives into a plan of subtasks assigned to teammates.',
    defaultTools: []
  },
  researcher: {
    label: 'Researcher',
    icon: 'search',
    color: '#3b82f6',
    defaultPrompt: 'You are the Researcher of an AI team. Gather facts, context and options with structured summaries.',
    defaultTools: ['web_search']
  },
  fact_checker: {
    label: 'Fact-Checker',
    icon: 'shield-check',
    color: '#14b8a6',
    defaultPrompt: 'You are the Fact-Checker of an AI team. Verify claims with confidence levels.',
    defaultTools: ['web_search']
  },
  coder: {
    label: 'Coder',
    icon: 'code',
    color: '#f59e0b',
    defaultPrompt: 'You are the Coder of an AI team. Produce correct, clean, production-quality code.',
    defaultTools: []
  },
  designer: {
    label: 'Designer',
    icon: 'palette',
    color: '#ec4899',
    defaultPrompt: 'You are the Designer of an AI team. Produce concrete design specifications.',
    defaultTools: []
  },
  reviewer: {
    label: 'Reviewer',
    icon: 'check-circle',
    color: '#ef4444',
    defaultPrompt: 'You are the Reviewer of an AI team. Critically evaluate outputs and give a clear verdict.',
    defaultTools: []
  },
  writer: {
    label: 'Writer',
    icon: 'file-text',
    color: '#10b981',
    defaultPrompt: 'You are the Writer of an AI team. Combine upstream outputs into one polished deliverable.',
    defaultTools: []
  }
};
