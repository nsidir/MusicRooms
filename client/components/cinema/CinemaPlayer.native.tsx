import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import type { PlayerEvent } from '../../systems/cinema/sync';
import type { CinemaPlayerHandle, CinemaPlayerProps } from './types';

/**
 * Native: an HTML5 <video> inside a WebView (no extra native module needed).
 * The page reports events and its playhead over postMessage; commands go in
 * through injectJavaScript. Android's WebView plays H.264 MKV / MP4; iOS only
 * MP4 / MOV.
 */
/** A JSON literal that is safe inside an inline <script> (no `</script>` break-out). */
const jsLiteral = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

const html = (src: string, poster: string | null | undefined, controls: boolean) => `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain;background:#000}</style>
</head><body>
<video id="v" playsinline webkit-playsinline preload="auto" ${controls ? 'controls' : ''}></video>
<script>
  var v = document.getElementById('v');
  // Set as properties, not attributes: URLs from metadata can't inject markup
  var poster = ${jsLiteral(poster || null)};
  if (poster) v.poster = poster;
  v.src = ${jsLiteral(src)};
  var buffering = false;
  function send(type, extra) {
    var msg = { type: type, t: v.currentTime || 0, d: isFinite(v.duration) ? v.duration : null,
                paused: v.paused, buffering: buffering || v.readyState < 3 };
    for (var k in extra) msg[k] = extra[k];
    window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
  v.addEventListener('loadedmetadata', function(){ send('ready'); });
  v.addEventListener('playing', function(){ buffering = false; send('event', { name: 'playing' }); });
  v.addEventListener('pause', function(){ send('event', { name: 'paused' }); });
  v.addEventListener('seeked', function(){ send('event', { name: 'seeked' }); });
  v.addEventListener('waiting', function(){ buffering = true; send('event', { name: 'waiting' }); });
  v.addEventListener('canplay', function(){ buffering = false; send('event', { name: 'canplay' }); });
  v.addEventListener('ended', function(){ send('event', { name: 'ended' }); });
  v.addEventListener('error', function(){ send('error', { code: v.error ? v.error.code : 0 }); });
  setInterval(function(){ send('time'); }, 400);
  var subtitleUrl = null;
  function setSubtitle(vtt) {
    var old = v.querySelectorAll('track');
    for (var i = 0; i < old.length; i++) old[i].remove();
    if (subtitleUrl) URL.revokeObjectURL(subtitleUrl);
    subtitleUrl = null;
    if (vtt === null) return;
    subtitleUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    var t = document.createElement('track');
    t.kind = 'subtitles'; t.label = 'Subtitles'; t.src = subtitleUrl; t.default = true;
    v.appendChild(t);
    t.track.mode = 'showing';
  }
  window.__cmd = function(c) {
    try {
      if (c.op === 'play') v.play().then(function(){ send('play_result', { ok: true }); }, function(e){ send('play_result', { ok: !!e && e.name === 'AbortError' }); });
      else if (c.op === 'pause') v.pause();
      else if (c.op === 'seek') v.currentTime = Math.max(0, c.value);
      else if (c.op === 'rate') v.playbackRate = c.value;
      else if (c.op === 'muted') v.muted = c.value;
      else if (c.op === 'volume') v.volume = c.value;
      else if (c.op === 'subtitle') setSubtitle(c.value);
      else if (c.op === 'fullscreen') (v.webkitEnterFullscreen || v.requestFullscreen).call(v);
    } catch (e) {}
    send('time');
  };
</script></body></html>`;

interface Snapshot {
    t: number;
    at: number; // Date.now() when `t` was reported
    d: number | null;
    paused: boolean;
    buffering: boolean;
    rate: number;
}

const CinemaPlayer = forwardRef<CinemaPlayerHandle, CinemaPlayerProps>(function CinemaPlayer(
    { src, poster, controls, onReady, onEvent, onError },
    ref
) {
    const webRef = useRef<WebView>(null);
    const snap = useRef<Snapshot>({ t: 0, at: Date.now(), d: null, paused: true, buffering: true, rate: 1 });
    const playWaiters = useRef<((ok: boolean) => void)[]>([]);

    const cmd = (op: string, value?: unknown) =>
        webRef.current?.injectJavaScript(`window.__cmd(${JSON.stringify({ op, value })}); true;`);

    useImperativeHandle(ref, () => ({
        // No reply within 3 s counts as not started; a later 'playing' event clears the tap prompt
        play: () => new Promise<boolean>((resolve) => {
            const done = (ok: boolean) => {
                clearTimeout(timer);
                playWaiters.current = playWaiters.current.filter((w) => w !== done);
                resolve(ok);
            };
            const timer = setTimeout(() => done(false), 3000);
            playWaiters.current.push(done);
            cmd('play');
        }),
        pause: () => cmd('pause'),
        seekTo: (s) => {
            snap.current = { ...snap.current, t: s, at: Date.now() };
            cmd('seek', s);
        },
        setRate: (r) => {
            if (Math.abs(snap.current.rate - r) < 1e-3) return;
            snap.current.rate = r;
            cmd('rate', r);
        },
        // Extrapolate from the last report so the drift check isn't 400 ms stale
        currentTime: () => {
            const s = snap.current;
            return s.paused || s.buffering ? s.t : s.t + ((Date.now() - s.at) / 1000) * s.rate;
        },
        duration: () => snap.current.d,
        isPaused: () => snap.current.paused,
        isBuffering: () => snap.current.buffering,
        setMuted: (m) => cmd('muted', m),
        setVolume: (v) => cmd('volume', Math.min(1, Math.max(0, v))),
        setSubtitle: (vtt) => cmd('subtitle', vtt),
        fullscreen: () => cmd('fullscreen'),
    }), []);

    const onMessage = (e: WebViewMessageEvent) => {
        let msg: any;
        try {
            msg = JSON.parse(e.nativeEvent.data);
        } catch {
            return;
        }
        snap.current = {
            ...snap.current,
            t: Number(msg.t) || 0,
            at: Date.now(),
            d: msg.d ?? null,
            paused: !!msg.paused,
            buffering: !!msg.buffering,
        };
        if (msg.type === 'ready') onReady();
        else if (msg.type === 'event') onEvent(msg.name as PlayerEvent);
        else if (msg.type === 'play_result') playWaiters.current.splice(0).forEach(r => r(!!msg.ok));
        else if (msg.type === 'error') {
            onEvent('error');
            onError(msg.code === 3 || msg.code === 4
                ? "This device can't play this video format. Ask the DJ to pick an MP4 / x264 stream."
                : "The video couldn't be played.");
        }
    };

    const source = useMemo(() => ({ html: html(src, poster, controls) }), [src, poster, controls]);

    return (
        <WebView
            ref={webRef}
            source={source}
            originWhitelist={['*']}
            onMessage={onMessage}
            javaScriptEnabled
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            style={{ flex: 1, backgroundColor: 'black' }}
        />
    );
});

export default CinemaPlayer;
