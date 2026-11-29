/**
 * Compatibility layer for the flag lab's original `flags.ts` API (a mutable module singleton). New code should use
 * `requestFlags` / `resolveFlags` from ./registry; the showcase does (see ios-26-ui-showcase/src/runtime/flags.ts).
 */
import { LAB_DEFAULTS, LEGACY_FLAGS, parseSpec, requestFlagsFromEnvironment, type PerfFlags } from './registry';

export type { PerfFlags };
export const DEFAULT_FLAGS: Readonly<PerfFlags> = LAB_DEFAULTS;
export { LEGACY_FLAGS };

export const perfFlags: PerfFlags = { ...DEFAULT_FLAGS };

export function setPerfFlags(patch: Partial<PerfFlags>): PerfFlags { return Object.assign(perfFlags, patch); }
export function resetPerfFlags(): PerfFlags { return Object.assign(perfFlags, DEFAULT_FLAGS); }

/** Same behaviour as the lab's original parser (unknown names ignored). See `parseSpec` to also get them back. */
export function parseFlagSpec(spec: string, base: PerfFlags = DEFAULT_FLAGS): PerfFlags { return parseSpec(spec, base, DEFAULT_FLAGS).flags; }

/** Apply `?perf=` and localStorage overrides to the singleton. Safe outside the browser. */
export function applyFlagsFromEnvironment(): PerfFlags { return Object.assign(perfFlags, requestFlagsFromEnvironment(DEFAULT_FLAGS).flags); }
