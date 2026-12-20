import { z } from 'zod';

// PD-CHAT-020. Only the recent exchange crosses the boundary. The full log stays available for a fork.
export const SIDE_CHAT_LIMIT = 16_000;
export const SIDE_CHAT_CONTEXT = 13;
const Message = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(SIDE_CHAT_LIMIT),
});
export const SideChatMessagesSchema = z.array(Message).min(1).max(SIDE_CHAT_CONTEXT);
export const SideChatActionSchema = z.union([
  z.enum(['close', 'collapse', 'pop', 'dock', 'fork', 'send', 'ready']),
  z.object({ draft: z.string().max(SIDE_CHAT_LIMIT) }),
]);
export type SideChatAction = z.infer<typeof SideChatActionSchema>;
export const SideChatDisplaySchema = z.object({
  messages: z.array(Message), draft: z.string().max(SIDE_CHAT_LIMIT), busy: z.boolean(),
  error: z.string(), revision: z.number().int().nonnegative(),
});
export type SideChatDisplay = z.infer<typeof SideChatDisplaySchema>;
export type SideChatMessage = z.infer<typeof SideChatMessagesSchema>[number];
