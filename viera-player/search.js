// Fuzzy title search: typos, partial words, missing spaces, roman numerals, Italian/English titles. Same rules as the webOS app, in ES5.
var Search = (function () {
  'use strict';
  var ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
  var NOISE = set('8k 4k uhd fhd hd sd hevc x265 x264 h264 h265 1080p 720p 2160p multi sub subs ita eng dual vost');
  var STOP = set('il lo la i gli le un uno una the a an of di del della dei e and de el l');
  var ACCENTS = { a: /[\u00e0-\u00e5]/g, c: /\u00e7/g, e: /[\u00e8-\u00eb]/g, i: /[\u00ec-\u00ef]/g, n: /\u00f1/g, o: /[\u00f2-\u00f6]/g, u: /[\u00f9-\u00fc]/g };
  var pairs = null; // [Italian, English] normalised, built at the first search

  function set(words) { var o = {}; words.split(' ').forEach(function (w) { o[w] = 1; }); return o; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function norm(t) { // String.normalize is missing on the TV
    var r = String(t || '').toLowerCase();
    if (/[\u00e0-\u00ff]/.test(r)) { Object.keys(ACCENTS).forEach(function (k) { r = r.replace(ACCENTS[k], k); }); }
    return r;
  }
  function tokens(s) {
    return norm(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
      .filter(function (t) { return t && !has(NOISE, t); }).map(function (t) { return has(ROMAN, t) ? ROMAN[t] : t; });
  }
  function queryTokens(s) { // drops articles unless there is nothing else ("It" stays searchable)
    var t = tokens(s), m = t.filter(function (w) { return !has(STOP, w); });
    return m.length ? m : t;
  }
  function close(a, b, max) { // edit distance (0-2), or -1 above max
    var i = 0, x = a.length, y = b.length, prev, cur, n, j;
    if (Math.abs(x - y) > max) { return -1; }
    while (i < x && i < y && a.charCodeAt(i) === b.charCodeAt(i)) { i++; }
    while (x > i && y > i && a.charCodeAt(x - 1) === b.charCodeAt(y - 1)) { x--; y--; }
    if (Math.max(x, y) - i <= 1) { return Math.max(x, y) - i; }
    if (max < 2 || Math.max(x, y) - i > 6) { return -1; } // the usual typos stay within a few letters
    a = a.slice(i, x); b = b.slice(i, y);
    for (prev = [], j = 0; j <= b.length; j++) { prev[j] = j; }
    for (n = 1; n <= a.length; n++) {
      cur = [n];
      for (j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(n - 1) === b.charAt(j - 1) ? 0 : 1)); }
      prev = cur;
    }
    return prev[b.length] <= max ? prev[b.length] : -1;
  }
  function typoScore(q, words) {
    var best = 0, i, t, d;
    for (i = 0; i < words.length; i++) {
      t = words[i];
      if (t.length < q.length - 2 || (t.charCodeAt(0) !== q.charCodeAt(0) && t.charCodeAt(1) !== q.charCodeAt(1))) { continue; }
      d = close(q, t, q.length >= 7 ? 2 : 1);
      if (d >= 0) { best = Math.max(best, 2.2 - d * 0.5); }
      else if (t.length > q.length && close(q, t.slice(0, q.length), 1) >= 0) { best = Math.max(best, 1.3); }
    }
    return best || (words.join('').indexOf(q) >= 0 ? 2 : 0); // "spiderman" ~ "Spider-Man"
  }
  // title: normalised words separated by one space. Plain text search first: it is by far the cheapest on 80,000 titles.
  function score(qt, title, typos) {
    var text = ' ' + title + ' ', sum = 0, hits = 0, missing = [], words, i, q, s;
    for (i = 0; i < qt.length; i++) {
      q = qt[i];
      s = text.indexOf(q) < 0 ? 0 : text.indexOf(' ' + q + ' ') >= 0 ? 3 : text.indexOf(' ' + q) >= 0 ? (q.length >= 3 ? 2.5 : 1.5) : q.length >= 4 ? 1.5 : 0;
      if (s) { sum += s; hits++; } else { missing.push(q); }
    }
    if (missing.length && typos && (hits || qt.length === 1)) {
      words = title.split(' ');
      for (i = 0; i < missing.length; i++) {
        s = missing[i].length >= 4 && !/^\d+$/.test(missing[i]) ? typoScore(missing[i], words) : 0; // 2012 is not a typo of 2013
        if (s) { sum += s; hits++; }
      }
    }
    if (!hits || qt.length - hits > qt.length * 0.4) { return 0; }
    s = sum / qt.length * hits / qt.length;
    if (text.lastIndexOf(' ' + qt.join(' ') + ' ', 0) === 0) { s += 1; }
    return s - Math.min(title.split(' ').length, 12) * 0.02;
  }
  // The same title in the other language, for the best known films and series that match well.
  function translations(text) {
    var qt = queryTokens(text), out = [], exact = tokens(text).join(' ');
    if (qt.join('').length < 4) { return []; }
    if (!pairs) { pairs = (window.TITLES || '').split('\n').map(function (l) { return l.split('|').map(function (t) { return tokens(t).join(' '); }); }); }
    pairs.forEach(function (p, i) {
      [0, 1].forEach(function (side) {
        var s;
        if (!p[1 - side] || !p[side]) { return; }
        s = score(qt, p[side], false);
        if (s >= 2.4) { out.push([s + (p[side] === exact ? 5 : 0) - i / 6000, p[1 - side]]); }
      });
    });
    return out.sort(function (a, b) { return b[0] - a[0]; }).slice(0, 4).map(function (x) { return x[1]; });
  }
  // Returns a function: title words (tokens joined by a space) -> score, 0 when it does not match.
  function matcher(text) {
    var seen = {}, queries = [text].concat(translations(text)).map(queryTokens).filter(function (q) {
      var k = q.join(' ');
      if (!k || has(seen, k)) { return false; }
      seen[k] = 1;
      return true;
    });
    return function (title) {
      var best = 0;
      queries.forEach(function (q, i) { best = Math.max(best, score(q, title, !i) * (i ? 0.95 : 1)); });
      return best >= 1 ? best : 0;
    };
  }
  return { norm: norm, tokens: tokens, matcher: matcher, translations: translations };
}());
