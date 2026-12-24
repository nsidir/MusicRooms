/**
 * Track loudness (ITU-R BS.1770 integrated loudness, LUFS) and the gain that
 * matches YouTube's own playback level. YouTube's player turns tracks louder
 * than -14 LUFS down and leaves quieter ones alone; the downloaded audio is
 * not adjusted, so played as is a loud master jumps up by several dB when the
 * engine takes over from the YouTube player.
 */
export interface PcmLike {
    readonly sampleRate: number;
    readonly length: number;
    readonly numberOfChannels: number;
    getChannelData(channel: number): Float32Array;
}

/** YouTube's playback loudness target (LUFS). */
export const TARGET_LUFS = -14;

/** Longest stretch of measuring before yielding (ms), so a long track doesn't freeze the page. */
const SLICE_MS = 30;

/** Blocks quieter than this never count (LUFS). */
const ABSOLUTE_GATE = -70;
/** Blocks this far below the average of the others don't count either (LU). */
const RELATIVE_GATE = -10;

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

/** BS.1770 K-weighting for any sample rate: a high shelf (head), then a high-pass. */
const kWeighting = (sampleRate: number): [Biquad, Biquad] => {
    let k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
    let q = 0.7071752369554196;
    const vh = Math.pow(10, 3.999843853973347 / 20);
    const vb = Math.pow(vh, 0.4996667741545416);
    let a0 = 1 + k / q + k * k;
    const shelf = {
        b0: (vh + (vb * k) / q + k * k) / a0,
        b1: (2 * (k * k - vh)) / a0,
        b2: (vh - (vb * k) / q + k * k) / a0,
        a1: (2 * (k * k - 1)) / a0,
        a2: (1 - k / q + k * k) / a0
    };
    k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
    q = 0.5003270373238773;
    a0 = 1 + k / q + k * k;
    return [shelf, { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 }];
};

/**
 * Sum of squares of the K-weighted samples in [start, end); `state` carries the
 * filters across calls. Kept out of the async function: engines optimize a
 * plain function's loop far better.
 */
const weightedEnergy = (data: Float32Array, start: number, end: number, s: Biquad, h: Biquad, state: Float64Array): number => {
    let [s1, s2, h1, h2] = state;
    let sum = 0;
    for (let n = start; n < end; n++) {
        const x = data[n];
        const y = s.b0 * x + s1;
        s1 = s.b1 * x - s.a1 * y + s2;
        s2 = s.b2 * x - s.a2 * y;
        const z = h.b0 * y + h1;
        h1 = h.b1 * y - h.a1 * z + h2;
        h2 = h.b2 * y - h.a2 * z;
        sum += z * z;
    }
    state[0] = s1;
    state[1] = s2;
    state[2] = h1;
    state[3] = h2;
    return sum;
};

const toLufs = (power: number) => -0.691 + 10 * Math.log10(power);
const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

/** Integrated loudness in LUFS; -Infinity for silence or less than 400 ms of audio. */
export const measureLoudness = async (pcm: PcmLike): Promise<number> => {
    const [s, h] = kWeighting(pcm.sampleRate);
    const hop = Math.round(pcm.sampleRate / 10);
    const hops = Math.floor(pcm.length / hop);
    let sliceStart = Date.now();
    // Mean square of each 100 ms, summed over the channels
    const power = new Array<number>(hops).fill(0);

    for (let c = 0; c < pcm.numberOfChannels; c++) {
        const data = pcm.getChannelData(c);
        const state = new Float64Array(4);
        for (let i = 0; i < hops; i++) {
            if (Date.now() - sliceStart >= SLICE_MS) {
                await new Promise(resolve => setTimeout(resolve, 0));
                sliceStart = Date.now();
            }
            power[i] += weightedEnergy(data, i * hop, (i + 1) * hop, s, h, state) / hop;
        }
    }

    // 400 ms blocks, one every 100 ms
    const blocks: number[] = [];
    for (let i = 3; i < hops; i++) {
        const block = (power[i - 3] + power[i - 2] + power[i - 1] + power[i]) / 4;
        if (toLufs(block) > ABSOLUTE_GATE) blocks.push(block);
    }
    if (!blocks.length) return -Infinity;
    const gate = toLufs(mean(blocks)) + RELATIVE_GATE;
    return toLufs(mean(blocks.filter(b => toLufs(b) > gate)));
};

/** Gain that plays a track of this loudness as loud as YouTube does (never a boost). */
export const loudnessGain = (lufs: number): number => Math.min(1, Math.pow(10, (TARGET_LUFS - lufs) / 20));
