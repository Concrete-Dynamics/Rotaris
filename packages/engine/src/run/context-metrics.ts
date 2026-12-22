import type { ContextComposition } from '@rotaris/contracts';
import type { ChatMessage, ToolSpec } from '@rotaris/model';
import { estimateTokens } from './conversation.js';
import type { ContextPart } from './prompt-layers.js';

/**
 * PD-MONITOR-014 clause 1: the approximate split of ONE model request's context into the inspector's five rows.
 * Every figure is derived from the text the request actually carries and the configured characters-per-token ratio
 * (REQ-MONITOR-080/081); the provider's reported prompt count stays the used / capacity header, never this estimate.
 *
 * - systemInstructions is the final system prompt less the labeled workspace and skills context units (role prompt,
 *   playbook, goal, MCP section, run override and product statement);
 * - workspaceFiles and skillsCatalog are the labeled context units' own character lengths;
 * - toolSchemas is the serialized tool definitions the request offers;
 * - messages is the conversation snapshot, by the same character estimator compression uses.
 */
export function contextComposition(input: {
  readonly systemPrompt: string;
  readonly contextParts: readonly ContextPart[];
  readonly tools: readonly ToolSpec[];
  readonly messages: readonly ChatMessage[];
  readonly charsPerToken: number;
}): ContextComposition {
  const charsPerToken = input.charsPerToken > 0 ? Math.round(input.charsPerToken) : 4;
  const charsOf = (kind: ContextPart['kind']): number => input.contextParts.reduce((n, part) => (part.kind === kind ? n + part.text.length : n), 0);
  const workspaceChars = charsOf('workspace');
  const skillsChars = charsOf('skills');
  const systemChars = Math.max(0, input.systemPrompt.length - workspaceChars - skillsChars);
  const tokens = (chars: number): number => Math.ceil(chars / charsPerToken);
  return {
    messages: estimateTokens(input.messages, charsPerToken),
    workspaceFiles: tokens(workspaceChars),
    toolSchemas: tokens(JSON.stringify(input.tools).length),
    skillsCatalog: tokens(skillsChars),
    systemInstructions: tokens(systemChars),
    charRatio: charsPerToken,
  };
}
