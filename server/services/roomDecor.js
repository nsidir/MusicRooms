/*
 * Decorations a room's owner can pick, by style (mirrors the client's
 * systems/room/decor.ts and systems/room/worlds).
 */
const DECORATIONS = {
    den: [
        'window', 'window-spring', 'window-summer', 'window-autumn', 'window-winter', 'gramophone', 'bonsai',
        'books', 'kitten', 'snake', 'clock', 'cactus', 'teapot', 'mug', 'candles', 'puppy', 'monstera', 'lava',
        'records', 'fishbowl', 'succulent', 'photo', 'camera', 'pothos', 'globe', 'snowglobe', 'lavender',
        'pumpkin', 'flowers', 'plant', 'lamp', 'cat', 'fairy', 'bunting', 'lanterns', 'stars', 'ivy',
        'fireflies', 'leaves', 'petals', 'snow'
    ],
    reef: [
        'view-lagoon', 'view-kelp', 'view-wreck', 'view-abyss', 'kelp', 'anchor', 'coral', 'chest', 'fan',
        'castle', 'starfish', 'helmet', 'anemone', 'amphora', 'clam', 'brain', 'wheel', 'clownfish', 'tang',
        'puffer', 'turtle', 'jelly', 'seahorse', 'octopus', 'whale', 'top-kelp', 'top-floats', 'top-shells',
        'top-pearls', 'bubbles', 'plankton', 'minnows'
    ],
    orbit: [
        'view-moon', 'view-mars', 'view-rings', 'view-nebula', 'dish', 'lander', 'crystal', 'robot', 'dome',
        'flag', 'alien', 'cheese', 'rover', 'alienplant', 'telescope', 'spacedog', 'beacon', 'ufo', 'astronaut',
        'satellite', 'saturn', 'comet', 'spacecat', 'top-planets', 'top-leds', 'top-moons', 'top-stars',
        'meteors', 'stardust', 'dust'
    ],
    arcade: [
        'view-sunset', 'view-city', 'view-alley', 'view-pixels', 'cabinet', 'neon-cactus', 'claw', 'soda',
        'pinball', 'skate', 'gumball', 'boombox', 'neon-flamingo', 'tokens', 'jukebox', 'pizza', 'joystick',
        'tinbot', 'ghost', 'invader', 'heart', 'starbit', 'duck', 'pixelcat', 'top-zigzag', 'top-marquee',
        'top-tapes', 'top-pixels', 'pixels', 'notes', 'scan'
    ],
    garden: [
        'view-meadow', 'view-orchard', 'view-greenhouse', 'view-lavender', 'birdhouse', 'gnome', 'hive',
        'birdbath', 'bunny', 'scarecrow', 'barrow', 'toadstool', 'fountain', 'hedgehog', 'lantern', 'picnic',
        'frog', 'can', 'windmill', 'butterfly', 'bee', 'ladybug', 'bluebird', 'dragonfly', 'hummingbird',
        'top-wisteria', 'top-roses', 'top-laundry', 'top-birds', 'petals', 'dandelions', 'leaves', 'fireflies'
    ],
    stage: [
        'view-stadium', 'view-club', 'view-festival', 'view-theatre', 'amps', 'pianist', 'guitarist', 'palm',
        'singer', 'drummer', 'dj', 'bassist', 'firepot', 'saxophonist', 'bigstar', 'fan', 'blimp', 'drone',
        'balloon', 'beachball', 'dove', 'gem', 'top-truss', 'top-disco', 'top-pennants', 'top-curtain',
        'glitter', 'spots', 'soap'
    ],
    lodge: [
        'view-room', 'view-woods', 'view-falls', 'view-diner', 'view-sea', 'sign', 'percolator', 'saturn',
        'chair', 'arm', 'evolved', 'turntable', 'giant', 'venus', 'doppel', 'lamp', 'jumper', 'bob',
        'horse', 'mike', 'woodsman', 'traffic', 'log', 'recorder', 'donuts', 'coffee', 'pie', 'owl', 'ring',
        'heart', 'orb', 'frogmoth', 'corn', 'top-drapes', 'top-firs', 'top-owls', 'top-wires', 'eyes',
        'embers', 'mist'
    ]
};

/**
 * Picks by style on top of `prev`: { [style]: ids }. Known decorations, each
 * once; an empty list is a bare room, a missing style has the client's
 * defaults. A plain array is the Cozy den's (rooms and clients from before
 * the other styles).
 */
const sanitizeDecor = (value, prev = {}) => {
    const byStyle = (v) => (Array.isArray(v) ? { den: v } : v && typeof v === 'object' ? v : {});
    const merged = { ...byStyle(prev), ...byStyle(value) };
    return Object.fromEntries(Object.entries(DECORATIONS)
        .filter(([style]) => Array.isArray(merged[style]))
        .map(([style, ids]) => [style, ids.filter(id => merged[style].includes(id))]));
};

module.exports = { DECORATIONS, sanitizeDecor };
