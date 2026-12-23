// node test/search.test.cjs
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const w = {}; w.window = w; vm.createContext(w);
for (const f of ['titles.js', 'search.js']) vm.runInContext(fs.readFileSync(__dirname + '/../viera-player/' + f, 'utf8'), w);
const catalog = ['The Godfather', 'The Godfather Part II', 'Il Padrino - Parte III', 'Spider-Man: No Way Home', 'Stranger Things', 'La Casa di Carta', 'Money Heist', 'It', 'Up', '|IT| Breaking Bad 4K',
    'Better Call Saul', 'Interstellar', 'Inception', 'The Lord of the Rings: The Return of the King', 'Il Signore degli Anelli - Il ritorno del re', 'Fast & Furious 9'];
const top = q => { const m = w.Search.matcher(q); return catalog.map(t => [m(w.Search.tokens(t).join(' ')), t]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]); };
assert.equal(top('godfather')[0], 'The Godfather');
assert.equal(top('godfahter')[0], 'The Godfather', 'refuso');
assert.ok(top('padri').includes('Il Padrino - Parte III'), 'parola incompleta');
assert.ok(top('spiderman').includes('Spider-Man: No Way Home'), 'trattino');
assert.equal(top('padrino 3')[0], 'Il Padrino - Parte III', 'numeri romani');
assert.equal(top('breaking bad')[0], '|IT| Breaking Bad 4K');
assert.ok(top('it').includes('It'));
assert.ok(!top('godfather').includes('Inception'));
assert.ok(top('il padrino').includes('The Godfather'), 'italiano -> inglese');
assert.ok(top('money heist').includes('La Casa di Carta'), 'inglese -> italiano');
assert.ok(top('ritorno del re').includes('The Lord of the Rings: The Return of the King'), 'parte del titolo');
assert.ok(top('intersteller')[0] === 'Interstellar' && top('strnager things')[0] === 'Stranger Things', 'refusi');
const pairs = w.TITLES.split('\n'), big = Array.from({ length: 86000 }, (_, i) => w.Search.tokens(pairs[i % pairs.length].split('|')[1]).join(' '));
for (const q of ['il padrino', 'interstellar', 'le ali della liberta', 'il gatto col cappello']) {
    let t = performance.now(); const m = w.Search.matcher(q), a = performance.now() - t; t = performance.now();
    const n = big.filter(x => m(x)).length;
    console.log(q, '=>', w.Search.translations(q).join(' / '), '| traduzione', Math.round(a), 'ms, 86.000 titoli', Math.round(performance.now() - t), 'ms,', n, 'trovati');
}
console.log('ricerca: ok');
