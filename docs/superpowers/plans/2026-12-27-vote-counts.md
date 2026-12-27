# Numero di votanti accanto ai voti

Data: 2026-12-27 · Stato: tappe 1-4 fatte (non committate). Esteso a tutti i badge e layout (restano fuori miniature e rating custom). Anteprima globale: numero di esempio. Sui poster veri il badge ★ ha il conteggio solo con fonte singola. Manca la tappa 5 (suite visuale, parità). Restano senza conteggio anche gli stili `costola`, `editoriale`, `credits`. Alla tappa 4: passare i conteggi ai renderer e aggiungerli alle chiavi cache del badge genere. Il voto IMDb da Trakt (ripiego in `cinemeta.ts`) resta senza conteggio; `cinemeta.ts` non modificato.

## Obiettivo

Mostrare quante persone hanno votato accanto a ogni voto, con un'opzione globale **spenta di default**. Con l'opzione spenta URL, chiavi cache e pixel restano identici a oggi.

## Deciso

- Voti separati in colonna: resa **A** (conteggio sotto il voto, più piccolo, opacità ridotta).
- Voti separati in riga (`bottom-pills`): resa **C** (conteggio in linea dopo il voto).
- Badge ★: conteggio subito dopo il voto; **l'anno resta** (è già un'opzione indipendente).
- Il voto IMDb continua a venire dal dataset, poi Cinemeta, poi Trakt. Ordine invariato.

## Regole

- Il conteggio viene **dalla stessa fonte del voto mostrato**, mai mescolato. Senza conteggio si mostra solo il voto.
- Badge ★ con media di più fonti: nessun conteggio. Con una sola fonte: il suo conteggio.
- Formato breve: `487`, `18K`, `1.2M`. Separatore decimale come il voto (punto). Nei render approvati c'era la virgola: da confermare in tappa 3.

## Fonti

| Fonte | Da dove | Tappa |
|---|---|---|
| IMDb | dataset (`numVotes`); ripieghi: MDBList, OMDb `imdbVotes`, JustWatch, Trakt | 1-2 |
| TMDB | `vote_count` dei dettagli (con il voto diretto) | 2 |
| Trakt, Letterboxd, MAL, Rotten Tomatoes, Metacritic | MDBList `votes` (per la critica sono recensioni) | 2 |
| Simkl, AniList, Kitsu | richiede un campo in più nelle richieste dirette | 6 |
| TVmaze, RogerEbert, Cinemeta | non disponibile | mai |

## Tappe

Una per volta, ognuna con ok.

### 1. Dataset IMDb
- `src/lib/imdb-index.mjs`: conservare `numVotes` dei titoli in un `Uint32Array` parallelo (`buildIds`), `VERSION = 2`, controllo lunghezza in `loadImdbIndex` aggiornato, metodo `votes(imdbId)`. Solo titoli, non episodi.
- `src/lib/imdb-ratings-db.ts`: `imdbDatasetVotes()`.
- Il vecchio `imdb-ratings.bin` viene scartato e riscaricato; nel frattempo voto da Cinemeta senza conteggio. Vercel: rigenerato al deploy (`scripts/build-imdb-index.mjs`).
- Test: indice v2, v1 rifiutato. Memoria attesa: circa +6 MB (stima, da misurare).

### 2. Trasporto dati
- `src/lib/ratings.ts`: `AggregatedRatings.votes?: Record<string, number>`, popolato insieme a `sources` in ogni ramo (famiglia+diretti, MDBList, overlay TMDB diretto).
- `src/lib/cinemeta.ts`: il chiamante deve sapere se il voto IMDb viene dal dataset, per abbinare il conteggio giusto.
- Cache grezza MDBList (`MdbRawCacheValue`, `src/lib/mdblist-raw-cache.ts`): campo opzionale accanto a `s` e `f`. Le voci vecchie restano valide senza conteggi (fino a 7 giorni).
- Nessuna richiesta esterna in più.

### 3. Resa
- `src/lib/separate-rating-renderer.ts`: colonna (anche griglia in cornice e pill staccate) e `bottom-pills`. Il conteggio entra in `separateItemsKey`.
- `src/lib/badge-svg/genre-basic.ts`: `voteW` e `buildGenreTextFlow`. Verificare **ogni stile** di badge genere: `notch`, `costola`, `editorial`, `split` potrebbero non passare da lì.
- Il conteggio entra nelle chiavi cache dei badge.
- Varianti non disegnate (`bottom-bar`, `bottom-mono`, `bottom-color`, anelli, linguetta laterale, layout Fresh e card): **in v1 senza conteggio**, salvo decisione diversa.
- Con 5 fonti in colonna controllare l'altezza (+60 px circa con 4).

### 4. Opzione e parità client/server
- Parametro `votes=1` (nome proposto), default globale, nessun per-titolo. Stesso percorso di `sepnat`: `validation.ts`, `poster-config.ts`, `poster-params-hardening.ts`, `stremio-poster-params.ts`, `poster-url.ts`, `poster-runtime-cache.ts`, `ratings-wait.ts`.
- Interruttore nelle impostazioni accanto alla scala nativa; traduzioni in tutte le lingue; `demo-samples.ts` con conteggi di esempio.
- `.agents/render-params.md` aggiornato.

### 5. Verifica
- `node scripts/write-render-version.mjs`.
- Unit: formato, abbinamento fonte/conteggio, parità anteprima (modello `sepnat-preview-parity.test.tsx`).
- Visuale mirata sulle aree badge; con opzione spenta nessuno snapshot deve cambiare.

### 6. Fonti dirette (facoltativa)
- Simkl `ratings.simkl.votes`, AniList `stats.scoreDistribution`, Kitsu `ratingFrequencies`: verificare dal vivo prima di implementare.

## Da verificare

- Che MDBList valorizzi davvero `votes` per ogni fonte: finora visto solo nel codice, nessuna chiamata dal vivo.
