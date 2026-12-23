import { describe, expect, it } from 'vitest';
import { modelsSnapshot, PROVIDER_ROWS, providersProps, renderModels } from './models-page.test-support.js';

/**
 * PD-CONFIG-020 clause 5: a reference that says only that a model's sign-in provider is not authenticated is learnt at
 * that provider's row, where the card lists the provider as used and not signed in; every other reference keeps its place
 * and its words under "Unresolved references". Which reference is of that kind is the snapshot's to say
 * (`signInReferences`), never read from the sentence.
 */
const signIn = (model: string, provider: string) => `models.${model}: auth_provider '${provider}' names no authenticated provider; authenticate a model provider in Settings → Models before a model can be chosen`;
const OPUS = signIn('opus', 'claude-code');
const GPT = signIn('gpt-g', 'codex');
const DS41 = signIn('ds41', 'openai-compatible--ds41');
const DEEP = signIn('deep', 'deepseek');
const GONE = signIn('r1', 'gone');
const PERSONA = "persona tester: model 'nowhere' names no configured model";
const ALL = [OPUS, DS41, GPT, DEEP, GONE, PERSONA];
const KINDS = { [OPUS]: 'claude-code', [GPT]: 'codex', [DS41]: 'openai-compatible--ds41', [DEEP]: 'deepseek', [GONE]: 'gone' };

/** The items of the "Unresolved references" card, in order; null where no card is drawn. */
const listed = (html: string): readonly string[] | null => {
  const card = /<div class="card-kicker">Unresolved references<\/div>([\s\S]*?)<\/ul>/.exec(html)?.[1];
  return card === undefined ? null : [...card.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]!.replaceAll('&#x27;', "'"));
};

describe('Unresolved references, answered at the provider (PD-CONFIG-020 clause 5)', () => {
  it('a reference about a used provider that is not signed in leaves the list; every other keeps its place and words', () => {
    // Claude Code and Codex are used and not signed in; ds41 is signed in; DeepSeek is no model's; "gone" is no row.
    expect(listed(renderModels(modelsSnapshot({ referential: ALL, signInReferences: KINDS })))).toEqual([DS41, DEEP, GONE, PERSONA]);
  });

  it('draws no card when every reference is answered at its provider', () => {
    const html = renderModels(modelsSnapshot({ referential: [OPUS, GPT], signInReferences: KINDS }));
    expect(listed(html)).toBeNull();
    expect(html).not.toContain('settings__referential');
  });

  it('keeps every reference while the snapshot names no kind, or no provider row is there to say it', () => {
    expect(listed(renderModels(modelsSnapshot({ referential: ALL })))).toEqual(ALL);
    expect(listed(renderModels(modelsSnapshot({ referential: ALL, signInReferences: KINDS }), undefined, providersProps([], { loading: true })))).toEqual(ALL);
    expect(listed(renderModels(modelsSnapshot({ referential: ALL, signInReferences: KINDS }), undefined, providersProps(PROVIDER_ROWS, { error: 'The provider list could not be read.' })))).toEqual(ALL);
  });
});
