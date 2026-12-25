/**
 * The native YouTube player (components/YoutubeEmbed): YouTube's IFrame
 * player API in a WebView. The page is react-native-youtube-iframe's hosted
 * player page (an https origin, which YouTube's embed needs); these scripts
 * and helpers drive it.
 */

/** The player page; `?data=` carries the player's settings as JSON. */
export const EMBED_PAGE_URL = 'https://lonelycpp.github.io/react-native-youtube-iframe/iframe_v2.html';

/**
 * Desktop Chrome: YouTube serves the WebView its desktop player, which
 * autoplays (the user agent react-native-youtube-iframe used on Android).
 */
export const EMBED_USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/77.0.3865.90 Safari/537.36';

/** The page for a player starting on `videoId`, with or without YouTube's own controls. */
export const embedPageUrl = (videoId: string, controls: boolean): string => {
    const data = {
        videoId_s: videoId,
        controls_s: controls ? 1 : 0,
        modestbranding_s: 1,
        rel_s: 0,
        loop_s: 0,
        iv_load_policy: 3,
        // The page's name is inverted: 1 allows fullscreen
        preventFullScreen_s: 1,
        showClosedCaptions_s: 0,
        cc_lang_pref_s: '',
        contentScale_s: 1,
        allowWebViewZoom: false,
    };
    return `${EMBED_PAGE_URL}?data=${encodeURIComponent(JSON.stringify(data))}`;
};

/** IFrame API player states, named as on web (WebMusicPlayer). */
export const EMBED_STATES: Record<string, string> = {
    '-1': 'unstarted',
    '0': 'ended',
    '1': 'playing',
    '2': 'paused',
    '3': 'buffering',
    '5': 'cued',
};

/** IFrame API error codes → the reason strings the sync layer handles. */
export const EMBED_ERRORS: Record<string, string> = {
    '2': 'invalid_parameter',
    '5': 'html5_error',
    '100': 'video_not_found',
    '101': 'embed_not_allowed',
    '150': 'embed_not_allowed',
};

/** Message types the scripts below post (the page itself posts playerReady, playerStateChange, playerError). */
export const EMBED_REPLY = 'musicRoomsReply';
export const EMBED_AD = 'musicRoomsAd';

/**
 * Runs in the player page (main frame): commands and queries from the app,
 * through injectJavaScript, against the page's global `player`. Volume is
 * kept so it can be re-applied: YouTube restores its saved volume and mute
 * when a video loads.
 */
export const EMBED_BRIDGE_SCRIPT = `(function () {
  if (window.__musicRooms) return;
  var volume = 100;
  function player() {
    var p = window.player;
    return p && typeof p.playVideo === 'function' ? p : null;
  }
  function post(data) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(data));
  }
  function nearestRate(p, rate) {
    var rates = (p.getAvailablePlaybackRates && p.getAvailablePlaybackRates()) || [];
    var best = rate;
    for (var i = 0; i < rates.length; i++) {
      if (i === 0 || Math.abs(rates[i] - rate) < Math.abs(best - rate)) best = rates[i];
    }
    return best;
  }
  window.__musicRooms = {
    run: function (cmd, arg) {
      if (cmd === 'volume') volume = arg;
      var p = player();
      if (!p) return;
      try {
        switch (cmd) {
          case 'play': p.playVideo(); break;
          case 'pause': p.pauseVideo(); break;
          case 'volume':
            p.setVolume(volume);
            if (volume <= 0) p.mute(); else p.unMute();
            break;
          case 'seek': p.seekTo(arg, true); break;
          case 'rate':
            var rate = nearestRate(p, arg);
            if (p.getPlaybackRate() !== rate) p.setPlaybackRate(rate);
            break;
          case 'load': p.loadVideoById(arg); break;
          case 'cue': p.cueVideoById(arg); break;
        }
      } catch (e) {}
    },
    get: function (id, what) {
      var p = player();
      var value = null;
      try {
        if (p) value = what === 'duration' ? p.getDuration() : p.getCurrentTime();
      } catch (e) {}
      post({ eventType: '${EMBED_REPLY}', data: { id: id, value: value } });
    }
  };
})();
true;`;

/** JavaScript that runs one bridge command (see EMBED_BRIDGE_SCRIPT). */
export const embedCommand = (cmd: string, arg: unknown = null): string =>
    `window.__musicRooms && window.__musicRooms.run(${JSON.stringify(cmd)}, ${JSON.stringify(arg)}); true;`;

/** JavaScript that asks the player for its time or duration; answered by an EMBED_REPLY message. */
export const embedQuery = (id: number, what: 'time' | 'duration'): string =>
    `window.__musicRooms && window.__musicRooms.get(${id}, ${JSON.stringify(what)}); true;`;

