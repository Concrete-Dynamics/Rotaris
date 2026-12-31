import { t } from '@rotaris/i18n';
import { millis } from '@rotaris/kernel';
import { refusal, type CommandContext, type CommandHandlers } from './context.js';

/**
 * PERMISSIONS — PD-CONFIG-015 revision 2 §§1, 6: Settings › Permissions' comparison of the three modes. The run host answers,
 * because it holds the gate and main may not import it; every cell is then the gate's own verdict, never a copy of its rules.
 * No workspace is needed: the comparison reads no configuration.
 */
export function permissionsCommands(ctx: Pick<CommandContext, 'runHost'>): Pick<CommandHandlers, 'permissions.modes'> {
  const { runHost } = ctx;
  return {
    'permissions.modes': async () => {
      const r = await runHost.request({ kind: 'permissions.modes' }, millis(10_000));
      return r.kind === 'permissions.modes' ? { ok: true, value: r.comparison } : refusal(r, t('main.commands.permissions.theComparisonCouldNotBeRead'));
    },
  };
}
