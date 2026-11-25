/**
 * Small async LRU cache: least-recently-used eviction (by count and optional
 * size), de-duplication of in-flight loads, and short-lived failure memory so
 * an unavailable item isn't re-requested on every render.
 */
export interface AsyncLRUOptions<V> {
    maxEntries: number;
    /** Optional total size budget (in whatever unit `sizeOf` returns). */
    maxSize?: number;
    sizeOf?: (value: V) => number;
    /** How long a failed load is remembered (ms). */
    failureTtlMs?: number;
    now?: () => number;
}

export class AsyncLRU<K, V> {
    private entries = new Map<K, V>(); // insertion order = recency (oldest first)
    private inflight = new Map<K, Promise<V>>();
    private failures = new Map<K, { at: number; error: unknown; ttl: number }>();
    private listeners = new Set<(key: K) => void>();

    constructor(private opts: AsyncLRUOptions<V>) { }

    private now() {
        return (this.opts.now ?? Date.now)();
    }

    /** Cached value (marks it recently used), or undefined. */
    get(key: K): V | undefined {
        const v = this.entries.get(key);
        if (v === undefined) return undefined;
        this.entries.delete(key);
        this.entries.set(key, v);
        return v;
    }

    /** Cached value without touching recency. */
    peek(key: K): V | undefined {
        return this.entries.get(key);
    }

    has(key: K): boolean {
        return this.entries.has(key);
    }

    isLoading(key: K): boolean {
        return this.inflight.has(key);
    }

    /** The remembered failure for `key`, if it hasn't expired. */
    failure(key: K): unknown | undefined {
        const f = this.failures.get(key);
        if (!f) return undefined;
        if (this.now() - f.at >= f.ttl) {
            this.failures.delete(key);
            return undefined;
        }
        return f.error;
    }

    keys(): K[] {
        return [...this.entries.keys()];
    }

    /** Called whenever a load for `key` settles (success or failure). */
    subscribe(listener: (key: K) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /**
     * Cached value, the in-flight load, or a new load via `loader`.
     * A recent failure rejects immediately without calling `loader`.
     * `failureTtlMs` on the error object (if a number) overrides the default TTL.
     */
    load(key: K, loader: () => Promise<V>): Promise<V> {
        const cached = this.get(key);
        if (cached !== undefined) return Promise.resolve(cached);
        const pending = this.inflight.get(key);
        if (pending) return pending;
        const failed = this.failure(key);
        if (failed !== undefined) return Promise.reject(failed);

        const p = (async () => {
            try {
                const value = await loader();
                this.set(key, value);
                return value;
            } catch (error) {
                const custom = (error as { failureTtlMs?: unknown } | null)?.failureTtlMs;
                const ttl = typeof custom === 'number' ? custom : this.opts.failureTtlMs ?? 0;
                if (ttl > 0) this.failures.set(key, { at: this.now(), error, ttl });
                throw error;
            } finally {
                this.inflight.delete(key);
                this.listeners.forEach(l => l(key));
            }
        })();
        this.inflight.set(key, p);
        return p;
    }

    set(key: K, value: V) {
        this.entries.delete(key);
        this.entries.set(key, value);
        this.failures.delete(key);
        this.evict(key);
    }

    delete(key: K) {
        this.entries.delete(key);
    }

    private totalSize(): number {
        const sizeOf = this.opts.sizeOf;
        if (!sizeOf) return 0;
        let total = 0;
        this.entries.forEach(v => { total += sizeOf(v); });
        return total;
    }

    /** Drop least-recently-used entries over budget (never the one just added). */
    private evict(keep: K) {
        const over = () =>
            this.entries.size > this.opts.maxEntries ||
            (this.opts.maxSize !== undefined && this.entries.size > 1 && this.totalSize() > this.opts.maxSize);
        while (over()) {
            const oldest = [...this.entries.keys()].find(k => k !== keep);
            if (oldest === undefined) break;
            this.entries.delete(oldest);
        }
    }
}
