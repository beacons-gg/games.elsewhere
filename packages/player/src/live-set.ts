/**
 * A set of things kept current by two sources: live deltas, and snapshot reads that take time.
 * Every write carries a sequence number, so a delta that lands while a read is in flight is never
 * undone by the read's older picture. Removals leave a tombstone for the same reason; the next
 * snapshot sweeps them.
 */
export class LiveSet<T> {
  private readonly entries = new Map<string, { value?: T; seenAt: number }>();
  private seq = 0;

  /** The sequence number for a write happening now. Reads take one before they start. */
  tick(): number {
    return ++this.seq;
  }

  /** Add or replace, unless a later write already touched the id. */
  upsert(id: string, value: T, at: number): boolean {
    const current = this.entries.get(id);
    if (current && current.seenAt > at) return false;
    this.entries.set(id, { value, seenAt: at });
    return true;
  }

  /** Remove, unless a later write already touched the id. True when a value was there. */
  remove(id: string, at: number): boolean {
    const current = this.entries.get(id);
    if (current && current.seenAt > at) return false;
    this.entries.set(id, { seenAt: at });
    return current?.value !== undefined;
  }

  /**
   * Apply a snapshot that began at `readStart`: its items are upserted at that time, and anything
   * no write has touched since then is dropped, of what the read `covers` (by default, all of it).
   */
  snapshot(items: Iterable<[string, T]>, readStart: number, covers?: (value: T) => boolean): void {
    for (const [id, value] of items) this.upsert(id, value, readStart);
    for (const [id, entry] of this.entries) {
      if (entry.seenAt >= readStart) continue;
      if (entry.value === undefined || !covers || covers(entry.value)) this.entries.delete(id);
    }
  }

  get(id: string): T | undefined {
    return this.entries.get(id)?.value;
  }

  *values(): IterableIterator<T> {
    for (const entry of this.entries.values()) if (entry.value !== undefined) yield entry.value;
  }
}
