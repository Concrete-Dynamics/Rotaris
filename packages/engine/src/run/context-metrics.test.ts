import { describe, expect, it } from 'vitest';
import type { ChatMessage, ToolSpec } from '@rotaris/model';
import { contextComposition } from './context-metrics.js';
import type { ContextPart } from './prompt-layers.js';

/** PD-MONITOR-014 clause 1: the estimated split of one actual request, at REQ-MONITOR-080's configured ratio. */
describe('PD-MONITOR-014 — context composition estimate', () => {
  const tools: readonly ToolSpec[] = [{ name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: { path: { type: 'string' } } } }];
  const messages: readonly ChatMessage[] = [{ role: 'user', content: [{ kind: 'text', text: 'x'.repeat(40) }] }];

  it('splits labeled workspace and skills units out of the system prompt and estimates every category at the ratio', () => {
    const role = 'r'.repeat(40);
    const workspace = 'w'.repeat(40);
    const skills = 's'.repeat(20);
    const parts: readonly ContextPart[] = [{ kind: 'workspace', text: workspace }, { kind: 'skills', text: skills }];
    const systemPrompt = [role, workspace, skills].join('\n\n');
    const c = contextComposition({ systemPrompt, contextParts: parts, tools, messages, charsPerToken: 4 });
    expect(c.workspaceFiles).toBe(10);
    expect(c.skillsCatalog).toBe(5);
    expect(c.systemInstructions).toBe(Math.ceil((systemPrompt.length - workspace.length - skills.length) / 4));
    expect(c.toolSchemas).toBe(Math.ceil(JSON.stringify(tools).length / 4));
    expect(c.messages).toBe(10);
    expect(c.charRatio).toBe(4);
  });

  it('counts unlabeled context units as instructions and files system characters under the ratio in use', () => {
    const part = 'i'.repeat(12);
    const c = contextComposition({ systemPrompt: `role\n\n${part}`, contextParts: [{ kind: 'instructions', text: part }], tools: [], messages: [], charsPerToken: 3 });
    expect(c.workspaceFiles).toBe(0);
    expect(c.skillsCatalog).toBe(0);
    expect(c.systemInstructions).toBe(Math.ceil(('role\n\n' + part).length / 3));
    expect(c.toolSchemas).toBe(Math.ceil('[]'.length / 3));
    expect(c.messages).toBe(0);
    expect(c.charRatio).toBe(3);
  });

  it('never returns a negative split when labeled parts exceed the prompt text', () => {
    const c = contextComposition({ systemPrompt: 'short', contextParts: [{ kind: 'workspace', text: 'w'.repeat(100) }], tools: [], messages: [], charsPerToken: 4 });
    expect(c.systemInstructions).toBe(0);
    expect(c.workspaceFiles).toBe(25);
  });
});
