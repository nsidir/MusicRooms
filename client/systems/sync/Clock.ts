import { socket } from '../../services/socket';

class Clock {
    private offset: number = 0;
    private synced: boolean = false;

    constructor() {
        this.sync();
    }

    public async sync() {
        const start = Date.now();
        socket.emit('sync_time', {}, (response: { serverTime: number }) => {
            const end = Date.now();
            const rtt = end - start;
            // Server time at `end` is serverTime + (rtt / 2)
            // Offset = (serverTime + rtt/2) - end
            const estimatedServerTime = response.serverTime + (rtt / 2);
            this.offset = estimatedServerTime - end;
            this.synced = true;
            console.log(`[Clock] Synced. Offset: ${this.offset}ms, RTT: ${rtt}ms`);
        });
    }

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
