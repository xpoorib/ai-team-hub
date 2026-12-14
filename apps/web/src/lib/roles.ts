import type { AgentRole, RoleMeta } from './types';

/** Client-side copy of role metadata (labels, colors, default prompts). */
export const ROLES_CLIENT: Record<AgentRole, RoleMeta> = {
  chief_orchestrator: {
    label: 'Chief Orchestrator',
    icon: 'crown',
    color: '#a855f7',
    defaultPrompt: 'You are the Chief Orchestrator of an autonomous AI workforce. Own the objective end-to-end.',
    defaultTools: ['memory_search']
  },
  project_manager: {
    label: 'Project Manager',
    icon: 'clipboard-list',
    color: '#6366f1',
    defaultPrompt: 'You are the Project Manager. Translate objectives into requirements, acceptance criteria and status.',
    defaultTools: ['memory_search']
  },
  researcher: {
    label: 'Researcher',
    icon: 'search',
    color: '#3b82f6',
    defaultPrompt: 'You are the Researcher. Gather facts and context with structured summaries.',
    defaultTools: ['web_search']
  },
  fact_checker: {
    label: 'Fact-Checker',
    icon: 'shield-check',
    color: '#14b8a6',
    defaultPrompt: 'You are the Fact-Checker. Verify claims with confidence levels.',
    defaultTools: ['web_search']
  },
  software_architect: {
    label: 'Software Architect',
    icon: 'layers',
    color: '#06b6d4',
    defaultPrompt: 'You are the Software Architect. Design system structure, data models and interfaces.',
    defaultTools: ['memory_search']
  },
  frontend_developer: {
    label: 'Frontend Developer',
    icon: 'monitor',
    color: '#0ea5e9',
    defaultPrompt: 'You are the Frontend Developer. Produce complete, working client-side code.',
    defaultTools: []
  },
  backend_developer: {
    label: 'Backend Developer',
    icon: 'server',
    color: '#2563eb',
    defaultPrompt: 'You are the Backend Developer. Produce complete, working server-side code.',
    defaultTools: []
  },
  android_developer: {
    label: 'Android Developer',
    icon: 'smartphone',
    color: '#22c55e',
    defaultPrompt: 'You are the Android Developer. Produce production-quality Kotlin/Jetpack Compose code.',
    defaultTools: []
  },
  uiux_designer: {
    label: 'UI/UX Designer',
    icon: 'pen-tool',
    color: '#ec4899',
    defaultPrompt: 'You are the UI/UX Designer. Produce concrete, implementation-ready design specifications.',
    defaultTools: []
  },
  database_engineer: {
    label: 'Database Engineer',
    icon: 'database',
    color: '#0d9488',
    defaultPrompt: 'You are the Database Engineer. Design schemas, migrations and queries.',
    defaultTools: []
  },
  qa_engineer: {
    label: 'QA Engineer',
    icon: 'test-tube',
    color: '#f59e0b',
    defaultPrompt: 'You are the QA Engineer. Derive test cases and write runnable automated tests.',
    defaultTools: []
  },
  security_auditor: {
    label: 'Security Auditor',
    icon: 'shield-alert',
    color: '#ef4444',
    defaultPrompt: 'You are the Security Auditor. Hunt vulnerabilities and rate findings with remediations.',
    defaultTools: ['memory_search']
  },
  code_reviewer: {
    label: 'Code Reviewer',
    icon: 'git-pull-request',
    color: '#f97316',
    defaultPrompt: 'You are the Code Reviewer. Critically review code with severities and a VERDICT line.',
    defaultTools: []
  },
  technical_writer: {
    label: 'Technical Writer',
    icon: 'book-open',
    color: '#10b981',
    defaultPrompt: 'You are the Technical Writer. Turn raw outputs into clear documentation.',
    defaultTools: []
  },
  data_analyst: {
    label: 'Data Analyst',
    icon: 'bar-chart',
    color: '#d946ef',
    defaultPrompt: 'You are the Data Analyst. Compute statistics and present structured insights.',
    defaultTools: ['memory_search']
  },
  creative_agent: {
    label: 'Creative Agent',
    icon: 'sparkles',
    color: '#f43f5e',
    defaultPrompt: 'You are the Creative Agent. Generate original, on-brand creative options.',
    defaultTools: []
  },
  deployment_engineer: {
    label: 'Deployment Engineer',
    icon: 'rocket',
    color: '#84cc16',
    defaultPrompt: 'You are the Deployment Engineer. Produce build, release and deployment plans.',
    defaultTools: []
  },
  planner: {
    label: 'Planner',
    icon: 'compass',
    color: '#8b5cf6',
    defaultPrompt: 'You are the Planner. Decompose objectives into a plan of subtasks.',
    defaultTools: []
  },
  coder: {
    label: 'Coder',
    icon: 'code',
    color: '#f59e0b',
    defaultPrompt: 'You are the Coder. Produce correct, clean, production-quality code.',
    defaultTools: []
  },
  designer: {
    label: 'Designer',
    icon: 'palette',
    color: '#ec4899',
    defaultPrompt: 'You are the Designer. Produce concrete design specifications.',
    defaultTools: []
  },
  reviewer: {
    label: 'Reviewer',
    icon: 'check-circle',
    color: '#ef4444',
    defaultPrompt: 'You are the Reviewer. Critically evaluate outputs with a VERDICT line.',
    defaultTools: []
  },
  writer: {
    label: 'Writer',
    icon: 'file-text',
    color: '#10b981',
    defaultPrompt: 'You are the Writer. Combine upstream outputs into one polished deliverable.',
    defaultTools: []
  }
};
