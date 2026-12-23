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
4. **Switching is free.** Changing the style never reloads the player, moves
   the playhead or drops a song from the queue.
5. **Phones can minimize the queue** in every style, and the next song's title
   stays visible while it is.

## Styles

| Style | Idea |
| --- | --- |
| Classic | The current look. |
| Cozy den | The room as a place: wooden radio, window, cat, notebook chat. |
| Record sleeve | The current song fills the screen; the rest is one tap away. |
| Line-up | Who is on, what plays next and at what time. |
| Group chat | Songs are part of the conversation; the player is pinned on top. |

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

## Building it

- The style is one more value in the room's theme, next to `palette`, and an
  unknown or missing value means *Classic*. Older clients ignore it.
- `client/app/room/[id].tsx` first splits into the room's logic and the
  *Classic* layout, with no visible change. Each style is then its own layout
  over the same logic and the same player, queue and chat components.
- One style per pull request or commit, each checked against the list above.
