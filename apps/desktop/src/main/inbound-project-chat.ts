import { INBOUND_NO_OPEN_WORKSPACE, type CommandOutcome, type InboundAnswer, type InboundAskHandler, type InboundListenerAsk, type InboundRunAsk, type InboundProjectChatAnswer, type InboundRunStatusAnswer, type InboundStartRunAnswer, type ProjectChatState } from '@rotaris/contracts';
import type { ProjectChat } from './project-chat.js';

/**
 * PD-ORCH-024 clause 7: the project chat on the external surface. The listener's two chat asks are answered by the SAME
 * coordinator the Overview's commands reach (`createProjectChat`), for the workspace the desktop has open and never one
 * a caller named (REQ-MCP-124). Nothing is decided here: the ask bound, the routing, the parallel bound and the queue
 * are the chat's own, so an ask posted from outside is held exactly as one typed at the desktop.
 */
type ChatAsk = Extract<InboundListenerAsk, { kind: 'inbound.chatPost' | 'inbound.chatRead' }>;

export interface InboundProjectChatDeps {
  readonly openWorkspaceNow: () => { readonly workspaceId: string; readonly workspace: string } | null;
  readonly chat: Pick<ProjectChat, 'read' | 'post'>;
}

export function createInboundProjectChat(deps: InboundProjectChatDeps): (ask: ChatAsk) => Promise<InboundProjectChatAnswer> {
  return async (ask) => {
    const open = deps.openWorkspaceNow();
    if (open === null || open.workspaceId === '' || open.workspace === '(no workspace)') {
      return { kind: 'refused', code: 'inbound.no-workspace', headline: 'No workspace is open', detail: INBOUND_NO_OPEN_WORKSPACE };
    }
    const outcome: CommandOutcome = ask.kind === 'inbound.chatPost' ? await deps.chat.post(open.workspaceId, ask.text) : await deps.chat.read(open.workspaceId);
    if (!outcome.ok) return { kind: 'refused', code: outcome.code, headline: outcome.headline, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }) };
    return { kind: 'inbound.projectChat', state: (outcome.value as { readonly state: ProjectChatState }).state };
  };
}

/** The listener's one handler in main: the run asks to the run coordinator, the chat asks to the chat. */
export function inboundAskRouter(runs: (ask: InboundRunAsk) => Promise<InboundStartRunAnswer | InboundRunStatusAnswer>, chat: (ask: ChatAsk) => Promise<InboundProjectChatAnswer>): InboundAskHandler {
  return (ask): Promise<InboundAnswer> => (ask.kind === 'inbound.chatPost' || ask.kind === 'inbound.chatRead' ? chat(ask) : runs(ask));
}
