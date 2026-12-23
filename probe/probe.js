// ES5: the TV engine is about Firefox 34. Privileged-app CSP forbids inline scripts.
(function () {
  'use strict';
  var BASE = 'https://test-videos.co.uk/vids/bigbuckbunny/';
  var CLIPS = [
    ['mp4 h264', BASE + 'mp4/h264/1080/Big_Buck_Bunny_1080_10s_1MB.mp4'],
    ['mp4 h265', BASE + 'mp4/h265/1080/Big_Buck_Bunny_1080_10s_1MB.mp4'],
    ['mkv h264', BASE + 'mkv/1080/Big_Buck_Bunny_1080_10s_1MB.mkv'],
    ['m3u8', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'],
    ['ts', 'https://test-streams.mux.dev/x36xhzz/url_0/url_462/193039199_mp4_h264_aac_hd_7.ts']
  ];
  var TYPES = ['video/mp4; codecs="avc1.640028,mp4a.40.2"', 'video/mp4; codecs="hvc1.1.6.L120.90"', 'video/x-matroska',
    'video/mp2t', 'application/vnd.apple.mpegurl', 'application/x-mpegURL'];
  var v = document.getElementById('v'), out = document.getElementById('out'), box = document.getElementById('box');
  var R = window.REPORT = { ua: navigator.userAgent, win: innerWidth + 'x' + innerHeight, can: {}, api: {}, video: {}, keys: [], done: false };

  function show() { out.textContent = JSON.stringify(R, null, 1); }
  TYPES.forEach(function (t) { R.can[t] = v.canPlayType(t) || 'no'; });
  R.api.mse = !!window.MediaSource;
  R.api.fetch = !!window.fetch;
  R.api.indexedDB = !!window.indexedDB;
  R.api.audioTracks = !!v.audioTracks;
  try { R.api.systemXHR = new XMLHttpRequest({ mozSystem: true }).mozSystem === true; } catch (e) { R.api.systemXHR = String(e); }

  window.addEventListener('keydown', function (e) {
    R.keys.push(e.key + '=' + e.keyCode);
    if (R.keys.length > 40) { R.keys.shift(); }
    e.preventDefault(); // BACK included, so its code can be read; leave with HOME/EXIT
    show();
  });

  function fps(next) {
    var n = 0, t0 = performance.now();
    (function frame(t) {
      n++;
      box.style.transform = 'translateX(' + (n * 8 % 1000) + 'px)';
      if (t - t0 < 3000 || !t) { requestAnimationFrame(frame); return; }
      R.fps = Math.round(n * 1000 / (t - t0));
      next();
    }());
  }

  function play(i) {
    if (i === CLIPS.length) { R.done = true; show(); return; }
    var name = CLIPS[i][0], ended = false;
    function finish(result) {
      if (ended) { return; }
      ended = true;
      clearInterval(poll); clearTimeout(limit);
      v.onerror = null;
      R.video[name] = result;
      show();
      v.pause(); v.removeAttribute('src'); v.load();
      setTimeout(function () { play(i + 1); }, 500);
    }
    v.onerror = function () { finish('errore ' + (v.error && v.error.code)); };
    var poll = setInterval(function () {
      if (v.currentTime > 2) { finish('ok ' + v.videoWidth + 'x' + v.videoHeight); }
    }, 250);
    var limit = setTimeout(function () { finish('fermo: t=' + v.currentTime + ' ready=' + v.readyState + ' net=' + v.networkState); }, 15000);
    v.src = CLIPS[i][1];
    v.play();
  }
  show();
  fps(function () { play(0); });
}());
