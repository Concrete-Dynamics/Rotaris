import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock, type Clocks, type Millis, type TimerHandle, type Timers } from '@rotaris/kernel';
import {
  startHeapWatch,
  type HeapInspectorSession,
  type HeapMemoryReading,
  type HeapWatchDeps,
  type HeapWatchFs,
} from './heap-watch.js';

const MB = 1024 * 1024;
const CSV_HEADER = 'iso_time,pid,used_mb,total_mb,limit_mb,rss_mb';
const PROFILE_CHECK_MS = 15_000;
const CSV_MS = 60_000;

function reading(usedMb: number, totalMb = 200, limitMb = 4192, rssMb = 500): HeapMemoryReading {
  return {
    heapUsedBytes: usedMb * MB,
    heapTotalBytes: totalMb * MB,
    heapSizeLimitBytes: limitMb * MB,
    rssBytes: rssMb * MB,
  };
}

class MemoryFs implements HeapWatchFs {
  readonly files = new Map<string, string>();
  failAppend: Error | null = null;
  failWrite: Error | null = null;

  async size(path: string): Promise<number | null> {
    const text = this.files.get(path);
    return text === undefined ? null : Buffer.byteLength(text);
  }

  async append(path: string, text: string): Promise<void> {
    if (this.failAppend !== null) throw this.failAppend;
    this.files.set(path, (this.files.get(path) ?? '') + text);
  }

  async write(path: string, text: string): Promise<void> {
    if (this.failWrite !== null) throw this.failWrite;
    this.files.set(path, text);
  }

