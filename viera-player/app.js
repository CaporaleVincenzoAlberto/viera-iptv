// Viera Player. ES5 only: the TV engine is Firefox 34 (no let, class, arrow-function tooling, fetch).
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function load(k, def) { try { return JSON.parse(localStorage.getItem(k)) || def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { flash('Memoria del televisore piena'); } }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function visible(id, on) { $(id).style.display = on ? 'block' : 'none'; }

  var cfg = load('cfg', null), favs = load('favs', {}), progress = load('progress', {}), hidden = load('hidden', {}), watched = load('watched', {}), marks = load('marks', {});
  var stack = [], video = $('video'), playing = null, form = null, msgTimer, busy = 0;

  function flash(text, sticky) {
    clearTimeout(msgTimer);
    $('msg').textContent = text;
    visible('msg', !!text);
    if (text && !sticky) { msgTimer = setTimeout(function () { visible('msg', false); }, 5000); }
  }

  /* ---------- Xtream API ---------- */

  function request(c, params, cb) {
    var x, job = ++busy, url = c.url + '/player_api.php?username=' + encodeURIComponent(c.user) + '&password=' + encodeURIComponent(c.pass) + params;
    try { x = new XMLHttpRequest({ mozSystem: true }); } catch (e) { x = new XMLHttpRequest(); }
    flash('Caricamento...', true);
    try { x.open('GET', url); } catch (e) { flash('Indirizzo del server non valido'); return; }
    x.timeout = 20000;
    x.onloadend = function () {
      var data = null;
      if (job !== busy) { return; } // the user moved on
      try { data = JSON.parse(x.responseText); } catch (e) {}
      if (x.status !== 200 || !data) { flash('Il server non risponde correttamente' + (x.status ? ' (HTTP ' + x.status + ')' : '')); return; }
      flash('');
      cb(data);
    };
    x.send();
  }
  function api(action, extra, cb) { request(cfg, '&action=' + action + (extra || ''), cb); }
  function streamUrl(it) { return [cfg.url, it.kind, encodeURIComponent(cfg.user), encodeURIComponent(cfg.pass), it.id + '.' + it.ext].join('/'); }

  function toItem(kind, r) {
    if (kind === 'live') { return { key: 'live:' + r.stream_id, kind: 'live', id: r.stream_id, ext: 'm3u8', title: r.name, img: r.stream_icon }; }
    if (kind === 'series') { return { key: 'show:' + r.series_id, kind: 'show', id: r.series_id, title: r.name, img: r.cover, plot: r.plot }; }
    return { key: 'movie:' + r.stream_id, kind: 'movie', id: r.stream_id, ext: r.container_extension || 'mp4', title: r.name, img: r.stream_icon };
  }

  // Servers often leave is_adult at 0: the category name is what tells.
  var ADULT = /\b(adult[oi]?|adults|xxx|porn\w*|erotic\w*|sex\w*)\b|\b18\s*\+|\+\s*18\b/i, showAdult = load('adult', false), adultCats = {}; // adultCats: kind -> { category id: 1 }
  function learnAdult(kind, cats) {
    var ids = adultCats[kind] = {};
    arr(cats).forEach(function (c) { if (ADULT.test(c.category_name)) { ids[c.category_id] = 1; } });
  }
  function allowed(kind, r) {
    var ids = adultCats[kind] || {};
    return showAdult || !(String(r.is_adult) === '1' || ids[r.category_id] || arr(r.category_ids).some(function (id) { return ids[id]; }));
  }

  /* ---------- Paged view: every browsing screen is one of these ---------- */

  // view: { title, info, img, entries: [{ label, img, item, icon, bar, ok }], posters, logos, note, refresh }
  function push(view) { view.sel = 0; stack.push(view); render(); }
  function top() { return stack[stack.length - 1]; }
  function cols(v) { return v.search ? 5 : v.posters ? 7 : 3; }
  function perPage(v) { return v.search ? 10 : v.logos ? 21 : v.posters ? 14 : v.info ? 12 : 21; }

  function render() {
    var v = top(), n;
    if (v.refresh) { v.refresh(v); }
    v.sel = Math.max(0, Math.min(v.sel, v.entries.length - 1));
    n = perPage(v);
    v.first = Math.floor(v.sel / n) * n;
    clearGrid();
    $('title').textContent = v.title;
    $('info').textContent = v.info || '';
    $('cover').style.display = v.img ? 'block' : 'none';
    $('cover').style.backgroundImage = '';
    if (v.img) { cover($('cover'), v.img); }
    $('browse').className = v.search ? 'searching' : '';
    if (v.search) { drawKeys(v); }
    fill(v);
    mark();
  }
  function cells() { return $('grid').querySelectorAll('.cell'); }
  function fill(v) { // adds the cells still missing from the current page
    var i, e;
    for (i = v.first + cells().length; i < Math.min(v.first + perPage(v), v.entries.length); i++) {
      e = v.entries[i];
      if (e.head) { $('grid').appendChild(el('div', 'head', e.head)); }
      $('grid').appendChild(cell(e, v));
    }
  }
  function el(tag, cls, text) {
    var d = document.createElement(tag);
    d.className = cls;
    d.textContent = text || '';
    return d;
  }
  var pics = []; // covers asked for the current page
  function clearGrid() { // also drops the downloads still running: fast scrolling would queue hundreds of them
    pics.forEach(function (img) { img.onload = img.onerror = null; if (!img.complete) { img.removeAttribute('src'); } });
    pics = [];
    $('grid').textContent = '';
  }
  function cover(box, url) { // shows the picture once loaded; without one the initial stays visible
    var img = new Image();
    if (!/^https?:/.test(url || '')) { return; }
    pics.push(img);
    img.onload = function () { box.style.backgroundImage = 'url("' + img.src.replace(/"/g, '%22') + '")'; box.classList.add('loaded'); };
    img.onerror = function () { // the TV does not trust recent certificate authorities (Let's Encrypt): retry without TLS
      if (/^https:/.test(img.src)) { img.src = img.src.replace(/^https:/, 'http:'); }
    };
    img.src = url.replace(/^https?:(\/\/image\.tmdb\.org\/t\/p\/)[^\/]+\//, 'http:$1w185/');
  }
  function icon(path) {
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    p.setAttribute('d', path);
    svg.appendChild(p);
    return svg;
  }
  function cell(e, v) {
    var d, pic, bar;
    if (e.icon) {
      d = el('div', 'cell tile');
      d.appendChild(icon(e.icon));
      d.appendChild(el('span', '', e.label));
      return d;
    }
    if (!v.posters) { return el('div', 'cell text', e.label); }
    d = el('div', 'cell ' + (v.logos ? 'logo' : 'poster'));
    pic = el('div', 'pic' + (e.item && e.item.kind === 'live' ? ' contain' : ''), String(e.label || '').charAt(0));
    d.appendChild(pic);
    cover(pic, e.img);
    if (e.bar) {
      bar = el('div', 'seen');
      bar.style.width = Math.min(100, e.bar * 100) + '%';
      d.appendChild(bar);
    }
    d.appendChild(el('span', '', (e.item && favs[e.item.key] ? '\u2605 ' : '') + (e.item && watched[e.item.key] ? '\u2713 ' : '') + e.label));
    return d;
  }
  function mark() {
    var v = top(), all = cells(), i;
    for (i = 0; i < all.length; i++) { all[i].classList.toggle('sel', v.first + i === v.sel && v.zone !== 'keys'); }
    $('foot').textContent = ((v.note ? v.note + '      ' : '') + (v.entries.length ? (v.home ? '' : (v.sel + 1) + ' / ' + v.entries.length) + (v.posters ? '      Giallo: preferiti      Blu: scheda' : '') : v.note ? '' : 'Nessun elemento')).trim();
  }
  function move(delta) {
    var v = top(), to = v.sel + delta, last = v.entries.length - 1;
    if (to > last && Math.floor(last / cols(v)) > Math.floor(v.sel / cols(v))) { to = last; } // short last row
    if (to < 0 || to > last) { return; }
    v.sel = to;
    if (Math.floor(to / perPage(v)) * perPage(v) === v.first) { mark(); } else { render(); }
  }
  function back() {
    if (busy && $('msg').textContent) { busy++; flash(''); }
    if (stack.length > 1) { stack.pop(); render(); } else { window.close(); }
  }

  /* ---------- Screens ---------- */

  function byDate(map) { return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.ts - a.ts; }); }
  function entry(it, siblings) {
    return { label: it.title, img: it.img, item: it, ok: function () {
      if (it.kind === 'show') { show(it); } else if (progress[it.key]) { resume(progress[it.key]); } else { play(it, { queue: siblings }); }
    } };
  }
  function toggleFav(it) {
    if (!it) { return; }
    if (favs[it.key]) { delete favs[it.key]; } else {
      favs[it.key] = { key: it.key, kind: it.kind, id: it.id, ext: it.ext, title: it.title, img: it.img, ts: Date.now() };
    }
    save('favs', favs);
    flash(favs[it.key] ? '\u2605 Aggiunto ai preferiti' : 'Tolto dai preferiti');
    if (!playing) { render(); }
  }

  var ICONS = {
    search: 'M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
    tv: 'M2 4h20v14H2zm2 2v10h16V6zM8 20h8v2H8z',
    film: 'M2 4h20v16H2zm2 2v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM18 6v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM8 6v12h8V6z',
    series: 'M4 2h16v2H4zM3 6h18v2H3zM2 10h20v12H2zm8 3v6l5-3z',
    resume: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 3v6l5 3 1-1.700-4-2.300V7z',
    star: 'M12 2l3 6.900 7.500.700-5.700 5 1.700 7.400L12 18.100 5.500 22l1.700-7.400-5.700-5L9 8.900z',
    user: 'M12 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM2 22c0-5 4-8 10-8s10 3 10 8z'
  };
  function continued(p) {
    var it = p.show || p.item;
    return { label: p.show ? p.show.title + ' - ' + p.item.title : p.item.title, img: it.img, item: it, bar: p.d ? p.t / p.d : 0, ok: function () { resume(p); } };
  }
  function home() {
    var tiles = [
      { label: 'Cerca', icon: ICONS.search, ok: function () { openSearch('Cerca canali, film e serie'); } },
      { label: 'TV in diretta', icon: ICONS.tv, ok: function () { categories('TV in diretta', 'live', 'get_live_categories', 'get_live_streams'); } },
      { label: 'Film', icon: ICONS.film, ok: function () { categories('Film', 'movie', 'get_vod_categories', 'get_vod_streams'); } },
      { label: 'Serie TV', icon: ICONS.series, ok: function () { categories('Serie TV', 'series', 'get_series_categories', 'get_series'); } },
      { label: 'Continua', icon: ICONS.resume, ok: function () {
        push({ title: 'Continua a guardare', posters: true, refresh: function (v) { v.entries = byDate(progress).map(continued); } });
      } },
      { label: 'Preferiti', icon: ICONS.star, ok: function () {
        push({ title: 'Preferiti', posters: true, refresh: function (v) {
          var list = byDate(favs), live = list.filter(function (x) { return x.kind === 'live'; });
          v.entries = list.map(function (it) { return entry(it, live); });
        } });
      } },
      { label: 'Account', icon: ICONS.user, ok: function () {
        push({ title: 'Account', refresh: function (v) {
          var n = Object.keys(hidden).length;
          v.entries = [{ label: 'Cambia accesso', ok: login }, { label: 'Prova telecomando', ok: function () {
            push({ title: 'Prova telecomando', keyTest: true, info: 'Premi i tasti da provare: qui compare il codice di quelli che il televisore passa all\'app.\nIndietro per uscire.\n', note: ' ', entries: [] });
          } }];
          v.entries.push({ label: 'Contenuti per adulti: ' + (showAdult ? 'visibili' : 'nascosti'), ok: function () {
            showAdult = !showAdult;
            save('adult', showAdult);
            dropIndex();
            render();
          } });
          if (n) { v.entries.push({ label: 'Mostra di nuovo i nascosti (' + n + ')', ok: function () { hidden = {}; save('hidden', hidden); render(); } }); }
        } });
      } }
    ];
    stack = [];
    push({ title: 'Viera Player', home: true, posters: true, refresh: function (v) {
      var recent = byDate(progress).slice(0, 7).map(continued);
      if (recent[0]) { recent[0].head = 'Continua a guardare'; }
      v.entries = tiles.concat(recent);
    } });
  }

  /* ---------- Search in the whole catalogue ---------- */

  // The film list can exceed 30 MB: it is read in chunks, keeping one short line per title, so it never sits in memory whole.
  var index = {}, loaded = {}, loader = null, matchTimer; // index: kind -> { rows, words }, kept until the app closes
  var LISTS = [['live', 'get_live_streams', 'get_live_categories'], ['series', 'get_series', 'get_series_categories'], ['movie', 'get_vod_streams', 'get_vod_categories']];
  var section = ''; // the only kind to search, empty for the whole catalogue
  function wanted() { return LISTS.filter(function (l) { return !section || l[0] === section; }); }

  function toLine(kind, r) {
    var it = toItem(kind, r);
    return [it.id, it.ext || '', it.img || '', String(it.title || '').replace(/\t/g, ' ')].join('\t');
  }
  function fromLine(kind, line) {
    var f = line.split('\t');
    return toItem(kind, { stream_id: f[0], series_id: f[0], container_extension: f[1], stream_icon: f[2], cover: f[2], name: f[3] });
  }
  // Reading the lists leaves over 200 MB of garbage that the TV does not collect while idle. Closing a document makes the engine
  // collect a few seconds later: measured on the TV, 256 -> 26 MB.
  var tidied = 0;
  function tidy(now) {
    var f;
    if (!now && Date.now() - tidied < 2000) { return; }
    tidied = Date.now();
    f = document.createElement('iframe');
    f.style.display = 'none';
    document.body.appendChild(f);
    document.body.removeChild(f);
  }
  function readCategories(kind, action, done) { // returns the function that stops it
    var x;
    try { x = new XMLHttpRequest({ mozSystem: true }); } catch (e) { x = new XMLHttpRequest(); }
    x.open('GET', cfg.url + '/player_api.php?username=' + encodeURIComponent(cfg.user) + '&password=' + encodeURIComponent(cfg.pass) + '&action=' + action);
    x.timeout = 20000;
    x.onloadend = function () {
      var cats = null;
      try { cats = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 200 && Array.isArray(cats)) { learnAdult(kind, cats); done(true); } else { done(false); }
    };
    x.send();
    return function () { x.onloadend = null; x.abort(); };
  }
  function readList(kind, action, onLines, done) { // returns the function that stops it
    var x, tail = '', seen = 0, chunked, parts = [], next = 0, held = '', lines = [], flushed = Date.now(), ended = false, status, timer = null;
    try { x = new XMLHttpRequest({ mozSystem: true }); } catch (e) { x = new XMLHttpRequest(); }
    x.open('GET', cfg.url + '/player_api.php?username=' + encodeURIComponent(cfg.user) + '&password=' + encodeURIComponent(cfg.pass) + '&action=' + action);
    try { x.responseType = 'moz-chunked-text'; } catch (e) {}
    chunked = x.responseType === 'moz-chunked-text';
    function take(last) {
      var text = chunked ? (last ? '' : x.response || '') : x.responseText.slice(seen), more;
      if (!chunked) { seen += text.length; }
      more = (tail + text).split(/\},\s*\{/);
      tail = last ? '' : more.pop();
      parts = parts.slice(next).concat(more); next = 0;
      if (timer === null) { timer = setTimeout(parse, 0); }
    }
    function parse() { // in short steps, so the remote keeps answering
      var until = Date.now() + 40, body, r;
      timer = null;
      while (next < parts.length && Date.now() < until) {
        body = (held ? held + '},{' : '') + parts[next++].replace(/^\s*\[\s*\{/, '').replace(/\}\s*\]\s*$/, '');
        try { r = JSON.parse('{' + body + '}'); held = ''; } catch (e) { held = body.length < 100000 ? body : ''; continue; } // separator inside a text: glue to the next part
        if ((r.stream_id !== undefined || r.series_id !== undefined) && allowed(kind, r)) { lines.push(toLine(kind, r)); }
      }
      if (next < parts.length) { timer = setTimeout(parse, 0); }
      else { parts = []; next = 0; }
      if (lines.length > 2000 || (lines.length && Date.now() - flushed > 1000) || (ended && !parts.length)) { onLines(lines); lines = []; flushed = Date.now(); tidy(); }
      if (ended && !parts.length) { done(status === 200); tidy(true); }
    }
    x.onprogress = function () { take(false); };
    x.onload = function () { ended = true; status = x.status; take(true); };
    x.timeout = 120000; // a stuck server must not hold the connection for ever
    x.onerror = x.ontimeout = function () { clearTimeout(timer); done(false); };
    x.send();
    return function () { x.onprogress = x.onload = x.onerror = x.ontimeout = null; x.abort(); clearTimeout(timer); };
  }
  function source(items) { return extend({ rows: [], words: Search.list() }, items, items.map(function (it) { return it.title; })); }
  function extend(src, rows, titles) {
    rows.forEach(function (r) { src.rows.push(r); });
    Search.add(src.words, titles);
    return src;
  }
  function loadIndex() { // one list after the other, smallest first
    var next = wanted().filter(function (l) { return !loaded[l[0]]; })[0], kind, job;
    if (loader || !next) { return; }
    kind = next[0];
    index[kind] = source([]);
    function finish(ok) {
      if (loader !== job) { return; }
      loader = null;
      loaded[kind] = ok ? 'ok' : 'failed'; // a failed list is asked again when the search is reopened
      if (searchView()) { searchView().resort = true; } // the list is complete: best matches first, once
      loadIndex();
      matchMore();
    }
    job = loader = { kind: kind };
    job.stop = readCategories(kind, next[2], function (ok) { // first: they tell which titles to leave out
      if (!ok) { finish(false); return; }
      job.stop = readList(kind, next[1], function (more) {
        extend(index[kind], more, more.map(function (l) { return l.slice(l.lastIndexOf('\t') + 1); }));
        matchMore();
      }, finish);
    });
  }
  function stopSearch() {
    if (loader) { loader.stop(); delete index[loader.kind]; loader = null; tidy(true); }
  }
  function dropIndex() { stopSearch(); index = {}; loaded = {}; tidy(true); }

  /* ---------- Search screen: own keyboard, because the TV one takes all the keys while it is open ---------- */

  var KEYS = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('').concat(['Spazio', 'Cancella', 'Svuota']); // 6 per row, the last three are double
  function searchView() { return stack.filter(function (v) { return v.search; }).pop(); }

  function openSearch(title, items, kind) { // items: search only there; kind: in that whole section; otherwise in the whole catalogue
    if (!items) {
      section = kind || '';
      if (kind && loader && loader.kind !== kind) { stopSearch(); } // do not wait for another section's list
    }
    LISTS.forEach(function (l) { if (loaded[l[0]] === 'failed') { loaded[l[0]] = ''; } });
    var view = { title: title, search: true, posters: true, zone: 'keys', key: 0, q: '', items: items && source(items), list: [], entries: [], refresh: function (v) {
      var live;
      if (!v.pending) { arrange(v); }
      live = v.list.filter(function (it) { return it.kind === 'live'; });
      v.entries = v.list.filter(function (it) { return !hidden[it.key]; }).map(function (it) { return entry(it, live); });
      v.note = v.q.trim().length < 2 ? 'Scrivi almeno 2 lettere' : v.busy || (!items && loader) ? 'Ricerca in corso...'
        : !items && wanted().some(function (l) { return loaded[l[0]] !== 'ok'; }) ? 'Ricerca incompleta' : v.list.length ? '' : 'Nessun risultato';
    } };
    restart(view);
    push(view);
    if (!items) { loadIndex(); }
  }
  // found: { kind, i, s }, taken: how many are already in list, the items shown. New results go below, so what is on screen stays put;
  // everything is sorted again only for a new query, or when a list has just been read and the user is still on the keyboard.
  function restart(v) { v.found = []; v.taken = 0; v.pos = {}; v.typoPos = {}; v.queue = []; v.next = 0; v.hit = {}; v.typos = []; v.test = null; v.pending = true; }
  function sourceOf(v, kind) { return v.items || index[kind]; }
  function arrange(v) {
    var fresh = v.resort && v.zone === 'keys', add;
    if (fresh) { v.list = []; v.seen = {}; v.taken = 0; v.resort = false; }
    add = v.found.slice(v.taken).sort(function (a, b) { return b.s - a.s; });
    v.taken = v.found.length;
    add.forEach(function (f) {
      var src = sourceOf(v, f.kind), it, k;
      if (v.list.length >= 300 || !src) { return; }
      it = v.items ? src.rows[f.i] : fromLine(f.kind, src.rows[f.i]);
      k = it.kind + Search.norm(it.title).replace(/\s+/g, ' '); // the same title is often listed in several categories
      if (!v.seen[k]) { v.seen[k] = 1; v.list.push(it); }
    });
  }
  function typed(v, q) {
    restart(v);
    v.q = q;
    v.busy = q.trim().length > 1;
    if (!v.busy) { v.list = []; }
    drawKeys(v);
    if (!v.items) { loadIndex(); }
    clearTimeout(matchTimer);
    matchTimer = setTimeout(matchMore, 250); // wait for a pause in typing; the previous results stay until the new ones are ready
    showFound(v);
  }
  function matchMore() { // in short steps, so the remote keeps answering
    var v = searchView(), until = Date.now() + 30, kinds, f, more = false;
    clearTimeout(matchTimer);
    if (!v || v.q.trim().length < 2) { return; }
    if (playing) { matchTimer = setTimeout(matchMore, 1000); return; } // leave the processor to the video
    v.test = v.test || Search.matcher(v.q.trim());
    kinds = v.items ? ['items'] : wanted().map(function (l) { return l[0]; }).filter(function (k) { return index[k]; });
    kinds.forEach(function (kind) {
      var src = sourceOf(v, kind);
      Search.find(src.words, v.test.words, v.pos[kind] || 0).forEach(function (i) { v.queue.push({ kind: kind, i: i }); });
      v.pos[kind] = src.rows.length;
    });
    while (v.next < v.queue.length && Date.now() < until) {
      f = v.queue[v.next++];
      f.s = sourceOf(v, f.kind) ? v.test(Search.line(sourceOf(v, f.kind).words, f.i)) : 0;
      if (f.s) { v.found.push(f); v.hit[f.kind + f.i] = 1; }
    }
    if (v.next < v.queue.length) { matchTimer = setTimeout(matchMore, 0); return; }
    v.queue = []; v.next = 0;
    if (v.pending) { // first complete answer to this query
      v.pending = false;
      v.zone = 'keys'; v.resort = true; v.sel = v.first = 0;
      drawKeys(v);
      v.busy = !!v.test.typos;
      showFound(v);
    }
    if (v.test.typos) {
      kinds.forEach(function (kind) {
        var src = sourceOf(v, kind), i = v.typoPos[kind] || 0, s;
        while (i < src.rows.length && Date.now() < until && (i = Search.next(src.words, v.test.maybe, i)) < src.rows.length) {
          s = v.hit[kind + i] ? 0 : v.test.typos(Search.line(src.words, i));
          if (s) { v.typos.push({ kind: kind, i: i, s: s }); }
          i++;
        }
        v.typoPos[kind] = i;
        more = more || i < src.rows.length;
      });
    }
    if (more) { matchTimer = setTimeout(matchMore, 0); return; }
    v.found = v.found.concat(v.typos); v.typos = [];
    v.busy = false;
    showFound(v);
  }
  function showFound(v) {
    var before, after;
    function page() { return v.entries.slice(v.first, v.first + perPage(v)).map(function (e) { return e.item.key + ' '; }).join(''); }
    if (top() !== v || playing || form) { return; }
    before = page();
    v.refresh(v);
    v.sel = Math.max(0, Math.min(v.sel, v.entries.length - 1));
    after = page();
    if (after.indexOf(before) !== 0 || !before) { clearGrid(); } // keep the covers already on screen
    fill(v);
    mark();
  }
  function drawKeys(v) {
    $('query').textContent = v.q || 'Scrivi un titolo';
    var box = $('keys'), i;
    if (!box.firstChild) { KEYS.forEach(function (k) { box.appendChild(el('div', 'key' + (k.length > 1 ? ' wide' : ''), k)); }); }
    for (i = 0; i < KEYS.length; i++) { box.childNodes[i].classList.toggle('sel', v.zone === 'keys' && i === v.key); } // rebuilding them all repaints the whole keyboard
  }
  function searchKey(k, v) { // returns false when the results grid should handle the key
    var i = v.key, row = Math.floor(i / 6);
    if (v.zone !== 'keys') {
      if (k !== 'Back' && k !== 'Escape' && !(k === 'Left' && v.sel % 5 === 0)) { return false; }
      v.zone = 'keys';
      drawKeys(v); mark();
      return true;
    }
    if (k === 'Enter') {
      if (KEYS[i] === 'Cancella') { typed(v, v.q.slice(0, -1)); }
      else if (KEYS[i] === 'Svuota') { typed(v, ''); }
      else { typed(v, v.q + (KEYS[i] === 'Spazio' ? ' ' : KEYS[i])); }
      return true;
    }
    if (k === 'Right' && (i === 38 || (i < 36 && i % 6 === 5))) {
      if (!v.entries.length) { return true; }
      v.zone = 'grid';
      mark();
    }
    else if (k === 'Right') { v.key++; }
    else if (k === 'Left') { if (i % 6) { v.key--; } }
    else if (k === 'Up') { v.key = i > 35 ? 30 + (i - 36) * 2 : row ? i - 6 : i; }
    else if (k === 'Down') { v.key = i > 35 ? i : row === 5 ? 36 + Math.floor((i - 30) / 2) : i + 6; }
    else { return k !== 'Back' && k !== 'Escape'; }
    drawKeys(v);
    return true;
  }

  function categories(title, kind, catAction, listAction) {
    api(catAction, '', function (cats) {
      var search = { label: 'Cerca in tutta la sezione', ok: function () { openSearch('Cerca: ' + title, null, kind); } };
      learnAdult(kind, cats);
      push({ title: title, entries: [search].concat(arr(cats).filter(function (c) { return showAdult || !adultCats[kind][c.category_id]; }).map(function (c) {
        return { label: c.category_name, ok: function () {
          api(listAction, '&category_id=' + encodeURIComponent(c.category_id), function (list) {
            itemList(c.category_name, arr(list).filter(function (r) { return allowed(kind, r); }).map(function (r) { return toItem(kind, r); }));
          });
        } };
      })) });
    });
  }

  function itemList(title, all) {
    push({ title: title, posters: true, logos: !!all[0] && all[0].kind === 'live', refresh: function (v) {
      var items = all.filter(function (it) { return !hidden[it.key]; });
      v.entries = items.map(function (it) { return entry(it, items); });
      v.entries.unshift({ label: 'Cerca in questa categoria', ok: function () { openSearch('Cerca in ' + title, all); } });
    } });
  }

  function setWatched(it, on) {
    if (on) { watched[it.key] = Date.now(); } else { delete watched[it.key]; }
    save('watched', watched);
  }
  function toggleWatched(it) { // green key, films and episodes
    if (!it || it.kind === 'live' || it.kind === 'show') { return; }
    setWatched(it, !watched[it.key]);
    flash(watched[it.key] ? '\u2713 Segnato come visto' : 'Segnato come non visto');
    render();
  }

  function favEntry(it) { return { label: favs[it.key] ? 'Togli dai preferiti' : 'Aggiungi ai preferiti', ok: function () { toggleFav(it); } }; }

  function detail(it) { // blue key
    if (!it || it.kind === 'live') { return; }
    if (it.kind === 'show') { show(it); return; }
    api('get_vod_info', '&vod_id=' + encodeURIComponent(it.id), function (d) {
      var i = d.info || {};
      push({ title: it.title, img: it.img, info: [i.releasedate, i.genre, i.duration].filter(Boolean).join(' - ') + '\n' + (i.plot || i.description || ''), refresh: function (v) {
        var p = progress[it.key];
        v.entries = [{ label: 'Guarda dall\'inizio', ok: function () { play(it, {}); } }, favEntry(it)];
        if (p) { v.entries.unshift({ label: 'Riprendi da ' + clock(p.t), ok: function () { resume(p); } }); }
      } });
    });
  }

  function episodes(showItem, cb) { // flat list in viewing order
    api('get_series_info', '&series_id=' + encodeURIComponent(showItem.id), function (d) {
      var all = [], seasons = d.episodes || {};
      Object.keys(seasons).sort(function (a, b) { return a - b; }).forEach(function (s) {
        arr(seasons[s]).forEach(function (e) {
          all.push({ key: 'ep:' + e.id, kind: 'series', id: e.id, ext: e.container_extension || 'mp4', season: s, title: 'S' + s + ' E' + e.episode_num + ' ' + (e.title || '') });
        });
      });
      cb(all, d.info || {});
    });
  }

  function show(it) {
    episodes(it, function (eps, info) {
      push({ title: it.title, showKey: it.key, img: it.img, info: info.plot || it.plot, refresh: function (v) {
        var p = progress[it.key], seasons = [];
        eps.forEach(function (e) { if (seasons.indexOf(e.season) < 0) { seasons.push(e.season); } });
        v.entries = seasons.map(function (s) {
          var list = eps.filter(function (e) { return e.season === s; });
          return { label: (list.every(function (e) { return watched[e.key]; }) ? '\u2713 ' : '') + 'Stagione ' + s, ok: function () {
            push({ title: it.title + ' - Stagione ' + s, showKey: it.key, note: 'Verde: visto / non visto', refresh: function (v) {
              v.entries = list.map(function (e) {
                return { label: (watched[e.key] ? '\u2713 ' : '') + e.title, ep: e, ok: function () { play(e, { queue: eps, show: it }); } };
              });
            } });
          } };
        });
        v.entries.unshift(favEntry(it));
        if (p) { v.entries.unshift({ label: 'Riprendi ' + p.item.title, ok: function () { resume(p); } }); }
      } });
    });
  }

  function resume(p) {
    if (!p.show) { play(p.item, {}, p.t); return; }
    episodes(p.show, function (eps) { play(p.item, { queue: eps, show: p.show }, p.t); });
  }

  /* ---------- Text input ---------- */

  function ask(title, fields, done, required) {
    form = { done: done, required: required, sel: 0 };
    $('formTitle').textContent = title;
    $('fields').textContent = '';
    fields.forEach(function (f) {
      var l = document.createElement('label'), i = document.createElement('input');
      l.textContent = f[1];
      i.name = f[0]; i.type = f[2]; i.value = f[3];
      l.appendChild(i);
      $('fields').appendChild(l);
    });
    visible('browse', false); visible('form', true);
    selectField(0);
  }
  function fields() { return [].slice.call($('form').querySelectorAll('input,button')); }
  function selectField(i) {
    var all = fields();
    form.sel = Math.max(0, Math.min(i, all.length - 1));
    document.activeElement.blur();
    all.forEach(function (f, n) { f.classList.toggle('sel', n === form.sel); });
  }
  function closeForm() { form = null; visible('form', false); visible('browse', true); document.body.focus(); }
  $('form').addEventListener('submit', function (e) {
    var r = {}, ok = true;
    e.preventDefault();
    [].forEach.call($('form').querySelectorAll('input'), function (i) { r[i.name] = i.value.trim(); ok = ok && !!r[i.name]; });
    if (!ok) {
      flash('Compila tutti i campi');
      selectField(fields().map(function (f) { return !f.value.trim() && f.tagName === 'INPUT'; }).indexOf(true));
      return;
    }
    document.activeElement.blur();
    form.done(r);
  });

  function login() {
    var c = cfg || { url: '', user: '', pass: '' };
    ask('Accesso al tuo server Xtream', [['url', 'Indirizzo (http://server:porta)', 'text', c.url], ['user', 'Utente', 'text', c.user], ['pass', 'Password', 'password', c.pass]], function (r) {
      if (!/^https?:\/\//.test(r.url)) { r.url = 'http://' + r.url; }
      r.url = r.url.replace(/\/+$/, '');
      request(r, '', function (d) {
        if (!d.user_info || String(d.user_info.auth) !== '1') { flash('Utente o password non validi'); return; }
        if (cfg && (cfg.url !== r.url || cfg.user !== r.user)) { favs = {}; progress = {}; watched = {}; marks = {}; save('watched', watched); save('marks', marks); save('favs', favs); save('progress', progress); } // ids belong to the old server
        cfg = r;
        dropIndex(); adultCats = {};
        save('cfg', cfg);
        closeForm();
        home();
      });
    }, !cfg);
  }

  /* ---------- Player ---------- */

  var osdTimer, seekTimer, seekTo = null, lastSave = 0, seekFrom = 0, seekBusy = false, seekResume = false, sought = null, soughtAt = 0, frameTimer = null, holdStart = 0, lastKey = 0, lastStep = 0, lastDir = 0;
  var RAMP = { normal: [[12, 120], [8, 60], [5, 30], [2, 20], [0, 10]], fast: [[9, 300], [4, 120], [0, 60]] }; // [seconds held, step]

  function clock(s) {
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = Math.floor(s) % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  function play(it, opt, at) { // opt: { queue, show }, at: seconds to resume from
    playing = { item: it, queue: opt.queue, show: opt.show, at: at || 0, good: at || 0, tries: 0 };
    cancelSeek(); closeMenu(); setSkip(null);
    video.playbackRate = 1;
    stopSearch(); // leave the bandwidth to the video
    lastSave = Date.now();
    visible('browse', false); visible('player', true);
    start('Caricamento...');
    osd();
  }
  function start(text) {
    flash(text, true);
    video.src = streamUrl(playing.item);
    video.play();
  }
  function neighbour(d) {
    var q = playing.queue || [], i;
    for (i = 0; i < q.length; i++) { if (q[i].key === playing.item.key) { return q[i + d]; } }
  }
  function osd() {
    var t = seekTo === null ? video.currentTime : seekTo, d = video.duration, p = playing;
    $('osdTitle').textContent = (p.show ? p.show.title + ' - ' : '') + p.item.title;
    visible('bar', p.item.kind !== 'live');
    $('fill').style.width = (isFinite(d) && d ? t / d * 100 : 0) + '%';
    $('osdTime').textContent = p.item.kind === 'live' ? 'In diretta' : clock(t) + (isFinite(d) ? ' / ' + clock(d) : '') + (seekTo !== null ? '      ' + (seekTo >= seekFrom ? '+' : '-') + clock(Math.abs(seekTo - seekFrom)) : !running() ? '      In pausa' : '      Gi\u00f9: opzioni');
    visible('osd', true);
    clearTimeout(osdTimer);
    osdTimer = setTimeout(function () { visible('osd', false); }, 4000);
  }
  function put(it, t) {
    var p = playing, key = p.show ? p.show.key : it.key, old;
    progress[key] = { item: it, show: p.show, t: t, d: t ? video.duration : 0, ts: Date.now() };
    old = byDate(progress).slice(100);
    old.forEach(function (x) { delete progress[(x.show || x.item).key]; });
    save('progress', progress);
  }
  function remember(ended) {
    var p = playing, t = seekTo === null ? video.currentTime : seekTo, next;
    if (p.item.kind === 'live' || p.at || (!ended && t < 10)) { return; } // p.at: resume point not reached yet
    if (!ended && !(video.duration - t < (markOf('credits') || 60))) { put(p.item, t); return; }
    setWatched(p.item, true);
    next = p.show && neighbour(1);
    if (next) { put(next, 0); } else { delete progress[(p.show || p.item).key]; save('progress', progress); }
  }
  function stop() {
    if (!edit) { remember(false); }
    closeMenu();
    setSkip(null);
    playing = null;
    cancelSeek(); clearTimeout(osdTimer); flash('');
    video.removeAttribute('src'); video.load();
    visible('osd', false); visible('player', false); visible('browse', true);
    render();
  }
  // Holding the key grows the step; meanwhile the film runs muted and jumps to the target scene, one seek at a time
  // (compared on the TV: pausing at every scene shows about half as many).
  function seek(dir, fast) {
    var now = Date.now(), held = now - lastKey < 450 && dir === lastDir, step;
    if (playing.item.kind === 'live' || !isFinite(video.duration) || playing.at) { return; }
    lastKey = now; lastDir = dir;
    if (!held) { holdStart = now; } else if (now - lastStep < 250) { return; } // at most 4 steps per second
    lastStep = now;
    if (seekTo === null) { seekResume = running(); seekFrom = seekTo = video.currentTime; stopFrame(); video.muted = true; video.play(); }
    step = RAMP[fast ? 'fast' : 'normal'].filter(function (r) { return (now - holdStart) / 1000 >= r[0]; })[0][1];
    seekTo = Math.max(0, Math.min(video.duration - 1, seekTo + dir * step));
    $('jumpBy').textContent = (seekTo >= seekFrom ? '+' : '-') + clock(Math.abs(seekTo - seekFrom));
    $('jumpTo').textContent = 'vai a ' + clock(seekTo) + '  \u00b7  passo ' + (step < 60 ? step + ' s' : step / 60 + ' min');
    $('start').style.left = seekFrom / video.duration * 100 + '%';
    visible('jump', true); visible('start', true);
    osd();
    preview();
    clearTimeout(seekTimer);
    seekTimer = setTimeout(function () {
      var t = seekTo, stale = sought !== t || video.ended;
      cancelSeek();
      learnIntro(seekFrom, t);
      if (!seekResume) { video.pause(); }
      if (stale) { video.currentTime = t; }
      if (seekResume) { video.play(); } else if (!stale && !video.seeking) { showFrame(); } // otherwise 'seeked' shows it
      osd();
    }, 700);
  }
  function preview() {
    if (seekBusy || seekTo === null || sought === seekTo) { return; }
    seekBusy = true;
    soughtAt = Date.now();
    video.currentTime = sought = seekTo;
  }
  function cancelSeek() { clearTimeout(seekTimer); stopFrame(); video.muted = false; seekTo = sought = null; seekBusy = false; visible('jump', false); visible('start', false); }
  function running() { return !video.paused && frameTimer === null; }
  function stopFrame() { visible('veil', false); if (frameTimer !== null) { clearTimeout(frameTimer); frameTimer = null; video.muted = false; } }
  // Measured on the TV: after a seek the clock shows the target, but playback restarts from the keyframe 6-9 s earlier, about 1 s later,
  // and playbackRate is ignored. So play muted until the clock moves, then pause; in the editor go on, veiled, to the chosen second.
  function showFrame() {
    var from = video.currentTime, target = edit ? edit.v : 0, t0 = Date.now(), limit = edit ? 15000 : 3000;
    stopFrame();
    visible('veil', !!edit);
    video.muted = true;
    video.play();
    function tick() {
      var t = video.currentTime;
      if (edit && t !== from) { edit.real = true; }
      if ((t === from || t < target) && !video.ended && Date.now() - t0 < limit) { frameTimer = setTimeout(tick, 50); return; }
      video.pause();
      stopFrame();
    }
    frameTimer = setTimeout(tick, 50);
  }
  video.addEventListener('seeked', function () {
    if (video.seeking || frameTimer !== null) { return; } // a newer seek is under way, or the picture is already coming
    if (seekTo !== null) { setTimeout(function () { seekBusy = false; preview(); }, Math.max(0, 700 - (Date.now() - soughtAt))); } // time to draw the scene
    else if (playing && video.paused) { showFrame(); }
  });
  function toggle() { if (seekTo !== null) { return; } if (!running()) { stopFrame(); video.play(); } else { video.pause(); remember(false); } osd(); }

  /* ---------- Series: skip recap / intro, next episode, options menu ---------- */

  // The server gives no chapter marks: they are learnt per series from what the user does, or set by hand in the menu.
  var MARKS = [['recapFrom', 'Riepilogo: inizio'], ['recapTo', 'Riepilogo: fine'], ['introFrom', 'Sigla: inizio'], ['introTo', 'Sigla: fine'], ['credits', 'Prossimo episodio: da']];
  var COUNTDOWN = 10, menu = null, edit = null, editTimer, skip = null;

  function markOf(k) { return playing && playing.show && (marks[playing.show.key] || {})[k]; }
  function setMark(k, sec) {
    var m = marks[playing.show.key] = marks[playing.show.key] || {};
    if (sec === undefined) { delete m[k]; } else { m[k] = sec; }
    save('marks', marks);
  }
  function learnIntro(from, to) { // a jump of 20-240 s in the first ten minutes is taken as the intro
    if (!playing.show || from > 600 || to - from < 20 || to - from > 240 || markOf('introTo') !== undefined) { return; }
    setMark('introFrom', Math.floor(from));
    setMark('introTo', Math.round(to));
  }
  function playNext(learn) {
    var p = playing, next = neighbour(1), rest = video.duration - video.currentTime;
    if (!next) { return; }
    if (learn && rest > 5 && rest < 360 && markOf('credits') === undefined) { setMark('credits', Math.round(rest) + 5); }
    setWatched(p.item, true);
    put(next, 0);
    play(next, { queue: p.queue, show: p.show });
  }
  function findSkip() {
    var t = video.currentTime, d = video.duration, next = neighbour(1);
    function inside(a, b) { return markOf(a) !== undefined && markOf(b) !== undefined && t >= markOf(a) - 3 && t < markOf(b) - 3; }
    if (!playing.show || playing.at || seekTo !== null || menu) { return null; }
    if (inside('recapFrom', 'recapTo')) { return { label: 'Salta riepilogo', ok: function () { skipTo('recapTo'); } }; }
    if (inside('introFrom', 'introTo')) { return { label: 'Salta sigla', ok: function () { skipTo('introTo'); } }; }
    if (next && !playing.noAuto && isFinite(d) && d - t <= (markOf('credits') || 90) && d - t > 2) { return { label: 'Prossimo episodio', next: true, ok: function () { playNext(false); } }; }
    return null;
  }
  function skipTo(k) { playing.skipped = skip.label; playing.skippedAt = Date.now(); video.currentTime = markOf(k); }
  function setSkip(a) {
    skip = a;
    visible('skip', !!a);
    if (a) { $('skipText').textContent = a.label; }
  }
  function updateSkip() {
    var a = findSkip(), done;
    if (!a) { playing.dismissed = null; }
    if (a && a.label === playing.dismissed) { a = null; }
    if (a && a.label === playing.skipped && Date.now() - playing.skippedAt < 15000) { a = null; } // playback restarts up to 9 s before the target
    setSkip(a);
    if (!a || !a.next) { playing.count = null; $('skipFill').style.width = '0'; return; }
    if (playing.count === null || playing.count === undefined) { playing.count = video.currentTime; }
    done = (video.currentTime - playing.count) / COUNTDOWN;
    $('skipFill').style.width = Math.max(0, Math.min(1, done)) * 100 + '%';
    if (done >= 1) { a.ok(); }
  }

  function openMenu(view, sel) {
    var p = playing, items = [], title = p.show ? p.show.title : p.item.title;
    if (view === 'marks') {
      title = 'Punti di salto (valgono per tutta la serie)';
      items = MARKS.map(function (m) {
        var val = markOf(m[0]);
        return { label: m[1], val: val === undefined ? (m[0] === 'credits' ? 'ultimi 1:30' : 'non impostato') : m[0] === 'credits' ? 'ultimi ' + clock(val) : clock(val), ok: function () { startEdit(m); } };
      });
    } else if (view === 'speed') {
      title = 'Velocit\u00e0';
      items = [0.75, 1, 1.25, 1.5].map(function (r) { return { label: r + 'x', val: video.playbackRate === r ? '\u2713' : '', ok: function () { video.playbackRate = r; closeMenu(); } }; });
    } else {
      if (p.show && neighbour(1)) { items.push({ label: 'Prossimo episodio', val: neighbour(1).title, ok: function () { playNext(true); } }); }
      if (p.show) { items.push({ label: 'Stagioni ed episodi', ok: function () { stop(); if (top().showKey !== p.show.key) { show(p.show); } } }); }
      items.push({ label: 'Ricomincia', ok: function () { closeMenu(); video.currentTime = 0; osd(); } });
      if (p.show) { items.push({ label: 'Punti di salto', ok: function () { openMenu('marks'); } }); }
      items.push({ label: 'Velocit\u00e0', val: video.playbackRate + 'x', ok: function () { openMenu('speed'); } });
    }
    menu = { view: view, title: title, items: items, sel: sel || 0 };
    drawMenu();
    setSkip(null);
  }
  function drawMenu() {
    var box = $('menu');
    box.textContent = '';
    box.appendChild(el('div', 'menuTitle', edit ? edit.label + ': ' + clock(edit.v) : menu.title));
    if (edit) {
      box.appendChild(el('div', 'menuHelp', 'Sinistra / destra: 1 secondo\nSu / gi\u00f9: 10 secondi\nOK: salva\nRosso: rimuovi\nIndietro: annulla'));
    } else {
      menu.items.forEach(function (it, i) {
        var row = el('div', 'menuRow' + (i === menu.sel ? ' sel' : ''), it.label);
        if (it.val) { row.appendChild(el('span', 'val', it.val)); }
        box.appendChild(row);
      });
    }
    visible('menu', true);
  }
  function closeMenu() { menu = edit = null; clearTimeout(editTimer); visible('menu', false); }
  function startEdit(m) {
    var val = markOf(m[0]);
    edit = { k: m[0], label: m[1], v: Math.floor(val === undefined ? video.currentTime : m[0] === 'credits' ? video.duration - val : val), back: video.currentTime, resume: running(), real: running() };
    stopFrame();
    video.pause();
    nudge(0);
  }
  function nudge(d) {
    edit.v = Math.max(0, Math.min(Math.floor(video.duration) - 1, edit.v + d));
    drawMenu();
    clearTimeout(editTimer);
    editTimer = setTimeout(function () {
      var gap = edit.v - video.currentTime;
      stopFrame(); video.pause();
      if (edit.real && gap > -1 && gap <= 0) { return; } // already on the screen
      if (edit.real && gap > 0 && gap <= 5) { showFrame(); return; } // quicker than restarting from the keyframe
      edit.real = false;
      visible('veil', true);
      video.currentTime = edit.v;
    }, 300); // shows the scene once the keys settle
  }
  function endEdit() {
    var e = edit, i = MARKS.map(function (m) { return m[0]; }).indexOf(e.k);
    clearTimeout(editTimer);
    edit = null;
    stopFrame();
    if (e.resume) { video.play(); } else { video.pause(); }
    video.currentTime = e.back;
    openMenu('marks', i);
  }
  function saveEdit() {
    var v = edit.k === 'credits' ? Math.round(video.duration - edit.v) : edit.v, pair = { recapFrom: 'recapTo', introFrom: 'introTo', recapTo: 'recapFrom', introTo: 'introFrom' }[edit.k], other = pair && markOf(pair);
    if (other !== undefined && pair && (/To$/.test(edit.k) ? v <= other : v >= other)) { flash('La fine deve venire dopo l\'inizio'); return; }
    setMark(edit.k, v);
    flash('Salvato');
    endEdit();
  }
  function menuKey(k) {
    var back = k === 'Back' || k === 'Escape';
    if (edit) {
      if (k === 'Left' || k === 'Right') { nudge(k === 'Left' ? -1 : 1); }
      else if (k === 'Up' || k === 'Down') { nudge(k === 'Up' ? 10 : -10); }
      else if (k === 'Enter') { saveEdit(); }
      else if (k === 'Red') { setMark(edit.k); flash('Rimosso'); endEdit(); }
      else if (back) { endEdit(); }
    }
    else if (k === 'Up' || k === 'Down') { menu.sel = Math.max(0, Math.min(menu.items.length - 1, menu.sel + (k === 'Up' ? -1 : 1))); drawMenu(); }
    else if (k === 'Enter') { menu.items[menu.sel].ok(); }
    else if (back) { if (menu.view === 'main') { closeMenu(); } else { openMenu('main'); } }
    else if (k === 'Stop') { stop(); }
  }

  video.addEventListener('loadedmetadata', function () {
    if (playing && playing.at) { video.currentTime = playing.at; playing.at = 0; }
  });
  video.addEventListener('timeupdate', function () {
    if (playing && !playing.started && video.currentTime > 0) { playing.started = true; flash(''); }
    if (playing && playing.started && !playing.at && !video.seeking && video.currentTime > 0) { playing.good = video.currentTime; }
    if (playing && !edit) { updateSkip(); }
    if (playing && !edit && Date.now() - lastSave > 10000) { lastSave = Date.now(); playing.tries = 0; remember(false); }
  });
  video.addEventListener('ended', function () {
    var p = playing, next;
    if (!p || edit || seekTo !== null) { return; } // reached while only showing a scene
    remember(true);
    next = p.show && neighbour(1);
    if (next) { play(next, { queue: p.queue, show: p.show }); } else { p.at = 1; stop(); } // p.at: already recorded as finished
  });
  video.addEventListener('error', function () { if (playing && video.error) { broken(); } });
  setInterval(function () { // without network the video stops with no error at all: treat 30 s without progress as one
    var p = playing, t = video.currentTime;
    if (!p || video.paused || seekTo !== null || p.last !== t) { if (p) { p.last = t; p.lastAt = Date.now(); } return; }
    if (Date.now() - p.lastAt > 30000) { p.lastAt = Date.now(); p.stalled = true; broken(); }
  }, 2000);
  // In the background (HOME or TV key) nothing must keep using memory and network.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { return; }
    if (playing) { stop(); }
    dropIndex();
    if (top() && top().search) { showFound(top()); }
  });
  function broken() {
    var p = playing, live;
    live = p.item.kind === 'live';
    if (p.tries < 2) { // often the server has not released the previous connection yet
      p.tries++;
      cancelSeek(); closeMenu(); setSkip(null);
      video.removeAttribute('src'); video.load();
      flash('Nuovo tentativo...', true);
      setTimeout(function () {
        if (playing !== p) { return; }
        p.lastAt = Date.now();
        p.at = live ? 0 : p.good;
        start('Nuovo tentativo...');
      }, p.tries * 2000);
      return;
    }
    if (!live && p.good > 10) { put(p.item, p.good); }
    p.at = 1; // position already saved
    stop();
    flash('Riproduzione non riuscita, controllo il motivo...', true);
    setTimeout(function () { explain(p); }, 1000);
  }
  // An offline stream gives the same error as an unsupported format: only hide what the server delivers and never played.
  function explain(p) {
    var x, it = p.item;
    if (playing) { return; }
    try { x = new XMLHttpRequest({ mozSystem: true }); } catch (e) { x = new XMLHttpRequest(); }
    function tell(status) {
      if (playing || form) { return; }
      if (status !== 200) { flash('Il server non fornisce il video' + (status ? ' (HTTP ' + status + ')' : '') + ': riprova tra poco'); return; }
      if (p.started || p.stalled || p.show || progress[it.key]) { flash('Riproduzione interrotta: riprova tra poco'); return; }
      hidden[it.key] = 1;
      save('hidden', hidden);
      render();
      flash('Formato non supportato: nascosto dagli elenchi');
    }
    x.open('GET', streamUrl(it));
    x.timeout = 15000;
    x.onreadystatechange = function () {
      var status = x.status;
      if (x.readyState < 2) { return; }
      x.onreadystatechange = null;
      x.abort(); // headers are enough
      tell(status);
    };
    x.send();
  }

  /* ---------- Remote control ---------- */

  // The TV only fills in keyCode (key is "Unidentified").
  var CODES = { 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 13: 'Enter', 8: 'Back', 27: 'Escape', 403: 'Red', 404: 'Green', 405: 'Yellow', 406: 'Blue', 412: 'Rewind', 413: 'Stop', 415: 'Play', 417: 'Forward', 19: 'Pause',
    33: 'ChannelUp', 34: 'ChannelDown', 427: 'ChannelUp', 428: 'ChannelDown',
    516: 'ChannelUp', 517: 'ChannelDown', 590: 'Yellow', // Panasonic's own codes, read on a TX-55EX613E
    588: 'Red', 589: 'Green', 591: 'Blue' }; // shortcut: deduced from yellow, confirm with Account > Prova telecomando
  function playerKey(k) {
    var live = playing.item.kind === 'live', next;
    if (menu) { menuKey(k); return; }
    if (skip && k === 'Enter') { skip.ok(); updateSkip(); }
    else if (skip && (k === 'Back' || k === 'Escape')) { if (skip.next) { playing.noAuto = true; } else { playing.dismissed = skip.label; } updateSkip(); }
    else if (k === 'Back' || k === 'Escape' || k === 'Stop') { stop(); }
    else if (k === 'Enter' && live) { osd(); }
    else if (k === 'Enter' || (k === 'Play' && video.paused) || (k === 'Pause' && !video.paused)) { toggle(); }
    else if (k === 'Yellow') { toggleFav(playing.show || playing.item); }
    else if (k === 'Left' || k === 'Rewind') { seek(-1, k === 'Rewind'); }
    else if (k === 'Right' || k === 'Forward') { seek(1, k === 'Forward'); }
    else if (playing.show && (k === 'ChannelUp' || k === 'ChannelDown')) {
      next = neighbour(k === 'ChannelUp' ? 1 : -1);
      if (next) { remember(false); play(next, playing); } else { flash(k === 'ChannelUp' ? 'Ultimo episodio' : 'Primo episodio'); }
    }
    else if (k === 'Down' && !live) { if (isFinite(video.duration) && !playing.at) { openMenu('main'); } }
    else if (k === 'Up' || k === 'Down' || k === 'ChannelUp' || k === 'ChannelDown') {
      next = live && neighbour(k === 'Up' || k === 'ChannelUp' ? 1 : -1);
      if (next) { play(next, playing); } else { osd(); }
    } else { return false; }
  }
  function formKey(k) {
    var all = fields(), typing = all.indexOf(document.activeElement);
    if (k === 'Up') { selectField(form.sel - 1); }
    else if (k === 'Down') { selectField(form.sel + 1); }
    else if (k === 'Enter' && typing >= 0) { selectField(typing + 1); }
    else if (k === 'Enter') { if (all[form.sel].tagName === 'INPUT') { all[form.sel].focus(); } else { all[form.sel].click(); } }
    else if (typing >= 0) { if (k === 'Escape') { selectField(typing); } else { return false; } }
    else if (k === 'Back' || k === 'Escape') { if (form.required) { window.close(); } else { closeForm(); } }
    else { return false; }
  }
  function browseKey(k) {
    var v = top(), e;
    if (v.search && searchKey(k, v)) { return; }
    if (k === 'Left') { move(-1); } else if (k === 'Right') { move(1); }
    else if (k === 'Up') { move(-cols(v)); } else if (k === 'Down') { move(cols(v)); }
    else if (k === 'Enter') { e = v.entries[v.sel]; if (e) { e.ok(); } }
    else if (k === 'Yellow') { toggleFav((v.entries[v.sel] || {}).item); }
    else if (k === 'Green') { e = v.entries[v.sel] || {}; toggleWatched(e.ep || e.item); }
    else if (k === 'Blue') { detail((v.entries[v.sel] || {}).item); }
    else if (k === 'Back' || k === 'Escape') { back(); } else { return false; }
  }
  function dispatch(k) { return form ? formKey(k) : playing ? playerKey(k) : browseKey(k); }

  // The TV sends one keydown and one keyup, with no auto-repeat: a held key is repeated here until it is released.
  var holdTimer, heldKey = null;
  function release() { clearTimeout(holdTimer); heldKey = null; }
  function hold(k) {
    var mode = playing || form, until = Date.now() + 60000; // in case the keyup gets lost
    if (['Left', 'Right', 'Rewind', 'Forward'].indexOf(k) < 0 && ((playing && !menu) || (k !== 'Up' && k !== 'Down'))) { return; } // no fast channel zapping
    heldKey = k;
    holdTimer = setTimeout(function again() {
      if ((playing || form) !== mode || Date.now() > until) { release(); return; }
      dispatch(k);
      holdTimer = setTimeout(again, 130);
    }, 400);
  }
  window.addEventListener('keydown', function (e) {
    var k = CODES[e.keyCode];
    if (e.repeat && (k === 'Enter' || k === heldKey)) { e.preventDefault(); return; }
    release();
    if (!form && !playing && top().keyTest && k !== 'Back') {
      top().info += e.keyCode + (k ? ' ' + k : '') + '     ';
      render();
      e.preventDefault();
      return;
    }
    if (dispatch(k) !== false) { e.preventDefault(); hold(k); }
  });
  window.addEventListener('keyup', release);
  window.addEventListener('blur', release);

  function tick() { var d = new Date(), m = d.getMinutes(); $('clock').textContent = d.getHours() + ':' + (m < 10 ? '0' : '') + m; }
  tick();
  setInterval(tick, 10000);
  document.body.focus();
  if (cfg) { home(); } else { login(); }
}());
