import { socket } from '../../services/socket';

/**
 * Estimates the server clock via NTP-style round trips.
 * Re-syncs on every (re)connect and periodically, keeping the sample
 * with the lowest RTT for the best offset estimate.
 */
class Clock {
    private offset: number = 0;
    private bestRtt: number = Infinity;
    private synced: boolean = false;
    private resyncTimer: ReturnType<typeof setInterval> | null = null;

    constructor() {
        socket.on('connect', () => {
            this.bestRtt = Infinity; // network path may have changed
            this.sync();
        });

        this.resyncTimer = setInterval(() => {
            if (socket.connected) this.sync();
        }, 60_000);
    }

    public sync(samples: number = 3) {
        for (let i = 0; i < samples; i++) {
            setTimeout(() => this.sampleOnce(), i * 250);
        }
    }

    private sampleOnce() {
        const start = Date.now();
        socket.emit('sync_time', {}, (response: { serverTime: number }) => {
            if (!response || typeof response.serverTime !== 'number') return;
            const end = Date.now();
            const rtt = end - start;

            // Keep the tightest measurement (lowest RTT bounds the error best)
            if (rtt <= this.bestRtt) {
                this.bestRtt = rtt;
                this.offset = (response.serverTime + rtt / 2) - end;
                this.synced = true;
                console.log(`[Clock] Synced. Offset: ${this.offset.toFixed(0)}ms, RTT: ${rtt}ms`);
            }
        });
    }

    /** Current estimated server time in ms. */
    public now(): number {
        return Date.now() + this.offset;
    }

    public isSynced(): boolean {
        return this.synced;
    }

    public getOffset(): number {
        return this.offset;
    }
}

export const clock = new Clock();
