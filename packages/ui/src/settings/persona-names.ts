import type { RoleView } from '@rotaris/contracts';

/**
 * PD-CONFIG-011 revision 2: a persona is named by its display name, its identifier beside it in the mono face. One table
 * for every Settings page that names a persona (Personas, Instructions, Permissions); a persona the files add keeps its
 * identifier as its name.
 */
export const ROLE_LABELS: Readonly<Record<string, string>> = {
  orchestrator: 'Orchestrator',
  'requirements-engineer': 'Requirements Engineer',
  'codebase-analyst': 'Codebase Analyst',
  librarian: 'Librarian',
  architect: 'Architect',
  planner: 'Planner',
  'coding-agent': 'Coding Agent',
  tester: 'Tester',
  'docs-writer': 'Docs Writer',
  refactorer: 'Refactorer',
  verifier: 'Verifier',
  'ui-verifier': 'UI Verifier',
  gatekeeper: 'Gatekeeper',
  'intent-classifier': 'Intent Classifier',
};

const ROLE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  orchestrator: 'Entry role that leads the run, delegates to specialists, and can update workspace configuration.',
  'requirements-engineer': 'Reads and clarifies specifications and open questions without editing workspace files.',
  'codebase-analyst': 'Explores and analyses the codebase using read-only tools.',
  librarian: 'Searches documentation, history, and artifacts without editing files.',
  architect: 'Designs system structure and interfaces using read-only tools.',
  planner: 'Produces implementation plans without modifying the workspace.',
  'coding-agent': 'Implements changes with file editing, terminal, and task tracking.',
  tester: 'Writes and runs tests using file editing and terminal access.',
  'docs-writer': 'Authors and updates documentation files.',
  refactorer: 'Restructures existing code using file editing and terminal access.',
  verifier: 'Verifies changes by reading code and running checks in the terminal.',
  'ui-verifier': 'Inspects and verifies user-interface surfaces using read tools and terminal.',
  gatekeeper: 'Reviews and authors verification gates using read-only tools.',
  'intent-classifier': 'Sorts each task before a run starts, with no tools.',
};

export function roleDisplayName(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function roleDescription(role: Pick<RoleView, 'role' | 'purpose'>): string {
  return role.purpose ?? ROLE_DESCRIPTIONS[role.role] ?? `Configured role ${role.role}.`;
}
