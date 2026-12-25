import { statSync } from 'node:fs';
import { appendFile, stat, writeFile } from 'node:fs/promises';
import { Session } from 'node:inspector';
import { isAbsolute, join } from 'node:path';
import { getHeapStatistics } from 'node:v8';
import { millis, toIsoUtc, type Clocks, type Millis, type TimerHandle } from '@rotaris/kernel';
import { nodeClocks } from '@rotaris/platform';

/**
 * Opt-in diagnostic heap watch for the run host. It is active only when `ROTARIS_HEAP_WATCH_DIR` names an absolute
 * directory; with the variable absent it does no work and opens no inspector session.
 *
 * The run host dies when its V8 heap (the 4192 MB limit of Electron's utilityProcess) fills. Full heap snapshots are
 * deliberately not used: at 1000 MB used `writeHeapSnapshot` blocked for 118 s and needed 11.9 GB RSS, and
 * `setHeapSnapshotNearHeapLimit` would add the same failure to every near-limit run. The sampling profiler costs far
 * less: an in-process `node:inspector` Session (never `inspector.open`) starts `HeapProfiler.startSampling` with a
 * 524288-byte interval at process start, the CSV gives a coarse timeline, and a sampling profile is written at the
 * thresholds and every 200 MB above them (at most 12 files).
 *
 * A source build's seam only: the call and both reads stand behind `__ROTARIS_SEAMS__`, so a packaged build has none.
 *
 * Every failure is logged once through the host's existing log path and is swallowed: the diagnostic must never
 * crash, stall or otherwise change the run host it is watching.
 */

export const HEAP_WATCH_DIR_VARIABLE = 'ROTARIS_HEAP_WATCH_DIR';
export const HEAP_WATCH_PROFILE_MB_VARIABLE = 'ROTARIS_HEAP_WATCH_PROFILE_MB';
export const HEAP_WATCH_SAMPLING_INTERVAL_BYTES = 524_288;
export const HEAP_WATCH_CSV_PERIOD_MS: Millis = millis(60_000);
export const HEAP_WATCH_PROFILE_CHECK_PERIOD_MS: Millis = millis(15_000);
export const HEAP_WATCH_GROWTH_MB = 200;
export const HEAP_WATCH_MAX_PROFILES = 12;
export const HEAP_WATCH_CSV_HEADER = 'iso_time,pid,used_mb,total_mb,limit_mb,rss_mb';
export const HEAP_WATCH_DEFAULT_THRESHOLDS_MB = [2_000, 3_000, 3_600] as const;

const MB_BYTES = 1024 * 1024;
const HEAP_WATCH_CSV_FILE = 'host-heap.csv';

export interface HeapMemoryReading {
  readonly heapUsedBytes: number;
  readonly heapTotalBytes: number;
  readonly heapSizeLimitBytes: number;
  readonly rssBytes: number;
}

/** The part of a `node:inspector` Session the heap watch uses. */
export interface HeapInspectorSession {
  connect(): void;
  disconnect(): void;
  post(method: string, params: Readonly<Record<string, unknown>>, callback: (error: Error | null, result: unknown) => void): void;
}

export interface HeapWatchFs {
  size(path: string): Promise<number | null>;
  append(path: string, text: string): Promise<void>;
  write(path: string, text: string): Promise<void>;
}

export interface HeapWatchDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly pid: number;
  readonly log: (message: string) => void;
  readonly clocks?: Clocks;
  readonly memory?: () => HeapMemoryReading;
  readonly createInspectorSession?: () => HeapInspectorSession;
  readonly fs?: HeapWatchFs;
  readonly isAbsolute?: (path: string) => boolean;
  readonly isDirectory?: (path: string) => boolean;
}

export interface HeapWatchHandle {
  readonly active: boolean;
  whenIdle(): Promise<void>;
  stop(): void;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  return typeof error === 'string' ? error : String(error);
}

function roundMb(bytes: number): number {
  return Math.round(bytes / MB_BYTES);
}

function nodeIsDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function readNodeMemory(): HeapMemoryReading {
  const memory = process.memoryUsage();
  return {
    heapUsedBytes: memory.heapUsed,
    heapTotalBytes: memory.heapTotal,
    heapSizeLimitBytes: getHeapStatistics().heap_size_limit,
    rssBytes: memory.rss,
  };
}

