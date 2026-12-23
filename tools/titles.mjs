// Rebuilds viera-player/titles.js: Italian/English title pairs from Wikidata (CC0). The TV cannot ask Wikidata itself:
// it does not trust its certificate. Run: node tools/titles.mjs
import fs from 'node:fs';
const FILM = 'Q11424', SERIES = 'Q5398426', ANIMATED = 'Q202866', MINI = 'Q1259759', ANIME = 'Q63952888';
// [type, from, to] sitelinks: small ranges stay below the service's 60 s limit
const JOBS = [[FILM, 70, 999], [FILM, 45, 69], [FILM, 35, 44], [FILM, 28, 34], [FILM, 23, 27], [FILM, 19, 22], [FILM, 16, 18], [FILM, 14, 15], [FILM, 12, 13], [FILM, 11, 11], [FILM, 10, 10],
    [SERIES, 20, 999], [SERIES, 8, 19], [ANIMATED, 8, 999], [MINI, 8, 999], [ANIME, 8, 999]];
// "mul" is Wikidata's label shared by all languages: many well-known titles have no separate English one
const pairs = new Map(), failed = [];
async function run([type, from, to], retry = 2) {
    const query = `SELECT ?it ?en ?n WHERE { ?f wdt:P31 wd:${type}; wikibase:sitelinks ?n. FILTER(?n >= ${from} && ?n <= ${to}) OPTIONAL { ?f rdfs:label ?i. FILTER(lang(?i)="it") } OPTIONAL { ?f rdfs:label ?e. FILTER(lang(?e)="en") } OPTIONAL { ?f rdfs:label ?m. FILTER(lang(?m)="mul") } BIND(COALESCE(?i, ?m) AS ?it) BIND(COALESCE(?e, ?m) AS ?en) FILTER(BOUND(?it) && BOUND(?en)) }`;
    try {
        const r = await fetch('https://query.wikidata.org/sparql?' + new URLSearchParams({ query, format: 'json' }), { headers: { 'User-Agent': 'title-list/1.0' }, signal: AbortSignal.timeout(65000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const rows = JSON.parse(await r.text()).results.bindings; // a truncated answer is not valid JSON
        for (const b of rows) {
            const it = b.it.value.trim(), en = b.en.value.trim(), n = +b.n.value;
            if (it.toLowerCase() !== en.toLowerCase() && !/[|\n]/.test(it + en)) pairs.set(it + '|' + en, n);
        }
        console.log(type, from, to, rows.length);
    } catch (e) {
        if (retry) { await new Promise(x => setTimeout(x, 5000)); return run([type, from, to], retry - 1); }
        failed.push([type, from, to].join(' ')); console.log('FALLITA', type, from, to, e.message);
    }
}
const queue = [...JOBS];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await run(queue.shift()); }));
if (failed.length) { console.error('titles.js non aggiornato: fasce mancanti ' + failed.join(', ')); process.exit(1); }
const lines = [...pairs].sort((a, b) => b[1] - a[1]).map(p => p[0]); // best known first
fs.writeFileSync(new URL('../viera-player/titles.js', import.meta.url), '// Italian|English titles from Wikidata (CC0), built by tools/titles.mjs\nvar TITLES = ' + JSON.stringify(lines.join('\n')) + ';\n');
console.log(lines.length + ' coppie');
