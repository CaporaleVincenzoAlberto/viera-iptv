# Viera Player

Lettore IPTV leggero per i televisori Panasonic con Firefox OS / My Home Screen 2.0 (motore Firefox 34).
Si collega al server compatibile Xtream indicato dall'utente. **Non include né fornisce canali, film o abbonamenti.**

Funzioni: diretta, film e serie per categoria, ricerca mentre scrivi in tutto il catalogo, in una sezione o in una categoria (refusi, titoli italiani e inglesi), preferiti, ripresa della visione, episodio successivo.

## Installazione (PC Windows con Node.js 22, stessa rete del televisore)

1. Sul televisore: MENU > Aiuto > Informazioni su Firefox OS, tieni premuto ROSSO per 10 secondi e attiva Devtools.
2. Leggi l'IP in MENU > Rete > Stato della rete > Dettagli stato.
3. Dal PC: `node deploy.mjs <ip> viera-player`, poi premi OK sul televisore.
4. Al termine disattiva Devtools.

Disinstallazione: `node deploy.mjs <ip> viera-player --uninstall`.

## Comandi

Frecce e OK per navigare, Indietro per tornare. OK su un canale o un film lo avvia subito, riprendendo dal punto salvato.
GIALLO aggiunge o toglie dai preferiti, BLU apre la scheda, VERDE segna come visto o non visto.
Nel video: sinistra/destra saltano con anteprima della scena e accelerano tenendo premuto; OK pausa, giù apre le opzioni. Nelle serie compaiono Salta sigla, Salta riepilogo e Prossimo episodio: OK conferma, Indietro nasconde; Canale +/− passa all'episodio successivo o precedente. In diretta su/giù e Canale +/− cambiano canale.

In Account, «Contenuti per adulti» nasconde (impostazione iniziale) o mostra le categorie per adulti, riconosciute dal nome, e i loro titoli negli elenchi e nella ricerca.

## Limiti

- Provato solo su TX-55EX613E, firmware 3.242.
- I formati riproducibili dipendono dal televisore. Un elemento non supportato si scopre al primo tentativo e da allora resta nascosto.
- Il televisore non riconosce i certificati recenti (es. Let's Encrypt): le copertine passano a `http`, un server solo `https` potrebbe non funzionare.
- Indirizzo, utente e password restano nella memoria del televisore, non cifrati. Con un server `http` viaggiano in chiaro.

## Test

`node test/search.test.cjs`, `node test/run.mjs` (richiede Microsoft Edge) e `node deploy.test.mjs`.

## Dati

`titles.js` contiene coppie di titoli italiano/inglese da Wikidata (CC0). Si aggiorna con `node tools/titles.mjs`.

## Licenza

Tutti i diritti riservati; uso personale gratuito. Vedi [LICENSE](LICENSE).