function nodeInspectorSession(): HeapInspectorSession {
  const session = new Session();
  return {
    connect: () => { session.connect(); },
    disconnect: () => { session.disconnect(); },
    post: (method, params, callback) => {
      session.post(method, params, (error, result) => { callback(error, result); });
    },
  };
}

const nodeHeapWatchFs: HeapWatchFs = {
  size: async (path) => {
    try {
      return (await stat(path)).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  append: (path, text) => appendFile(path, text, 'utf8'),
  write: (path, text) => writeFile(path, text, 'utf8'),
};

function profileThresholds(value: string | undefined, reportFailure: (stage: string, error: unknown) => void): readonly number[] {
  const thresholds: number[] = [...HEAP_WATCH_DEFAULT_THRESHOLDS_MB];
  if (value !== undefined && value.trim() !== '') {
    const override = Number(value);
    if (Number.isFinite(override) && override > 0) {
      thresholds[thresholds.length - 1] = override;
    } else {
      const shown = JSON.stringify(value) ?? String(value);
      reportFailure('configuration', new Error(`${HEAP_WATCH_PROFILE_MB_VARIABLE}=${shown} is not a positive number; using ${HEAP_WATCH_DEFAULT_THRESHOLDS_MB[2]}`));
    }
  }
  return [...new Set(thresholds)].sort((a, b) => a - b);
}

export function startHeapWatch(deps: HeapWatchDeps): HeapWatchHandle {
  const inactive: HeapWatchHandle = { active: false, whenIdle: () => Promise.resolve(), stop: () => undefined };
  const reported = new Set<string>();
  const reportFailure = (stage: string, error: unknown): void => {
    if (reported.has(stage)) return;
    reported.add(stage);
    try {
      deps.log(`heap watch: ${stage} failed: ${errorText(error)}`);
    } catch {
      /* the log path may be gone; the host must still not be disturbed */
    }
  };

  const dir = __ROTARIS_SEAMS__ ? deps.env[HEAP_WATCH_DIR_VARIABLE] : undefined;
  if (dir === undefined) return inactive;

  try {
    const isAbsolutePath = deps.isAbsolute ?? isAbsolute;
    const isDirectory = deps.isDirectory ?? nodeIsDirectory;
    if (dir === '' || !isAbsolutePath(dir) || !isDirectory(dir)) {
      reportFailure('configuration', new Error(`${HEAP_WATCH_DIR_VARIABLE} must name an absolute directory; the heap watch is off`));
      return inactive;
    }
  } catch (error) {
    reportFailure('configuration', error);
    return inactive;
  }
  const watchDir = dir;

  const clocks = deps.clocks ?? nodeClocks();
  const memory = deps.memory ?? readNodeMemory;
  const fs = deps.fs ?? nodeHeapWatchFs;
  const createInspectorSession = deps.createInspectorSession ?? nodeInspectorSession;
  const override = __ROTARIS_SEAMS__ ? deps.env[HEAP_WATCH_PROFILE_MB_VARIABLE] : undefined;
  const thresholds = profileThresholds(override, reportFailure);
  const csvPath = join(watchDir, HEAP_WATCH_CSV_FILE);

  let stopped = false;
  let csvHeaderDone = false;
  let csvChain: Promise<void> = Promise.resolve();
  let profileChain: Promise<void> = Promise.resolve();
  let session: HeapInspectorSession | null = null;
  let sampling = false;
  let nextThreshold = 0;
  let lastWrittenUsedMb: number | null = null;
  let profilesWritten = 0;

  try {
    session = createInspectorSession();
    session.connect();
    sampling = true;
    session.post('HeapProfiler.startSampling', { samplingInterval: HEAP_WATCH_SAMPLING_INTERVAL_BYTES }, (error) => {
      if (error === null) return;
      sampling = false;
      reportFailure('HeapProfiler.startSampling', error);
    });
  } catch (error) {
    sampling = false;
    reportFailure('inspector', error);
    try {
      session?.disconnect();
    } catch {
      /* nothing left to release */
    }
    session = null;
  }

  const sampleHeap = (): void => {
    if (stopped) return;
    try {
      const reading = memory();
      const line = [
        toIsoUtc(clocks.wall.instant()),
        String(deps.pid),
        String(roundMb(reading.heapUsedBytes)),
        String(roundMb(reading.heapTotalBytes)),
        String(roundMb(reading.heapSizeLimitBytes)),
        String(roundMb(reading.rssBytes)),
      ].join(',');
      csvChain = csvChain
        .then(async () => {
          let prefix = '';
          if (!csvHeaderDone) {
            const size = await fs.size(csvPath);
            if (size === null || size === 0) prefix = `${HEAP_WATCH_CSV_HEADER}\n`;
          }
          await fs.append(csvPath, `${prefix}${line}\n`);
          csvHeaderDone = true;
        })
        .catch((error: unknown) => { reportFailure('host-heap.csv', error); });
    } catch (error) {
      reportFailure('reading heap usage', error);
    }
  };

  const checkHeapProfile = (): void => {
    if (stopped || profilesWritten >= HEAP_WATCH_MAX_PROFILES || session === null || !sampling) return;
    try {
      const reading = memory();
      const usedMb = reading.heapUsedBytes / MB_BYTES;
      let crossedThreshold = false;
      for (;;) {
        const threshold = thresholds[nextThreshold];
        if (threshold === undefined || usedMb < threshold) break;
        nextThreshold += 1;
        crossedThreshold = true;
      }
      const growth = nextThreshold >= thresholds.length && lastWrittenUsedMb !== null && usedMb >= lastWrittenUsedMb + HEAP_WATCH_GROWTH_MB;
      if (!crossedThreshold && !growth) return;

      const iso = toIsoUtc(clocks.wall.instant());
      const used = roundMb(reading.heapUsedBytes);
      const file = join(watchDir, `heap-profile-${deps.pid}-${iso.replaceAll(':', '-')}-${used}mb.heapprofile`);
      const activeSession = session;
      profilesWritten += 1;
      lastWrittenUsedMb = usedMb;
      activeSession.post('HeapProfiler.getSamplingProfile', {}, (error, result) => {
        try {
          if (error !== null) {
            reportFailure('HeapProfiler.getSamplingProfile', error);
            return;
          }
          const profile = typeof result === 'object' && result !== null ? (result as { profile?: unknown }).profile : undefined;
          if (profile === undefined) {
            reportFailure('HeapProfiler.getSamplingProfile', new Error('the result carried no profile'));
            return;
          }
          const json = JSON.stringify(profile);
          if (json === undefined) {
            reportFailure('serialising the heap profile', new Error('the profile produced no JSON'));
            return;
          }
          profileChain = profileChain
            .then(() => fs.write(file, json))
            .catch((writeError: unknown) => { reportFailure('writing a heap profile', writeError); });
        } catch (callbackError) {
          reportFailure('reading the sampling profile', callbackError);
        }
      });
    } catch (error) {
      reportFailure('checking heap usage', error);
    }
  };

  const timerHandles: TimerHandle[] = [];
  const startTimer = (period: Millis, fn: () => void): void => {
    try {
      const handle = clocks.timers.every(period, () => {
        try {
          fn();
        } catch (error) {
          reportFailure('heap watch timer', error);
        }
      });
      handle.unref?.();
      timerHandles.push(handle);
    } catch (error) {
      reportFailure('scheduling the heap watch timer', error);
    }
  };

  sampleHeap();
  checkHeapProfile();
  startTimer(HEAP_WATCH_PROFILE_CHECK_PERIOD_MS, checkHeapProfile);
  startTimer(HEAP_WATCH_CSV_PERIOD_MS, sampleHeap);

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const handle of timerHandles) {
      try {
        handle.cancel();
      } catch {
        /* the timer is already gone */
      }
    }
    timerHandles.length = 0;
    try {
      session?.disconnect();
    } catch {
      /* the session is already gone */
    }
    session = null;
    sampling = false;
  };

  return {
    active: true,
    whenIdle: () => Promise.all([csvChain, profileChain]).then(() => undefined),
    stop,
  };
}
