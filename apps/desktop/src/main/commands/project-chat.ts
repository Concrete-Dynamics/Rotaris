import { t } from '@rotaris/i18n';
import type { ProjectChat } from '../project-chat.js';
import type { CommandHandlers } from './context.js';

/**
 * THE PROJECT CHAT'S COMMANDS (PD-ORCH-024, R-137). Both are answered for the workspace of the window that asked
 * (REQ-SHELL-020) — a renderer names no workspace — and both are the coordinator's own (`project-chat.ts`): this facet
 * resolves the window's workspace and nothing else.
 */
export function projectChatCommands(chat: Pick<ProjectChat, 'read' | 'post'>): Pick<CommandHandlers, 'projectChat.read' | 'projectChat.post'> {
  return {
    'projectChat.read': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.commands.projectChat.openAWorkspaceBeforeUsingIts') };
      return chat.read(w.workspaceId);
    },
    'projectChat.post': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.commands.projectChat.openAWorkspaceBeforeUsingIts') };
      return chat.post(w.workspaceId, req.text);
    },
  };
}