  profiles(): Array<{ name: string; content: string }> {
    return [...this.files.entries()]
      .filter(([path]) => path.endsWith('.heapprofile'))
      .map(([path, content]) => ({ name: basename(path), content }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}

interface InspectorState {
  connected: boolean;
  disconnected: boolean;
  connectError: Error | null;
  startError: Error | null;
  profileError: Error | null;
  readonly calls: Array<{ method: string; params: unknown }>;
  readonly profile: unknown;
}

function makeInspector(): { state: InspectorState; session: HeapInspectorSession } {
  const state: InspectorState = {
    connected: false,
    disconnected: false,
    connectError: null,
    startError: null,
    profileError: null,
    calls: [],
    profile: { head: { callFrame: { functionName: '(root)', scriptId: '0' }, selfSize: 0 }, samples: [] },
  };
  const session: HeapInspectorSession = {
    connect: () => {
      if (state.connectError !== null) throw state.connectError;
      state.connected = true;
    },
    disconnect: () => { state.disconnected = true; },
    post: (method, params, callback) => {
      state.calls.push({ method, params });
      if (method === 'HeapProfiler.startSampling') {
        callback(state.startError, state.startError === null ? {} : undefined);
      } else if (method === 'HeapProfiler.getSamplingProfile') {
        callback(state.profileError, state.profileError === null ? { profile: state.profile } : undefined);
      } else {
        callback(new Error(`unexpected inspector method ${method}`), undefined);
      }
    },
  };
  return { state, session };
}

interface ClockState {
  readonly periods: Millis[];
  readonly unrefd: Millis[];
}

function makeClocks(): { fake: FakeClock; state: ClockState; clocks: Clocks } {
  const fake = new FakeClock();
  const state: ClockState = { periods: [], unrefd: [] };
  const timers: Timers = {
    after: (delay, fn) => fake.timers.after(delay, fn),
    every: (period, fn) => {
      state.periods.push(period);
      const handle = fake.timers.every(period, fn);
      const wrapped: TimerHandle = {
        cancel: () => { handle.cancel(); },
        unref: () => { state.unrefd.push(period); },
      };
      return wrapped;
    },
  };
  const clocks: Clocks = { monotonic: fake.monotonic, wall: fake.wall, timers };
  return { fake, state, clocks };
}

function harness(env: Record<string, string | undefined>, options: { isDirectory?: boolean } = {}) {
  const fs = new MemoryFs();
  const inspector = makeInspector();
  const clocks = makeClocks();
  const logs: string[] = [];
  const memory = { reading: reading(100) };
  const sessionFactoryCalls = { count: 0 };
  const deps: HeapWatchDeps = {
    env,
    pid: 4242,
    log: (message) => { logs.push(message); },
    clocks: clocks.clocks,
    memory: () => memory.reading,
    fs,
    createInspectorSession: () => {
      sessionFactoryCalls.count += 1;
      return inspector.session;
    },
    isAbsolute: (path) => path.startsWith('/'),
    isDirectory: () => options.isDirectory ?? true,
  };
  return { deps, fs, inspector, clocks, logs, memory, sessionFactoryCalls };
}

describe('heap watch activation', () => {
  it('does no work and opens no inspector session when ROTARIS_HEAP_WATCH_DIR is absent', async () => {
    const h = harness({});
    const handle = startHeapWatch(h.deps);
    expect(handle.active).toBe(false);
    expect(h.sessionFactoryCalls.count).toBe(0);
    expect(h.clocks.state.periods).toEqual([]);
    expect(h.fs.files.size).toBe(0);
    expect(h.logs).toEqual([]);
    await handle.whenIdle();
  });

  it('stays inactive and logs once when the directory is relative or not a directory', async () => {
    const relative = harness({ ROTARIS_HEAP_WATCH_DIR: 'relative/watch' });
    const first = startHeapWatch(relative.deps);
    expect(first.active).toBe(false);
    expect(relative.sessionFactoryCalls.count).toBe(0);
    expect(relative.clocks.state.periods).toEqual([]);
    expect(relative.fs.files.size).toBe(0);
    expect(relative.logs).toHaveLength(1);
    expect(relative.logs[0]).toContain('ROTARIS_HEAP_WATCH_DIR');

    const notDirectory = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' }, { isDirectory: false });
    const second = startHeapWatch(notDirectory.deps);
    expect(second.active).toBe(false);
    expect(notDirectory.sessionFactoryCalls.count).toBe(0);
    expect(notDirectory.clocks.state.periods).toEqual([]);
    expect(notDirectory.fs.files.size).toBe(0);
    expect(notDirectory.logs).toHaveLength(1);
  });
});

describe('heap watch sampling and CSV', () => {
  it('starts in-process sampling, samples at start and every 60 s, and unrefs its timers', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.memory.reading = reading(123, 456, 4192, 789);
    const handle = startHeapWatch(h.deps);

    expect(handle.active).toBe(true);
    expect(h.inspector.state.connected).toBe(true);
    expect(h.inspector.state.calls[0]).toEqual({
      method: 'HeapProfiler.startSampling',
      params: { samplingInterval: 524_288 },
    });
    expect(h.clocks.state.periods.map((p) => Number(p)).sort((a, b) => a - b)).toEqual([PROFILE_CHECK_MS, CSV_MS]);
    expect(h.clocks.state.unrefd.map((p) => Number(p)).sort((a, b) => a - b)).toEqual([PROFILE_CHECK_MS, CSV_MS]);

    await handle.whenIdle();
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toBe(
      `${CSV_HEADER}\n2025-09-01T00:00:00.000Z,4242,123,456,4192,789\n`,
    );

    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toBe(
      `${CSV_HEADER}\n2025-09-01T00:00:00.000Z,4242,123,456,4192,789\n`,
    );

    h.clocks.fake.advance(CSV_MS - PROFILE_CHECK_MS);
    await handle.whenIdle();
    const afterMinute = `${CSV_HEADER}\n2025-09-01T00:00:00.000Z,4242,123,456,4192,789\n2025-09-01T00:01:00.000Z,4242,123,456,4192,789\n`;
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toBe(afterMinute);

    handle.stop();
    expect(h.inspector.state.disconnected).toBe(true);
    h.clocks.fake.advance(CSV_MS);
    await handle.whenIdle();
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toBe(afterMinute);
  });

  it('does not write the header again when host-heap.csv already has content', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.fs.files.set(join('/watch', 'host-heap.csv'), `${CSV_HEADER}\nexisting\n`);
    h.memory.reading = reading(10);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toBe(
      `${CSV_HEADER}\nexisting\n2025-09-01T00:00:00.000Z,4242,10,200,4192,500\n`,
    );
  });
});

describe('heap watch profiles', () => {
  it('writes .heapprofile at 2000, 3000 and 3600 MB, then every 200 MB above the last written one', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.memory.reading = reading(1999);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(0);

    h.memory.reading = reading(1999.9);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(0);

    h.memory.reading = reading(2000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();

    h.memory.reading = reading(2999);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(1);

    h.memory.reading = reading(3000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();

    h.memory.reading = reading(3599);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(2);

    h.memory.reading = reading(3600);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();

    h.memory.reading = reading(3799);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(3);

    h.memory.reading = reading(3800);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();

    h.memory.reading = reading(4000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();

    expect(h.fs.profiles().map((p) => p.name)).toEqual([
      'heap-profile-4242-2025-09-01T00-00-30.000Z-2000mb.heapprofile',
      'heap-profile-4242-2025-09-01T00-01-00.000Z-3000mb.heapprofile',
      'heap-profile-4242-2025-09-01T00-01-30.000Z-3600mb.heapprofile',
      'heap-profile-4242-2025-09-01T00-02-00.000Z-3800mb.heapprofile',
      'heap-profile-4242-2025-09-01T00-02-15.000Z-4000mb.heapprofile',
    ]);
    const first = h.fs.profiles()[0];
    expect(first).toBeDefined();
    if (first !== undefined) expect(JSON.parse(first.content)).toEqual(h.inspector.state.profile);
    expect(h.inspector.state.calls.filter((c) => c.method === 'HeapProfiler.getSamplingProfile')).toEqual(
      Array.from({ length: 5 }, () => ({ method: 'HeapProfiler.getSamplingProfile', params: {} })),
    );
  });

  it('writes one profile when one check jumps across several thresholds and grows from that reading', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.memory.reading = reading(1900);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();

    h.memory.reading = reading(3700);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles().map((p) => p.name)).toEqual([
      'heap-profile-4242-2025-09-01T00-00-15.000Z-3700mb.heapprofile',
    ]);

    h.memory.reading = reading(3899);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(1);

    h.memory.reading = reading(3900);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(2);
  });

  it('writes at most 12 profile files per process', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.memory.reading = reading(3600);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();

    for (let i = 0; i < 20; i += 1) {
      h.memory.reading = reading(3800 + i * 200);
      h.clocks.fake.advance(PROFILE_CHECK_MS);
      await handle.whenIdle();
    }

    expect(h.fs.profiles()).toHaveLength(12);
    expect(h.inspector.state.calls.filter((c) => c.method === 'HeapProfiler.getSamplingProfile')).toHaveLength(12);
  });

  it('uses ROTARIS_HEAP_WATCH_PROFILE_MB for the last threshold', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch', ROTARIS_HEAP_WATCH_PROFILE_MB: '3550' });
    h.memory.reading = reading(2000);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(1);

    h.memory.reading = reading(3000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(2);

    h.memory.reading = reading(3549);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(2);

    h.memory.reading = reading(3550);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(3);
  });

  it('logs an invalid threshold override once and keeps watching', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch', ROTARIS_HEAP_WATCH_PROFILE_MB: 'not-a-number' });
    h.memory.reading = reading(2000);
    const handle = startHeapWatch(h.deps);
    expect(handle.active).toBe(true);
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('ROTARIS_HEAP_WATCH_PROFILE_MB');
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(1);
  });
});

