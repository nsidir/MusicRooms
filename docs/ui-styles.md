# UI styles

A room can be shown in different styles. A style changes the layout, type and
surfaces of the room screen. It never changes what the room can do.

## Rules

1. **Styles are additions.** The current look is the *Classic* style: it stays,
   unchanged, and it is the default for new and existing rooms.
2. **Nothing goes missing.** Every control in the list below is reachable in
   every style, on web and on phones, with the same permissions. A control may
   move into a sheet or a menu. Phones stay lean: theater mode and hide chat are
   for web and tablets, since a phone goes full screen when it is turned.
3. **Styles and colours are separate.** The 8 palettes and the background image
   keep working next to the style.
4. **Switching is free.** Changing the style never moves the playhead or drops a
   song from the queue. On phones, going to or from *Group chat* reloads the
   player once (it moves out of the scrolling page); it rejoins at the room's
   position.
5. **Phones can minimize the queue** in every style, and the next song's title
   stays visible while it is.

## Styles

| Style | Idea | Status |
| --- | --- | --- |
| Classic | The current look. | Default |
| Cozy den | The room as a place: wooden radio, notebook queue and chat, decorations the owner picks. | Built |
| Christmas | Classic with string lights, a garland, a tree with gifts and falling snow. | Built |
| Under the sea | An aquarium over a brass hull; tapping the water feeds the fish. | Built |
| Space station | A base over a console; stars can be joined, and tapping the base launches a rocket. | Built |
| Neon arcade | Pixels and neon over a screen; tapping a machine pays out coins. | Built |
| Garden | Six beds everyone plants, waters and picks by tapping them. | Built |
| Live stage | An animal band between speakers; tapping it, the crowd or the backdrop does something, and enough of it ends in fireworks. | Built |
| Black Lodge | A red room with a zigzag floor; twelve lit candles call a spirit. | Built |
| Record sleeve | The current song fills the screen; the rest is one tap away. | Idea |
| Line-up | Who is on, what plays next and at what time. | Idea |
| Group chat | Songs are part of the conversation; the player is pinned on top. | Built |

## Controls every style keeps

- **Listening (everyone):** own volume, theater mode, full screen, hide / show
  chat, tap to listen.
- **Transport (DJ):** play, pause, seek, skip; progress and time for everyone.
- **Adding music:** search a song, paste a link, play it now or add it.
- **Queue:** song menu (move to top / bottom, remove, BPM & key, edit the
  transition), drag to reorder, clear, transition pills between songs.
- **DJ mix:** on / off, Gapless / Crossfade / Automix, crossfade length, match
  tempo, auto-mix the queue, per-song presets, curves and cue points.
- **DJ seat:** who the DJ is, request (approve / deny), steal and its draw,
  leave the seat, the row of seats with several DJs.
- **Personal lists:** my list, save to the account, load, delete a saved list.
- **Cinema:** browse films and series, pick a stream, stop it, subtitles, sync.
- **Chat:** messages, notices, emoji picker, GIFs, images, reactions.
- **People:** the member list, profile popup, follow.
- **Room:** invite code and link, new code, room options, leave, close room.
- **Room options:** visibility, content, hide video, genre, palette, background
  image, personal lists, DJs at a time, how to get the seat.

## How it works

- The style is `theme.style` in the room settings, next to `palette`. A missing
  or unknown value means *Classic*, and older clients ignore it.
- `client/app/room/[id].tsx` renders the status row, the player, the tools
  (mix, queue, lists, search) and the chat as separate parts; a style arranges
  and frames the same parts.
- Shared components take their colours from CSS variables behind Tailwind's
  `white`, `gray-*`, `primary`, `dark` and `surface` (defaults in
  `client/global.css`). The den sets them to wood and paper
  (`client/systems/room/den.ts`). Icons take a colour rather than a class, so
  they use `useIconColors`.
- Decorations are `theme.decor`: a list of ids for each style that has them
  (`{ den: […], reef: […] }`). A plain list is the den's, from before there were
  others; a style that is missing has its defaults. The den's catalogue is
  `client/systems/room/decor.ts`, the worlds' are in `client/systems/room/worlds`,
  and the server mirrors the ids in `server/services/roomDecor.js`. A new one also
  needs a picture (`components/room/decorArt.ts` or `components/room/worlds/art`).
  The owner picks them in the room options, or live with the brush button. The
  den's window follows the viewer's own date and time zone.
- The world styles (`client/components/room/worlds`) put a scene over the player
  and frame it (`WorldFrame`). A scene has no buttons, no text and no
  instructions: what it can do is found by tapping what is in it, and it all
  happens inside the scene, never over the video or the chat. An act is a
  `room_play` event: the server checks it against the style and passes it on to
  everyone. The garden's beds stay in the room (`room_state.garden`), also while
  another style is on; the rest is only seen by who is there. None of it touches
  the playhead or the queue.
- *Christmas* only adds to Classic (`components/room/ChristmasDecor.tsx`): the
  decorations never take a touch, they leave in full screen, and they stand
  still for people who asked their device for less motion.
