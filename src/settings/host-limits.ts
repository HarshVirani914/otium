// How gently a job site is read: the limits every host gets unless the user changes them. Owns the
// defaults, which the settings show and the reader falls back to; keeping to them is the reader's.

export interface HostLimits {
  concurrency: number;
  requestsPerSecond: number;
  /** Attempts per request, the first included, before a 403 or 429 is reported. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  timeoutMs: number;
}

export const DEFAULT_LIMITS: HostLimits = {
  concurrency: 2,
  requestsPerSecond: 2,
  maxAttempts: 3,
  baseDelayMs: 2_000,
  maxDelayMs: 30_000,
  timeoutMs: 30_000,
};
