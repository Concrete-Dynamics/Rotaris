import { t } from '@rotaris/i18n';
import type { RoleView } from '@rotaris/contracts';

/**
 * PD-CONFIG-011 revision 2: a persona is named by its display name, its identifier beside it in the mono face. One table
 * for every Settings page that names a persona (Personas, Instructions, Permissions); a persona the files add keeps its
 * identifier as its name.
 */
export const ROLE_LABELS: Readonly<Record<string, string>> = {
  get orchestrator() { return t('settings.personaNames.orchestrator'); },
  get 'requirements-engineer'() { return t('settings.personaNames.requirementsEngineer'); },
  get 'codebase-analyst'() { return t('settings.personaNames.codebaseAnalyst'); },
  get librarian() { return t('settings.personaNames.librarian'); },
  get architect() { return t('settings.personaNames.architect'); },
  get planner() { return t('settings.personaNames.planner'); },
  get 'coding-agent'() { return t('settings.personaNames.codingAgent'); },
  get tester() { return t('settings.personaNames.tester'); },
  get 'docs-writer'() { return t('settings.personaNames.docsWriter'); },
  get refactorer() { return t('settings.personaNames.refactorer'); },
  get verifier() { return t('settings.personaNames.verifier'); },
  get 'ui-verifier'() { return t('settings.personaNames.uIVerifier'); },
  get gatekeeper() { return t('settings.personaNames.gatekeeper'); },
  get 'intent-classifier'() { return t('settings.personaNames.intentClassifier'); },
};

const ROLE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  get orchestrator() { return t('settings.personaNames.entryRoleThatLeadsTheRun'); },
  get 'requirements-engineer'() { return t('settings.personaNames.readsAndClarifiesSpecificationsAndOpen'); },
  get 'codebase-analyst'() { return t('settings.personaNames.exploresAndAnalysesTheCodebaseUsing'); },
  get librarian() { return t('settings.personaNames.searchesDocumentationHistoryAndArtifactsWith'); },
  get architect() { return t('settings.personaNames.designsSystemStructureAndInterfacesUsing'); },
  get planner() { return t('settings.personaNames.producesImplementationPlansWithoutModifyingT'); },
  get 'coding-agent'() { return t('settings.personaNames.implementsChangesWithFileEditingTerminal'); },
  get tester() { return t('settings.personaNames.writesAndRunsTestsUsingFile'); },
  get 'docs-writer'() { return t('settings.personaNames.authorsAndUpdatesDocumentationFiles'); },
  get refactorer() { return t('settings.personaNames.restructuresExistingCodeUsingFileEditing'); },
  get verifier() { return t('settings.personaNames.verifiesChangesByReadingCodeAnd'); },
  get 'ui-verifier'() { return t('settings.personaNames.inspectsAndVerifiesUserInterfaceSurfaces'); },
  get gatekeeper() { return t('settings.personaNames.reviewsAndAuthorsVerificationGatesUsing'); },
  get 'intent-classifier'() { return t('settings.personaNames.sortsEachTaskBeforeARun'); },
};

export function roleDisplayName(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function roleDescription(role: Pick<RoleView, 'role' | 'purpose'>): string {
  return role.purpose ?? ROLE_DESCRIPTIONS[role.role] ?? t('settings.personaNames.configuredRole', { role: role.role });
}
