/** Pictures of the Cozy den decorations (systems/room/decor.ts), drawn at 3x. */
import type { ImageSourcePropType } from 'react-native';

export const DECOR_ART: Record<string, ImageSourcePropType> = {
    gramophone: require('../../assets/images/den/decor/gramophone.webp'),
    bonsai: require('../../assets/images/den/decor/bonsai.webp'),
    books: require('../../assets/images/den/decor/books.webp'),
    kitten: require('../../assets/images/den/decor/kitten.webp'),
    snake: require('../../assets/images/den/decor/snake.webp'),
    clock: require('../../assets/images/den/decor/clock.webp'),
    cactus: require('../../assets/images/den/decor/cactus.webp'),
    teapot: require('../../assets/images/den/decor/teapot.webp'),
    mug: require('../../assets/images/den/decor/mug.webp'),
    candles: require('../../assets/images/den/decor/candles.webp'),
    puppy: require('../../assets/images/den/decor/puppy.webp'),
    monstera: require('../../assets/images/den/decor/monstera.webp'),
    lava: require('../../assets/images/den/decor/lava.webp'),
    records: require('../../assets/images/den/decor/records.webp'),
    fishbowl: require('../../assets/images/den/decor/fishbowl.webp'),
    succulent: require('../../assets/images/den/decor/succulent.webp'),
    photo: require('../../assets/images/den/decor/photo.webp'),
    camera: require('../../assets/images/den/decor/camera.webp'),
    pothos: require('../../assets/images/den/decor/pothos.webp'),
    globe: require('../../assets/images/den/decor/globe.webp'),
    snowglobe: require('../../assets/images/den/decor/snowglobe.webp'),
    lavender: require('../../assets/images/den/decor/lavender.webp'),
    pumpkin: require('../../assets/images/den/decor/pumpkin.webp'),
    flowers: require('../../assets/images/den/decor/flowers.webp'),
    plant: require('../../assets/images/den/plant.png'),
    lamp: require('../../assets/images/den/decor/lamp.webp'),
    cat: require('../../assets/images/den/cat.png'),
    bunting: require('../../assets/images/den/decor/bunting.webp'),
    lanterns: require('../../assets/images/den/decor/lanterns.webp'),
    stars: require('../../assets/images/den/decor/stars.webp'),
    ivy: require('../../assets/images/den/decor/ivy.webp'),
    fairy: require('../../assets/images/den/decor/fairy.webp'),
};

export const FAIRY_GLOW = [
    require('../../assets/images/den/decor/fairy-a.webp'), require('../../assets/images/den/decor/fairy-b.webp'),
];

/** What drifts through the room, in two shades. */
export const DRIFT_ART: Record<string, ImageSourcePropType[]> = {
    leaves: [require('../../assets/images/den/decor/leaf-a.webp'), require('../../assets/images/den/decor/leaf-b.webp')],
    petals: [require('../../assets/images/den/decor/petal-a.webp'), require('../../assets/images/den/decor/petal-b.webp')],
};

/** The window: what is outside by season, a cloud, and the frame with its curtains over them. */
export const WINDOW_ART = {
    spring: require('../../assets/images/den/decor/view-spring.webp'),
    summer: require('../../assets/images/den/decor/view-summer.webp'),
    autumn: require('../../assets/images/den/decor/view-autumn.webp'),
    winter: require('../../assets/images/den/decor/view-winter.webp'),
    cloud: require('../../assets/images/den/decor/cloud.webp'),
    frame: require('../../assets/images/den/decor/frame.webp'),
};

/** One wisp, over hot drinks. */
export const STEAM_ART: ImageSourcePropType = require('../../assets/images/den/decor/steam.webp');

/** The cat awake: pictures of one size, laid over each other. */
export const CAT_ART = {
    tail: require('../../assets/images/den/decor/cat-tail.webp'),
    body: require('../../assets/images/den/decor/cat-body.webp'),
    head: require('../../assets/images/den/decor/cat-head.webp'),
    lids: require('../../assets/images/den/decor/cat-lids.webp'),
    paw: require('../../assets/images/den/decor/cat-paw.webp'),
    rest: require('../../assets/images/den/decor/cat-rest.webp'),
    yarn: require('../../assets/images/den/decor/yarn.webp'),
};
