# Provider di metadati per Plex

> 🇬🇧 English version: [`PLEX.md`](./PLEX.md)

Pictorium può fare da **Custom Metadata Provider** di Plex (Plex Media
Server 1.43.0 o successivo). Plex chiede a Pictorium i poster delle librerie
Film e Serie, con lo stile del tuo spazio Pictorium.

Pictorium non chiede mai il token Plex, non lo salva e non si collega al tuo
server Plex: è Plex a chiamare Pictorium, non il contrario.

## URL del provider

| Libreria | URL da aggiungere in Plex |
|---|---|
| Film | `https://<tua-istanza>/api/plex/movie` |
| Serie | `https://<tua-istanza>/api/plex/tv` |

Su un'istanza multi-utente (`PICTORIUM_MULTI_USER=1`) l'URL contiene il
**token media server** del tuo spazio al posto dell'UUID:

```text
https://<tua-istanza>/api/plex/t/<token>/movie
https://<tua-istanza>/api/plex/t/<token>/tv
```

Si crea in **Impostazioni → Spazio → Plex (media server)**. I due URL sono
visibili una sola volta, subito dopo la creazione: Pictorium salva solo un
hash del token. Il token è casuale (non contiene l'UUID dello spazio né
chiavi), e anche gli URL di poster ed episodi che Plex riceve portano lo
stesso token (`mst=`) invece dell'UUID. **Rigenera** lo sostituisce e
**Revoca** lo cancella: da quel momento ogni URL di provider, poster e
miniatura con il vecchio token risponde `404` (le altre repliche entro 30
secondi). Cancellare lo spazio cancella anche il token.

Chi conosce il token può generare poster con il tuo stile e le tue chiavi API
salvate finché non lo revochi. Su un server Plex condiviso gli altri
amministratori vedono l'URL.

Non mettere mai `api_key` o altre chiavi in questi URL. Il provider ignora le
chiavi inviate con la richiesta e usa solo quelle salvate nello spazio (o,
su un'istanza personale, quelle dell'istanza).

## Configurazione in Plex

1. Plex Web → **Impostazioni → Agenti metadati → Aggiungi provider**, incolla
   l'URL Film. Ripeti con l'URL Serie.
2. **Aggiungi agente** "Pictorium Film": provider primario **Pictorium
   Movies**, poi **Plex Movie** come provider aggiuntivo (fornisce cast,
   recensioni e il resto). Stessa cosa per le serie con **Pictorium Series** +
   **Plex Series**.
3. Libreria → **Modifica → Avanzate → Agente**: scegli il nuovo agente.
4. Avvia **Aggiorna tutti i metadati** sulla libreria.

Plex scarica ogni poster una volta e lo conserva. I poster con badge live
(classifiche, Top 10) si aggiornano solo quando Plex aggiorna i metadati di
quel titolo.

## Cosa restituisce il provider

| Elemento | Immagine predefinita | Altre immagini proposte |
|---|---|---|
| Film, serie | Poster Pictorium (verticale, stile e modifiche per titolo dello spazio) | Poster TMDB semplice, sfondo TMDB |
| Stagione | Poster TMDB della stagione | — |
| Episodio | Still TMDB, o la miniatura episodio Pictorium se nello spazio sono attive le **Miniature episodi** | Still TMDB semplice |

Il poster TMDB semplice è sempre la seconda scelta: se Pictorium non riesce a
generare un poster (rate limit, TMDB lento) in Plex puoi comunque sceglierne
uno normale.

Il match usa, in quest'ordine: l'id esterno inviato da Plex (`tmdb://`,
`imdb://`, `tvdb://`), un tag id nel nome del file o della cartella
(`{tmdb-550}`, `{imdb-tt0137523}`, `{tvdb-81189}`), poi una ricerca TMDB per
titolo ordinata per titolo e anno. I testi seguono la lingua della libreria
inviata da Plex; la lingua del poster segue quella dello spazio.

## Endpoint

Percorsi relativi all'URL del provider.

| Metodo | Percorso | Risposta |
|---|---|---|
| `GET` | *(radice)* | Definizione `MediaProvider` |
| `POST` | `/library/metadata/matches` | Miglior match, o fino a 10 candidati con `manual=1` |
| `GET` | `/library/metadata/{ratingKey}` | Un elemento (`includeChildren=1` per serie e stagioni) |
| `GET` | `/library/metadata/{ratingKey}/images` | Elenco immagini |
| `GET` | `/library/metadata/{ratingKey}/children` | Stagioni di una serie, episodi di una stagione (paginato) |
| `GET` | `/library/metadata/{ratingKey}/grandchildren` | Tutti gli episodi di una serie (paginato, prime 60 stagioni) |

La paginazione usa `X-Plex-Container-Start` (da 1) e `X-Plex-Container-Size`
(default 20, massimo 500), come header o parametri query.

### Identificatori stabili

Plex li salva e non devono mai cambiare:

- identificatori: `tv.plex.agents.custom.pictorium.movie`,
  `tv.plex.agents.custom.pictorium.tv`;
- rating key: `tmdb-movie-{id}`, `tmdb-show-{id}`, `tmdb-season-{id}-{n}`,
  `tmdb-episode-{id}-{s}-{e}`;
- guid: `{identificatore}://{tipo}/{ratingKey}`.

### Codici di risposta

| Codice | Significato |
|---|---|
| `200` | Elemento o match (una lista vuota è un "nessun match" valido) |
| `400` | Richiesta malformata, o token assente nell'URL su istanza multi-utente |
| `404` | Elemento sconosciuto, token sconosciuto o revocato, o provider disattivato sull'istanza |
| `413` | Body del match oltre 16 KB |
| `429` | Rate limit (bucket `plex`), vedi `Retry-After` |
| `502` / `503` | TMDB non disponibile, timeout, o nessuna chiave TMDB nello spazio |

## Per chi gestisce l'istanza

| Variabile | Default | Effetto |
|---|:---:|---|
| `PICTORIUM_PLEX_PROVIDER` | attivo sulle istanze personali, **spento** con `MULTI_USER=1` o `HOSTED_BY=elfhosted` | `1` attiva il provider, `0` lo spegne. L'hosting condiviso deve attivarlo esplicitamente quando il carico delle scansioni è accettabile. |
| `PICTORIUM_RATELIMIT_PLEX_MAX` | `300` | Burst del bucket rate-limit `plex` (10–10000), ricarica 10 richieste/s per IP client e spazio. |

API di gestione del token (solo proprietario, secret o password, `no-store`):
`GET /api/users/{uuid}/media-server-token` → `{ active, createdAt, providerEnabled }`,
`POST` → `{ token, createdAt }` (l'unica volta in cui il token in chiaro viene
restituito), `DELETE` → `{ revoked }`. Storage: `user:{uuid}:mst` e
`mst:{sha256}` in KV, oppure `users/{uuid}/media-server-token.json` e
`media-server-tokens.json` in `DATA_DIR`.

Una scansione di libreria fa un match e una richiesta di metadati per titolo
dall'IP del server Plex, poi un download del poster per titolo (bucket
`poster` esistente). Una prima scansione di 2.000 titoli genera 2.000 poster
freddi: dimensiona il budget di render (`PICTORIUM_MAX_CONCURRENT_RENDERS`) e
i limiti sopra prima di aprire il provider su un'istanza pubblica.
