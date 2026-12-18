// A simple counter in KV, for public forms. KV is eventually consistent, so
// this slows abuse down rather than enforcing an exact number.

interface CounterKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

/** Count one use of `key`; true when it's over `max`. The count clears after `seconds` with no use. */
export async function overLimit(kv: CounterKV, key: string, max: number, seconds: number): Promise<boolean> {
  try {
    const count = Number((await kv.get(`ratelimit:${key}`)) ?? 0) + 1;
    if (count > max) return true;
    await kv.put(`ratelimit:${key}`, String(count), { expirationTtl: seconds });
    return false;
  } catch (error) {
    // KV allows one write a second per key. A miscount never costs a real person.
    console.error(`rate limit check failed: ${key}`, error);
    return false;
  }
}
