import { z } from 'zod';

/**
 * PD-SESSION-006 (R-149): observed facts of the open workspace's session store for Settings › Session store.
 * Read-only: assembled by the workspace service from its already-open SQLite handle (never opening a held
 * missing or corrupt store, OQ-477) and the machine-local store directory, with `activeRuns` filled in by main
 * from the run host's `runs.active`.
 */
export const STORE_HEALTH_STATES = ['healthy', 'missing', 'corrupt', 'unopened'] as const;
export type StoreHealthState = (typeof STORE_HEALTH_STATES)[number];

export const StoreStatusSchema = z.object({
  workspaceId: z.string().nullable(),
  storeHealth: z.enum(STORE_HEALTH_STATES),
  schemaVersion: z.number().int().nonnegative().nullable(),
  journalMode: z.string().nullable(),
  storeBytes: z.number().int().nonnegative(),
  sessionCount: z.number().int().nonnegative(),
  isolatedSessionCount: z.number().int().nonnegative(),
  maxCheckpointsPerSession: z.number().int().nonnegative(),
  maxEventsPerSession: z.number().int().nonnegative(),
  activeWorktrees: z.number().int().nonnegative(),
  sessionLogBytes: z.number().int().nonnegative(),
  sessionLogCount: z.number().int().nonnegative(),
  displacedCopies: z.number().int().nonnegative(),
  activeRuns: z.number().int().nonnegative(),
});
export type StoreStatus = z.infer<typeof StoreStatusSchema>;

export const EMPTY_STORE_STATUS: StoreStatus = Object.freeze({
  workspaceId: null,
  storeHealth: 'unopened',
  schemaVersion: null,
  journalMode: null,
  storeBytes: 0,
  sessionCount: 0,
  isolatedSessionCount: 0,
  maxCheckpointsPerSession: 0,
  maxEventsPerSession: 0,
  activeWorktrees: 0,
  sessionLogBytes: 0,
  sessionLogCount: 0,
  displacedCopies: 0,
  activeRuns: 0,
});