/**
 * Runs at document start in YouTube's own frame (the player iframe):
 * - strips the ads from the player's data (its player response) before the
 *   player reads it, so none are scheduled;
 * - skips any ad that plays anyway, and tells the app while one shows (the
 *   room must not follow an ad's time or states).
 * Does nothing in any other frame.
 */
export const EMBED_NO_ADS_SCRIPT = `(function () {
  if (!/(^|\\.)youtube(-nocookie)?\\.com$/.test(location.hostname)) return;
  if (window.__musicRoomsNoAds) return;
  window.__musicRoomsNoAds = true;

  var AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  function strip(value) {
    try {
      if (value && typeof value === 'object') {
        for (var i = 0; i < AD_KEYS.length; i++) {
          if (Object.prototype.hasOwnProperty.call(value, AD_KEYS[i])) delete value[AD_KEYS[i]];
        }
        if (value.playerResponse && typeof value.playerResponse === 'object') strip(value.playerResponse);
      }
    } catch (e) {}
    return value;
  }
  var parse = JSON.parse;
  JSON.parse = function () { return strip(parse.apply(this, arguments)); };
  if (window.Response && Response.prototype.json) {
    var json = Response.prototype.json;
    Response.prototype.json = function () { return json.apply(this, arguments).then(strip); };
  }

  var showing = false;
  function report(ad) {
    if (ad === showing) return;
    showing = ad;
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify({ eventType: '${EMBED_AD}', data: ad }));
    } catch (e) {}
  }
  setInterval(function () {
    var player = document.querySelector('.html5-video-player');
    var ad = !!player && /(^|\\s)ad-(showing|interrupting)(\\s|$)/.test(player.className);
    report(ad);
    if (!ad) return;
    var skip = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
    if (skip) skip.click();
    var video = player.querySelector('video');
    if (video && isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
      video.currentTime = video.duration;
    }
  }, 250);
})();
true;`;

/**
 * What a player the room holds to its play / pause should be told, given the
 * state it reports (null: leave it). Same rule as the web player's.
 */
export const enforcement = (shouldPlay: boolean, state: string): 'play' | 'pause' | null => {
    if (shouldPlay) return state === 'paused' || state === 'cued' || state === 'unstarted' ? 'play' : null;
    return state === 'playing' || state === 'buffering' ? 'pause' : null;
};

/** Seek lead to start with, and the most a seek is led by (s). */
export const INITIAL_SEEK_LEAD_S = 0.5;
export const MAX_SEEK_LEAD_S = 3;
/** After a seek, and after playback (re)starts, the player's time isn't trusted for this long (ms). */
export const SEEK_SETTLE_MS = 1500;
export const PLAYING_SETTLE_MS = 1000;

/**
 * Paces the sync layer's calls to a native embed. A seek on a phone takes a
 * moment to buffer while the room moves on: checking drift (and seeking
 * again) before it has played would only restart the buffering, every
 * second, and the picture stays black. So drift is only checked while the
 * player plays steadily, and seeks are led by about as long as recent ones
 * took to resume.
 */
export class EmbedPacing {
    /** Last state the player reported. */
    state = 'unstarted';
    /** An ad is showing (reported from YouTube's frame). */
    ad = false;
    /** Seconds a seek is led by while playing. */
    lead = INITIAL_SEEK_LEAD_S;
    /** When the last seek was asked for (ms), 0 = none. */
    seekAt = 0;
    private seekPending = false;
    private playingSince = 0;

    onState(state: string, now: number) {
        if (state === 'playing' && this.state !== 'playing') {
            this.playingSince = now;
            if (this.seekPending) {
                this.seekPending = false;
                // A long gap wasn't the seek (the player was paused, or stalled): ignore it
                const took = (now - this.seekAt) / 1000;
                if (took < MAX_SEEK_LEAD_S * 2) this.lead = Math.min(MAX_SEEK_LEAD_S, (this.lead + took) / 2);
            }
        }
        this.state = state;
    }

    onSeek(now: number) {
        this.seekAt = now;
        this.seekPending = true;
    }

    /** The player's time can be trusted for a drift check. */
    steady(now: number): boolean {
        if (this.ad || this.state !== 'playing') return false;
        if (now - this.playingSince < PLAYING_SETTLE_MS) return false;
        return now - this.seekAt >= SEEK_SETTLE_MS;
    }

    /** A new page / player: nothing is known about it yet (the measured lead is kept). */
    reset() {
        this.state = 'unstarted';
        this.ad = false;
        this.seekAt = 0;
        this.seekPending = false;
        this.playingSince = 0;
    }
}

/**
 * The app is in the background and this player should pause there ("park"):
 * only a player you hear plays on, and only with background playback on.
 */
export const parksInBackground = (active: boolean, backgroundPlayback: boolean, volume: number): boolean =>
    !active && !(backgroundPlayback && volume > 0);
