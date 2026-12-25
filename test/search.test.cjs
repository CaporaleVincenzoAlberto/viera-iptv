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
const l = w.Search.list(); w.Search.add(l, big.slice(0, 9)); w.Search.add(l, big.slice(9)); // in two parts, as it is read
assert.equal(w.Search.line(l, 85999), big[85999]);
for (const q of ['padrino', 'gladiatore', 'godfahter', 'spiderman', 'dune', 'intersteller', 'strnager', 'avatra', 'up', 'it', 'the lord rings', 'casa carta', 'star wars 4', '2012']) {
    let t = performance.now(); const m = w.Search.matcher(q), found = new Set(w.Search.find(l, m.words, 0).filter(i => m(w.Search.line(l, i)))), a = performance.now() - t;
    if (m.typos) for (let i = 0; (i = w.Search.next(l, m.maybe, i)) < big.length; i++) if (!found.has(i) && m.typos(big[i])) found.add(i);
    const all = big.flatMap((x, i) => m(x) ? [i] : []);
    assert.deepEqual([...found].sort((x, y) => x - y), all, 'stessi risultati del confronto uno a uno: ' + q);
    console.log(q, '=> primi risultati', Math.round(a), 'ms');
}
console.log('ricerca: ok');
{ // the same titles in one block or in many give the same answers
    const S = w.Search, one = S.list(), many = S.list(); S.add(one, catalog); catalog.forEach(x => S.add(many, [x])); S.add(many, []);
    const re = S.matcher('godfahter').maybe, all = l => { const r = []; for (let i = 0; (i = S.next(l, re, i)) < catalog.length; i++) r.push(i); return r.join(); };
    catalog.forEach((_, i) => { assert.equal(S.line(many, i), S.line(one, i)); assert.equal(S.find(many, ['the', 'padrino', 'it'], i).sort().join(), S.find(one, ['the', 'padrino', 'it'], i).sort().join()); });
    assert.ok(all(one)); assert.equal(all(many), all(one));
}
