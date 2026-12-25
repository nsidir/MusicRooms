/**
 * Which player component is which server deck. A hard switch (a song ending
 * with transitions off, or a skip) stays on the server's deck, whose player
 * would have to load the new song from scratch. On phones the other player
 * has it ready, so the two swap roles (`flipped`) and it starts at once.
 */
export interface DeckSlots {
    /** The current song and its server deck. */
    uid?: string;
    deck: 0 | 1;
    /** uid of the song waiting on the spare player. */
    warm?: string;
    /** Server deck 0 is on player 1, and the other way round. */
    flipped: boolean;
}

/** The slots once `uid` plays on `deck`. A mix changes the deck itself, so nothing swaps then. */
export const slotsFor = (prev: DeckSlots, uid: string | undefined, deck: 0 | 1): DeckSlots => {
    if (prev.uid === uid && prev.deck === deck) return prev;
    const swap = deck === prev.deck && !!uid && prev.warm === uid;
    return { ...prev, uid, deck, flipped: swap ? !prev.flipped : prev.flipped };
};
