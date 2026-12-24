/*
 * What people do in a room's world style (`room_play` events): feeding fish,
 * joining stars, throwing confetti, looking after the garden, scoring in the
 * arcade. It never touches playback or the queue. Most acts are only passed
 * on; the garden and the arcade's best score are kept in the room.
 */
const PLOTS = 6;
const SEEDS = ['sunflower', 'tulip', 'strawberry', 'pumpkin', 'bluebell'];
/** 0 a seed … 3 in bloom. */
const BLOOM = 3;
/** Earth stays wet this long: the next watering has to wait. */
const WET_MS = 6000;
const MAX_SCORE = 5000;
const STARS = 24;
const LIGHTS = 5;

const int = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

/** Each act: the style it belongs to, and the fields that make it valid. */
const ACTS = {
    feed: { style: 'reef', valid: ({ x }) => Number.isFinite(x) && x >= 0 && x <= 1, fields: ['x'] },
    link: { style: 'orbit', valid: ({ a, b }) => int(a, STARS - 1) && int(b, STARS - 1) && a !== b, fields: ['a', 'b'] },
    launch: { style: 'orbit', valid: () => true, fields: [] },
    score: { style: 'arcade', valid: ({ score }) => int(score, MAX_SCORE) && score > 0, fields: ['score'] },
    plant: { style: 'garden', valid: ({ plot, seed }) => int(plot, PLOTS - 1) && SEEDS.includes(seed), fields: ['plot', 'seed'] },
    water: { style: 'garden', valid: ({ plot }) => int(plot, PLOTS - 1), fields: ['plot'] },
    harvest: { style: 'garden', valid: ({ plot }) => int(plot, PLOTS - 1), fields: ['plot'] },
    confetti: { style: 'stage', valid: () => true, fields: [] },
    flames: { style: 'stage', valid: () => true, fields: [] },
    phones: { style: 'stage', valid: () => true, fields: [] },
    wave: { style: 'stage', valid: () => true, fields: [] },
    light: { style: 'stage', valid: ({ color }) => int(color, LIGHTS - 1), fields: ['color'] }
};

/** Acts that change the room; the others are only passed on. */
const KEPT = ['score', 'plant', 'water', 'harvest'];

/** An act from untrusted input with only its own fields, or null. */
const parseAct = (input) => {
    const act = input && typeof input.act === 'string' && Object.hasOwn(ACTS, input.act) ? ACTS[input.act] : null;
    if (!act || !act.valid(input)) return null;
    return { act: input.act, ...Object.fromEntries(act.fields.map(f => [f, input[f]])) };
};

const styleOf = (act) => ACTS[act].style;

/** Apply a kept act to the room. False = it changes nothing (a taken bed, wet earth, a lower score). */
const applyAct = (room, { act, plot, seed, score }, username, now = Date.now()) => {
    if (act === 'score') {
        if (score <= (room.arcade?.score || 0)) return false;
        room.arcade = { score, name: username };
        return true;
    }
    const garden = room.garden || { plots: Array(PLOTS).fill(null), harvested: 0 };
    const bed = garden.plots[plot];
    if (act === 'plant') {
        if (bed) return false;
        garden.plots[plot] = { seed, stage: 0, wateredAt: 0 };
    } else if (act === 'water') {
        if (!bed || bed.stage >= BLOOM || now - bed.wateredAt < WET_MS) return false;
        garden.plots[plot] = { ...bed, stage: bed.stage + 1, wateredAt: now };
    } else {
        if (!bed || bed.stage < BLOOM) return false;
        garden.plots[plot] = null;
        garden.harvested += 1;
    }
    room.garden = garden;
    return true;
};

module.exports = { KEPT, PLOTS, SEEDS, BLOOM, WET_MS, parseAct, styleOf, applyAct };
