// Keyboard, gamepad and legacy mouse packets from a viewer share one sequence.
const MISSING_PACKET_WAIT = 110;
const MAX_REPLAY_INTERVAL = 100;

class ScreencastInputQueue {
    constructor() {
        this.nextCounter = 0;
        this.pending = new Map();
        this.running = false;
        this.timer = null;
        this.lastTimestamp = 0;
        this.lastScheduled = 0;
        this.ended = false;
    }

    add(action, counter, timestamp) {
        if( this.ended || counter < this.nextCounter || this.pending.has(counter) ) return;
        this.pending.set(counter, { action, timestamp, received: Date.now() });
        if( counter === this.nextCounter || !this.timer ) this.drain();
    }

    // Finish already received transitions, including releases, before retiring this queue.
    end(onDrained) {
        this.ended = true;
        this.onDrained = onDrained;
        this.drain();
    }

    async drain() {
        if( this.running ) return;
        clearTimeout(this.timer);
        this.timer = null;
        this.running = true;
        try {
            while( this.pending.size ) {
                let event = this.pending.get(this.nextCounter);
                let now = Date.now();
                if( !event ) {
                    let oldest = this.pending.values().next().value;
                    let remaining = oldest.received + MISSING_PACKET_WAIT - now;
                    if( !this.ended && remaining > 0 ) {
                        this.timer = setTimeout(() => this.drain(), remaining);
                        break;
                    }
                    let lowest = Infinity;
                    for( let counter of this.pending.keys() ) lowest = Math.min(lowest, counter);
                    this.nextCounter = lowest;
                    continue;
                }
                // Preserve short presses when down and up arrive in the same network burst.
                if( event.due === undefined ) {
                    let interval = event.timestamp - this.lastTimestamp;
                    event.due = interval > 0 && interval <= MAX_REPLAY_INTERVAL
                        ? Math.max(now, this.lastScheduled + interval) : now;
                }
                if( !this.ended && event.due > now ) {
                    this.timer = setTimeout(() => this.drain(), event.due - now);
                    break;
                }
                this.pending.delete(this.nextCounter++);
                this.lastScheduled = event.due;
                this.lastTimestamp = event.timestamp;
                try {
                    await event.action();
                }
                catch(err) { console.error(err); }
            }
        }
        finally {
            this.running = false;
            if( this.ended && this.onDrained ) this.onDrained();
        }
    }
}

module.exports = ScreencastInputQueue;
