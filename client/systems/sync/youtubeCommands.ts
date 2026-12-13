/**
 * Injected into react-native-youtube-iframe's WebView (native only).
 *
 * The library sends play / pause / mute / volume / rate from its props as JSON
 * postMessages ({ eventName, meta }), but its hosted player page only matches
 * bare command strings, so none of them reach the player. This listener runs
 * them against the page's global `player`. Android delivers postMessage on
 * `document`, iOS on `window`, so it listens on both.
 */
export const YOUTUBE_COMMANDS_SCRIPT = `(function () {
  if (window.__youtubeCommands) return;
  window.__youtubeCommands = true;
  function run(event) {
    var message;
    try { message = JSON.parse(event.data); } catch (e) { return; }
    var player = window.player;
    if (!message || !player || typeof player.playVideo !== 'function') return;
    var meta = message.meta || {};
    switch (message.eventName) {
      case 'playVideo': player.playVideo(); break;
      case 'pauseVideo': player.pauseVideo(); break;
      case 'muteVideo': player.mute(); break;
      case 'unMuteVideo': player.unMute(); break;
      case 'setVolume': player.setVolume(meta.volume); break;
      case 'setPlaybackRate': player.setPlaybackRate(meta.playbackRate); break;
    }
  }
  document.addEventListener('message', run);
  window.addEventListener('message', run);
})();
true;`;