describe('heap watch failure containment', () => {
  it('logs an inspector connection failure once and still records the CSV', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.inspector.state.connectError = new Error('inspector unavailable');
    const handle = startHeapWatch(h.deps);
    expect(handle.active).toBe(true);
    expect(h.clocks.state.periods).toHaveLength(2);
    await handle.whenIdle();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('inspector');
    expect(h.fs.files.get(join('/watch', 'host-heap.csv'))).toContain(CSV_HEADER);

    h.memory.reading = reading(2000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.fs.profiles()).toHaveLength(0);
    expect(h.logs).toHaveLength(1);
  });

  it('logs repeated sampling-profile failures once and never throws', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.inspector.state.profileError = new Error('inspector gone');
    h.memory.reading = reading(2000);
    const handle = startHeapWatch(h.deps);
    await handle.whenIdle();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('HeapProfiler.getSamplingProfile');

    h.memory.reading = reading(3000);
    h.clocks.fake.advance(PROFILE_CHECK_MS);
    await handle.whenIdle();
    expect(h.logs).toHaveLength(1);
    expect(h.fs.profiles()).toHaveLength(0);
  });

  it('logs repeated CSV write failures once and never throws', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.fs.failAppend = new Error('disk full');
    const handle = startHeapWatch(h.deps);
    await expect(handle.whenIdle()).resolves.toBeUndefined();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('host-heap.csv');

    h.clocks.fake.advance(CSV_MS);
    await handle.whenIdle();
    expect(h.logs).toHaveLength(1);
    expect(handle.active).toBe(true);
  });

  it('logs a profile write failure once and never throws', async () => {
    const h = harness({ ROTARIS_HEAP_WATCH_DIR: '/watch' });
    h.fs.failWrite = new Error('disk full');
    h.memory.reading = reading(2000);
    const handle = startHeapWatch(h.deps);
    await expect(handle.whenIdle()).resolves.toBeUndefined();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('writing a heap profile');
  });
});
