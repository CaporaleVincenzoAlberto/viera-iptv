// Runs the app in headless Edge against a mock Xtream server: node test/run.mjs [screenshot.png]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const shotHome = process.argv[3] === 'home';
const APP = new URL('../viera-player/', import.meta.url), shot = process.argv[2];
const BIG = Array.from({ length: 86000 }, (_, i) => ({ num: i, name: 'Grande film ' + i, stream_id: 1000 + i, stream_icon: 'http://127.0.0.1/' + i + '.jpg', container_extension: 'mp4', plot: 'x'.repeat(230), category_ids: [1, 2] }));
const PART = process.env.PART; // 1: browsing and player, 2: adult content and search. Without it both run at once.
if (!shot && !PART) {
    const codes = await Promise.all(['1', '2'].map(p => new Promise(r => spawn(process.execPath, process.argv.slice(1), { env: { ...process.env, PART: p }, stdio: 'inherit' }).on('exit', r))));
    process.exit(codes.some(Boolean) ? 1 : 0);
}
let big = false; // switched on by /big
const mock = {
    get_live_categories: [{ category_id: '1', category_name: 'Canali' }], get_vod_categories: [{ category_id: '2', category_name: 'Film A' }, { category_id: '66', category_name: 'XXX Prova' }], get_series_categories: [{ category_id: '3', category_name: 'Serie A' }],
    get_live_streams: [1, 2, 3].map(i => ({ stream_id: i, name: 'Canale ' + i })),
    get_vod_streams: Array.from({ length: 42 }, (_, i) => ({ stream_id: i, name: i === 7 ? 'Caffè },{ "nero"' : 'Film <b>' + i, is_adult: i === 40 ? '1' : '0', category_id: i === 41 ? '66' : '2', container_extension: 'mkv' })),
    get_vod_info: { info: { plot: 'Trama', genre: 'Commedia' } }, get_series: [{ series_id: 9, name: 'Show' }, { series_id: 10, name: 'Money Heist' }],
    get_series_info: { info: { plot: 'Trama serie' }, episodes: { 1: [{ id: 11, episode_num: 1, title: 'Uno' }, { id: 12, episode_num: 2, title: 'Due' }], 2: [{ id: 21, episode_num: 1, title: 'Tre' }] } },
};
function scenario(part) {
    const log = [], $ = id => document.getElementById(id), v = $('video'), wait = ms => new Promise(r => setTimeout(r, ms));
    const CODE = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Backspace: 8, Yellow: 590, Blue: 406, Forward: 417, ChUp: 516, ChDown: 517, Green: 404, Red: 403 };
    let code = 3, time = 0, src = '', paused = true;
    const def = (k, d) => Object.defineProperty(v, k, d);
    def('currentTime', { get: () => time, set: x => { time = asked = x; sets++; } }); def('duration', { get: () => 1000 }); def('paused', { get: () => paused });
    def('src', { get: () => src, set: x => { src = x; time = 0; } }); def('error', { get: () => ({ code }) });
    // Like the TV: a paused seek keeps the old picture until playback runs; the clock moves only while muted, to keep the other checks exact.
    let drawn = 0, sets = 0, asked = 0, inStep, clockTimer; const near = x => Math.abs(time - x) < 4;
    v.play = () => { paused = false; clearInterval(clockTimer); if (v.muted) clockTimer = setInterval(() => { time += 0.05; drawn = time; }, 20); };
    v.pause = () => { paused = true; clearInterval(clockTimer); };
    v.addEventListener('volumechange', () => { if (!v.muted) clearInterval(clockTimer); }); v.load = () => {};
    const idle = async () => { for (let i = 0; i < 100 && (/^Caricamento/.test($('msg').textContent) && !shown('player') || /in corso/.test($('foot').textContent)); i++) await wait(30); };
    const key = async (...ks) => { for (const k of ks) { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { keyCode: CODE[k], bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent('keyup', { keyCode: CODE[k] })); await wait(60); await idle(); } };
    const fail = async () => { const e = () => v.dispatchEvent(new Event('error')); e(); await wait(2200); e(); await wait(4200); e(); await wait(1500); }; // first try + 2 retries
    const holdKey = async (k, ms) => { window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: CODE[k] })); await wait(ms); window.dispatchEvent(new KeyboardEvent('keyup', { keyCode: CODE[k] })); }; // as the TV does: one keydown, one keyup
    const ok = (name, c) => log.push((c ? 'ok   ' : 'FAIL ') + name + (c ? '' : ' [' + $('foot').textContent + ']')), title = () => $('title').textContent, sel = () => { const c = document.querySelector('#grid .sel'); return (c.querySelector('span') || c).textContent; };
    const store = k => JSON.parse(localStorage.getItem(k)), shown = id => getComputedStyle($(id)).display !== 'none';
    window.close = () => {}; String.prototype.normalize = undefined; // as on the TV
    const type = async q => { // moves on the app keyboard like the remote does
        for (const c of q) {
            const to = c === ' ' ? 36 : 'abcdefghijklmnopqrstuvwxyz0123456789'.indexOf(c), cur = () => [...document.querySelectorAll('.key')].findIndex(x => x.classList.contains('sel'));
            const press = k => document.body.dispatchEvent(new KeyboardEvent('keydown', { keyCode: CODE[k], bubbles: true })) && window.dispatchEvent(new KeyboardEvent('keyup'));
            const row = i => Math.floor(i / 6);
            for (let n = 0; row(cur()) !== row(to) && n < 9; n++) press(row(cur()) < row(to) ? 'ArrowDown' : 'ArrowUp');
            for (let n = 0; cur() !== to && n < 9; n++) press(cur() < to ? 'ArrowRight' : 'ArrowLeft');
            press('Enter');
        }
        await wait(300); await idle();
    };
    const first = () => { const c = document.querySelector('#grid .cell span'); return c ? c.textContent : ''; };
    const toResults = () => key(...Array(6).fill('ArrowRight'));
    return (async () => {
        await wait(200);
        if (part === '1') {
        const [u, n, p] = document.querySelectorAll('input'), at = () => document.querySelector('#form .sel');
        await key('ArrowDown'); ok('giu cambia campo senza tastiera', at() === n && document.activeElement !== n);
        await key('Enter'); ok('OK apre il campo', document.activeElement === n);
        await key('Enter'); ok('OK conferma e passa al successivo', at() === p && document.activeElement !== n);
        u.value = location.host + '/'; n.value = 'u'; p.value = 'bad'; await key('ArrowDown', 'Enter');
        ok('password errata rifiutata', shown('form') && !store('cfg'));
        p.value = 'p&1'; document.querySelector('button').click(); await wait(60); await idle();
        ok('accesso', title() === 'Viera Player' && store('cfg').url === 'http://' + location.host);
        await key('ArrowRight'); await holdKey('ArrowRight', 1100); ok('freccia tenuta scorre gli elenchi', sel() !== 'Film' && sel() !== 'TV in diretta'); await key(...Array(6).fill('ArrowLeft'), 'ArrowRight', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter'); ok('elenco film', title() === 'Film A' && $('foot').textContent.startsWith('1 / 41'));
        await key('ArrowDown', 'ArrowDown'); ok('cambio pagina', $('foot').textContent.startsWith('15 / 41') && sel() === 'Film <b>13');
        await key('ArrowDown', 'ArrowDown', ...Array(6).fill('ArrowRight'), 'ArrowDown'); ok('ultima riga corta', $('foot').textContent.startsWith('41 / 41'));
        await key('ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter');
        await type('39'); ok('ricerca in categoria mentre scrivi', first() === 'Film <b>39' && $('foot').textContent.startsWith('1 / 1 '));
        await toResults();         await key('Yellow'); ok('giallo aggiunge ai preferiti', !!store('favs')['movie:39'] && sel().startsWith('\u2605'));
        await key('Blue'); ok('blu apre la scheda', $('info').textContent.includes('Trama')); await key('Backspace');
        await key('Enter'); ok('OK avvia subito il film', shown('player') && src.endsWith('/movie/u/p%261/39.mkv'));
        await key('ArrowRight'); ok('salto: anteprima senza audio', !paused && v.muted && near(10)); ok('salto: di quanto e dove', shown('jump') && $('jumpBy').textContent === '+0:10' && $('jumpTo').textContent.startsWith('vai a 0:10'));
        v.dispatchEvent(new Event('seeked')); await wait(200); ok('salto: la scena si vede', !paused && v.muted && drawn > 10 && drawn < 11); await wait(200); await key('ArrowRight'); v.dispatchEvent(new Event('seeked')); await wait(900);
        ok('salto: riparte al rilascio', !paused && !v.muted && near(20) && !shown('jump'));
        await key('Forward'); v.dispatchEvent(new Event('seeked')); await wait(900); ok('avanti veloce 1 minuto', near(80));
        await key('Enter'); const held = time; await key('ArrowRight'); await wait(650); v.dispatchEvent(new Event('seeked')); await wait(400);
        ok('salto in pausa: scena visibile e resta in pausa', paused && !v.muted && near(held + 10) && drawn === time); await key('Enter');
        time = 0; const beat = setInterval(() => v.dispatchEvent(new Event('seeked')), 40);
        const before = sets, from = time; setTimeout(() => { inStep = [sets - before, $('jumpBy').textContent, Math.round((asked - from) / 10) * 10]; }, 2000); await holdKey('ArrowRight', 3500); const far = $('osdTime').textContent; await wait(1000); const end = time; await wait(500); clearInterval(beat);
        ok('freccia tenuta: accelera e riparte al rilascio (' + end + ' s)', end > 45 && end < 100 && far.includes('+') && !paused && time === end);
        ok('freccia tenuta: un passo per ogni immagine (' + inStep + ')', inStep[0] === 3 && inStep[1] === '+0:30' && inStep[2] === 30);
        time = 500; v.dispatchEvent(new Event('timeupdate')); src = ''; v.dispatchEvent(new Event('error')); await wait(2200); v.dispatchEvent(new Event('loadedmetadata'));
        ok('errore a meta film: riprende dal punto', src.endsWith('/39.mkv') && time === 500);
        time = 300; await key('Backspace'); ok('posizione salvata', store('progress')['movie:39'].t === 300);
        await key('Enter'); v.dispatchEvent(new Event('loadedmetadata')); ok('ripresa', time === 300);
        time = 980; await key('Backspace'); ok('film finito tolto', !store('progress')['movie:39']);
        await key('Backspace', 'Backspace', 'Backspace', 'Backspace'); await key('ArrowRight', 'Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter');
        ok('scheda serie', title() === 'Show'); await key('ArrowRight', 'Enter', 'ArrowRight', 'Enter'); ok('episodio', src.endsWith('/series/u/p%261/12.mp4'));
        const at2 = x => { time = x; v.dispatchEvent(new Event('timeupdate')); }, rows = () => [...document.querySelectorAll('.menuRow')].map(x => x.textContent);
        v.dispatchEvent(new Event('loadedmetadata')); at2(20); const beat2 = setInterval(() => v.dispatchEvent(new Event('seeked')), 40); await holdKey('ArrowRight', 1700); clearInterval(beat2); await wait(900); const intro = store('marks')['show:9'];
        ok('sigla imparata dal salto', intro.introFrom === 20 && intro.introTo > 40);
        at2(22); ok('Salta sigla compare', shown('skip') && $('skipText').textContent === 'Salta sigla');
        await key('Enter'); ok('OK salta la sigla', time === intro.introTo && !shown('skip'));
        at2(intro.introTo - 6); ok('riparte da poco prima: il pulsante non ricompare', !shown('skip')); at2(intro.introTo);
        await key('ArrowDown'); ok('menu', rows()[0].startsWith('Prossimo episodio') && rows()[1] === 'Stagioni ed episodi');
        await key('ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'ArrowUp', 'ArrowRight');
        await wait(400); const mark = time; time -= 1; v.dispatchEvent(new Event('seeked')); await wait(200); const early = !paused && v.muted && shown('veil'); await wait(700);
        ok('punto di salto: mostra il secondo scelto', early && paused && !v.muted && !shown('veil') && drawn >= mark && drawn < mark + 0.5);
        const jumps = sets; await key('ArrowRight'); await wait(1300); ok('punto di salto: un secondo avanti senza nuovo salto', sets === jumps && paused && !shown('veil') && drawn >= mark + 1 && drawn < mark + 1.5); await key('Enter');
        ok('punto di salto al secondo', store('marks')['show:9'].credits === 1000 - (Math.floor(intro.introTo) + 12) && time === intro.introTo);
        await key('Enter', 'Red'); ok('Rosso lo rimuove', store('marks')['show:9'].credits === undefined);
        await key('Backspace', 'Backspace'); ok('menu chiuso', !shown('menu') && shown('player'));
        at2(920); ok('Prossimo episodio compare', shown('skip') && $('skipText').textContent === 'Prossimo episodio'); at2(925); ok('conto alla rovescia', $('skipFill').style.width === '50%');
        await key('Backspace'); at2(945); ok('Indietro annulla il conto', !shown('skip') && src.endsWith('/12.mp4'));
        await key('Backspace'); ok('episodio visto', !!store('watched')['ep:12'] && sel().startsWith('\u2713')); await key('Green'); ok('Verde: non visto', !store('watched')['ep:12']);
        await key('Enter'); v.dispatchEvent(new Event('loadedmetadata')); at2(920); at2(931); ok('conto finito: parte il prossimo', src.endsWith('/21.mp4'));
        await key('Backspace', 'Enter'); v.dispatchEvent(new Event('loadedmetadata'));
        const was = store('watched')['ep:12']; at2(300); await key('ChUp'); ok('Canale + episodio successivo, non segna visto', src.endsWith('/21.mp4') && time === 0 && store('watched')['ep:12'] === was);
        await key('ChUp'); ok('ultimo episodio: resta', src.endsWith('/21.mp4') && $('msg').textContent === 'Ultimo episodio');
        await key('ChDown'); ok('Canale - episodio precedente', src.endsWith('/12.mp4')); v.dispatchEvent(new Event('loadedmetadata'));
        time = 1000; v.dispatchEvent(new Event('ended')); ok('episodio successivo, altra stagione', src.endsWith('/21.mp4') && store('progress')['show:9'].item.id === 21);
        time = 200; await key('Backspace'); ok('serie in corso', store('progress')['show:9'].t === 200);
        await key('Backspace', 'Backspace', 'Backspace', 'Backspace'); ok('riga continua in home', document.querySelector('.head').textContent === 'Continua a guardare' && document.querySelector('.seen').style.width === '20%');
        await key('ArrowRight', 'Enter', 'Enter'); v.dispatchEvent(new Event('loadedmetadata'));
        ok('continua a guardare', src.endsWith('/21.mp4') && time === 200);
        time = 1000; v.dispatchEvent(new Event('ended')); ok('serie finita tolta', !store('progress')['show:9'] && $('foot').textContent === 'Nessun elemento');
        await key('Backspace', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter'); ok('OK avvia subito la diretta', src.endsWith('/live/u/p%261/1.m3u8'));
        await key('ChUp', 'ChUp'); ok('Canale +', src.endsWith('/3.m3u8')); await key('ChDown', 'ChDown'); ok('Canale -', src.endsWith('/1.m3u8'));
        await key('ArrowUp'); ok('canale successivo', src.endsWith('/2.m3u8'));
        await fail(); ok('errore flusso', !shown('player') && $('msg').textContent.includes('Formato non supportato')); ok('formato non supportato nascosto', !!store('hidden')['live:2'] && $('foot').textContent.startsWith('2 / 3'));
        await key('ArrowRight', 'Enter'); ok('canale 3', src.endsWith('/3.m3u8')); await fail(); ok('canale spento non nascosto', !store('hidden')['live:3'] && $('msg').textContent.includes('HTTP 404'));
        await key('Backspace', 'Backspace', ...Array(5).fill('ArrowRight'), 'Enter', 'ArrowRight');
        await key('Enter', 'ChUp', 'Yellow'); ok('prova telecomando', $('info').textContent.includes('516 ChannelUp     590 Yellow')); await key('Backspace', 'ArrowRight', 'ArrowRight'); ok('voce per ripristinare', sel().startsWith('Mostra di nuovo')); await key('Enter'); ok('ripristino', !Object.keys(store('hidden')).length);
        return;
        }
        const adult = async () => { await key(...Array(6).fill('ArrowRight'), 'Enter', 'ArrowRight', 'ArrowRight', 'Enter'); const s = sel(); await key('Backspace', ...Array(6).fill('ArrowLeft')); return s; };
        const openFilms = () => key('ArrowRight', 'ArrowRight', 'Enter'), backHome = () => key('Backspace', 'ArrowLeft', 'ArrowLeft'), texts = () => document.querySelector('#grid').textContent;
        await openFilms(); ok('categoria per adulti nascosta', !texts().includes('XXX')); await backHome();
        ok('adulti: visibili', (await adult()).endsWith('visibili')); await openFilms(); ok('categoria per adulti mostrata', texts().includes('XXX'));
        await key('Enter'); await type('film'); ok('ricerca con adulti', $('foot').textContent.includes('1 / 41')); await key('Backspace', 'Backspace', 'ArrowLeft', 'ArrowLeft');
        ok('adulti: nascosti', (await adult()).endsWith('nascosti'));
        const foot = () => $('foot').textContent, none = () => foot().includes('Nessun risultato');
        await key('ArrowRight', 'Enter', 'Enter'); await type('canale'); ok('ricerca nei canali', title() === 'Cerca: TV in diretta' && foot().startsWith('1 / 3 ')); await key('Backspace', 'Enter'); await type('film'); ok('ricerca nei canali: niente film', none());
        await key('Backspace', 'Backspace', 'ArrowRight', 'Enter', 'Enter'); await type('film'); ok('ricerca nei film', foot().includes('1 / 39')); await key('Backspace', 'Enter'); await type('canale'); ok('ricerca nei film: niente canali', none());
        await key('Backspace', 'Backspace', 'ArrowRight', 'Enter', 'Enter'); await type('show'); ok('ricerca nelle serie', first() === 'Show'); await key('Backspace', 'Enter'); await type('film'); ok('ricerca nelle serie: niente film', none());
        await key('Backspace', 'Backspace', ...Array(3).fill('ArrowLeft'), 'Enter');
        await type('caffe nero'); ok('ricerca generale: accenti e separatore nel titolo', first() === 'Caffè },{ "nero"');
        await key('Backspace', 'Enter'); await type('film'); ok('ricerca generale: tutti, adulti esclusi', $('foot').textContent.includes('1 / 39'));
        await key('Backspace', 'Enter'); await type('la casa di carta'); ok('titolo italiano trova quello inglese', first() === 'Money Heist');
        await key('Backspace', 'Enter'); await type('fil'); let redraws = 0; const mo = new MutationObserver(l => { redraws += l.some(x => x.removedNodes.length) ? 1 : 0; }); mo.observe($('grid'), { childList: true });
        await type('m'); mo.disconnect(); ok('stessi risultati: la griglia non si ridisegna', foot().includes('1 / 39') && !redraws);
        await key('Backspace', 'Enter'); await type('monei'); ok('refuso trovato dopo', first() === 'Money Heist');
        await key('Backspace', 'Enter'); await type('can'); ok('risultati gia dopo 3 lettere', first() === 'Canale 1'); await type('ale 2'); ok('e si restringono', first() === 'Canale 2');
        await key('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter'); ok('avvio dai risultati', src.endsWith('/2.m3u8'));
        await key('Backspace', 'Backspace'); ok('Indietro torna alla tastiera', !!document.querySelector('.key.sel'));
        await key('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter'); time = 5; const now = Date.now; await wait(2300); Date.now = () => now() + 31000; src = ''; await wait(4600); Date.now = now;
        ok('video fermo senza errore: si ricollega', src.endsWith('/2.m3u8') && shown('player'));
        Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden;
        ok('app in secondo piano: video fermato', !shown('player') && title().startsWith('Cerca')); await key('Backspace');
        await key('Backspace', 'Enter'); await type('zzz'); ok('ricerca senza risultati', $('foot').textContent.includes('Nessun risultato'));
        await key('Backspace', ...Array(6).fill('ArrowRight'), 'Enter', 'Enter'); await fetch('/big');
        document.querySelector('[name=pass]').value = 'p&1'; document.querySelector('button').click(); await wait(100); await idle();
        let tidied = 0; new MutationObserver(l => { tidied += l.filter(x => [...x.removedNodes].some(n => n.tagName === 'IFRAME')).length; }).observe(document.body, { childList: true });
        const t = performance.now(); await key('Enter'); await type('film 85999'); for (let i = 0; i < 300 && /in corso/.test($('foot').textContent); i++) await wait(50);
        ok('ricerca in 86.000 titoli (' + Math.round(performance.now() - t) + ' ms)', first() === 'Grande film 85999' && $('foot').textContent.startsWith('1 / 1 '));
        ok('memoria ripulita dopo la lettura', tidied >= 3 && !document.querySelector('iframe'));
    })().catch(e => log.push('FAIL ' + e.stack)).then(() => { const r = document.createElement('pre'); r.id = 'R'; r.textContent = log.join('\n'); document.body.appendChild(r); return fetch('/result', { method: 'POST', body: log.join('\n') }); });
}
const preset = `${shotHome ? "localStorage.progress=JSON.stringify({a:{item:{key:'a',kind:'movie',title:'Un film qualunque'},t:300,d:1000,ts:1},b:{item:{key:'b',kind:'movie',title:'Secondo film'},t:700,d:1000,ts:2}});" : ''}localStorage.cfg=JSON.stringify({url:location.origin,user:'u',pass:'p&1'});addEventListener('load',()=>${shotHome ? "['ArrowRight']" : "['ArrowRight','ArrowRight','Enter','ArrowRight','Enter','ArrowRight']"}.forEach((k,i)=>setTimeout(()=>dispatchEvent(new KeyboardEvent('keydown',{keyCode:{ArrowDown:40,Enter:13,ArrowRight:39}[k]})),300*i+300)));`;
let finish; const result = new Promise(r => { finish = r; });
const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/result') { let b = ''; q.on('data', d => { b += d; }).on('end', () => { s.end(); finish(b); }); return; }
    if (u.pathname === '/player_api.php') { const a = u.searchParams.get('action'); return s.end(JSON.stringify(a === 'get_vod_streams' && big ? BIG : a ? mock[a] : { user_info: { auth: u.searchParams.get('password') === 'p&1' ? 1 : 0 } })); }
    if (u.pathname === '/big') { big = true; return s.end(); }
    if (u.pathname === '/t.js') return s.end(shot ? preset : `${PART === '2' ? "localStorage.cfg=JSON.stringify({url:location.origin,user:'u',pass:'p&1'});" : ''}addEventListener('load',()=>(${scenario})('${PART}'))`);
    if (u.pathname.startsWith('/live/')) { s.statusCode = u.pathname.endsWith('/3.m3u8') ? 404 : 200; return s.end('#EXTM3U'); }
    const f = new URL('.' + (u.pathname === '/' ? '/index.html' : u.pathname), APP);
    if (!f.href.startsWith(APP.href) || !fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
    s.setHeader('Content-Type', { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' }[f.pathname.split('.').pop()] || 'text/plain');
    let body = fs.readFileSync(f); if (u.pathname === '/') body = String(body).replace('<script src="titles.js"', '<script src="t.js"></script>$&');
    s.end(body);
}).listen(0, '127.0.0.1', () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'viera-test-'));
    const child = execFile(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + profile, '--window-size=1920,1080', ...(shot ? ['--virtual-time-budget=4000', '--screenshot=' + path.resolve(shot)] : ['--remote-debugging-port=0']), `http://127.0.0.1:${srv.address().port}/`]);
    child.on('exit', () => { if (shot) finish('screenshot'); });
    const limit = setTimeout(() => finish('FAIL tempo scaduto'), 60000);
    result.then(async r => {
        clearTimeout(limit); console.log(r);
        if (child.exitCode === null) { child.kill(); await new Promise(x => child.once('exit', x)); }
        try { fs.rmSync(profile, { recursive: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Edge may still hold a temp file */ }
        process.exit(/FAIL/.test(r) ? 1 : 0);
    });
});
