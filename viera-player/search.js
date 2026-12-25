// Fuzzy title search: typos, partial words, missing spaces, roman numerals, Italian/English titles. Same rules as the webOS app, in ES5.
var Search = (function () {
  'use strict';
  var ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
  var NOISE = '8k 4k uhd fhd hd sd hevc x265 x264 h264 h265 1080p 720p 2160p multi sub subs ita eng dual vost';
  var SPECIAL = new RegExp(' (?:(' + Object.keys(ROMAN).join('|') + ')|' + NOISE.replace(/ /g, '|') + ')(?= )', 'g');
  var STOP = set('il lo la i gli le un uno una the a an of di del della dei e and de el l');
  var ACCENTS = { a: /[\u00e0-\u00e5]/g, c: /\u00e7/g, e: /[\u00e8-\u00eb]/g, i: /[\u00ec-\u00ef]/g, n: /\u00f1/g, o: /[\u00f2-\u00f6]/g, u: /[\u00f9-\u00fc]/g };
  var pairs = null; // [Italian, English] lists, built at the first search

  function set(words) { var o = {}; words.split(' ').forEach(function (w) { o[w] = 1; }); return o; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function norm(t) { // String.normalize is missing on the TV
    var r = String(t || '').toLowerCase();
    if (/[\u00e0-\u00ff]/.test(r)) { Object.keys(ACCENTS).forEach(function (k) { r = r.replace(ACCENTS[k], k); }); }
    return r;
  }
  // One title per line -> the same lines as " word word \n". Whole blocks at once: title by title it takes 0.12 ms each on the TV.
  function normLines(titles) {
    return norm(' ' + titles.map(function (t) { return String(t || '').replace(/\n/g, ' '); }).join(' \n ') + ' \n')
      .replace(/[^a-z0-9\n]+/g, ' ').replace(SPECIAL, function (all, roman) { return roman ? ' ' + ROMAN[roman] : ''; });
  }
  function tokens(s) { return normLines([s]).trim().split(' ').filter(Boolean); }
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
  // Many titles in one text: a native indexOf over all of them is far cheaper than testing them one by one.
  // One block per add(): a single growing text would be copied whole at every step.
  function list() { return { blocks: [], n: 0 }; }
  function add(l, titles) {
    var text, starts = [0], from = 0, to;
    if (!titles.length) { return; }
    text = normLines(titles);
    while ((to = text.indexOf('\n', from)) >= 0) { from = to + 1; starts.push(from); }
    l.blocks.push({ text: text, starts: starts, first: l.n });
    l.n += titles.length;
  }
  function blocksFrom(l, i) { return l.blocks.filter(function (b) { return b.first + b.starts.length - 1 > i; }); }
  function line(l, i) {
    var b = blocksFrom(l, i)[0];
    return b.text.slice(b.starts[i - b.first] + 1, b.starts[i - b.first + 1] - 2);
  }
  function find(l, words, from) { // titles, from the given one on, holding at least one of the words as score() wants it
    var out = [], seen = {};
    blocksFrom(l, from).forEach(function (b) {
      words.forEach(function (q) {
        var needle = q.length >= 4 ? q : ' ' + q, i = Math.max(0, from - b.first), at = b.text.indexOf(needle, b.starts[i]);
        while (at >= 0) {
          while (b.starts[i + 1] <= at) { i++; }
          if (!seen[b.first + i]) { seen[b.first + i] = 1; out.push(b.first + i); }
          at = b.text.indexOf(needle, b.starts[i + 1]);
        }
      });
    });
    return out;
  }
  function maybeTypo(q) { // text that typoScore() could accept: a word alike in length and first or second letter, or q written with spaces
    var n = q.length;
    return new RegExp(' (?:' + q.charAt(0) + '[a-z0-9]{' + (n - 3) + '}|[a-z0-9]' + q.charAt(1) + '[a-z0-9]{' + (n - 4) + '})|' + q.split('').join(' ?'), 'g');
  }
  function next(l, re, from) { // first title from the given one on that matches, or the number of titles
    var rest = blocksFrom(l, from), n, b, lo, hi, m, mid;
    for (n = 0; n < rest.length; n++) {
      b = rest[n]; lo = Math.max(0, from - b.first); hi = b.starts.length - 1;
      re.lastIndex = b.starts[lo];
      m = re.exec(b.text);
      if (!m) { continue; }
      while (hi - lo > 1) { mid = (lo + hi) >> 1; if (b.starts[mid] <= m.index) { lo = mid; } else { hi = mid; } }
      return b.first + lo;
    }
    return l.n;
  }
  // The same title in the other language, for the best known films and series that match well.
  function translations(text) {
    var qt = queryTokens(text), out = [], exact = tokens(text).join(' '), s;
    if (qt.join('').length < 4) { return []; }
    if (!pairs) {
      pairs = [list(), list()];
      s = (window.TITLES || '').split('\n').map(function (l) { return l.split('|'); });
      [0, 1].forEach(function (side) { add(pairs[side], s.map(function (p) { return p[side] || ''; })); });
    }
    [0, 1].forEach(function (side) {
      find(pairs[side], qt, 0).forEach(function (i) {
        var title = line(pairs[side], i), other = line(pairs[1 - side], i);
        s = other ? score(qt, title, false) : 0;
        if (s >= 2.4) { out.push([s + (title === exact ? 5 : 0) - i / 6000, other]); }
      });
    });
    return out.sort(function (a, b) { return b[0] - a[0]; }).slice(0, 4).map(function (x) { return x[1]; });
  }
  // Returns a function: title words (tokens joined by a space) -> score, 0 when it does not match.
  function matcher(text) {
    var seen = {}, test, queries = [text].concat(translations(text)).map(queryTokens).filter(function (q) {
      var k = q.join(' ');
      if (!k || has(seen, k)) { return false; }
      seen[k] = 1;
      return true;
    });
    test = function (title) {
      var best = 0;
      queries.forEach(function (q, i) { best = Math.max(best, score(q, title, !i) * (i ? 0.95 : 1)); });
      return best >= 1 ? best : 0;
    };
    // find() with these gives every match, except the typos of a single word. A translation may miss 40% of its words: enough of the longest ones will do.
    test.words = Array.prototype.concat.apply([], queries.map(function (q, i) {
      return i ? q.slice().sort(function (a, b) { return b.length - a.length; }).slice(0, Math.floor(q.length * 0.4) + 1) : q;
    }));
    test.typos = queries.length && queries[0].length === 1 && queries[0][0].length >= 4 ? function (title) { // for the titles find() left out
      var s = score(queries[0], title, true);
      return s >= 1 ? s : 0;
    } : null;
    if (test.typos) { test.maybe = maybeTypo(queries[0][0]); }
    return test;
  }
  return { norm: norm, tokens: tokens, matcher: matcher, list: list, add: add, line: line, find: find, next: next, translations: translations };
}());
