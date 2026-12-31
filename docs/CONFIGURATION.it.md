# Pictorium — Configurazione

[← Torna al README](../README.it.md) · [🇬🇧 English](CONFIGURATION.md)

## 🔑 Configurazione

Tutte le variabili usano il prefisso `PICTORIUM_*`. I vecchi nomi `POSTERIUM_*` restano accettati come fallback (con warning di deprecazione una tantum); `PICTORIUM_*` vince sempre. I valori sono letti a livello di modulo, quindi cambiare una variabile richiede un restart. Le richieste scoped `?u=` non ricadono mai sulle chiavi d'istanza.

### Essenziali

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_ADMIN_TOKEN` | *(opzionale)* | Segreto per istanze private: incollalo in Impostazioni → Generali → Sicurezza (solo sessione, muore col tab) per abilitare warmup, svuotamento cache e salvataggi dalla UI. Senza (e senza sessione PIN) le route admin rispondono 401. |
| `PICTORIUM_TMDB_KEY` | *(opzionale)* | Chiave TMDB v3 d'istanza per poster e cataloghi. In alternativa salva le chiavi dall'app: finiscono in uno store cifrato (AES-256-GCM, `0600`) che le richieste Stremio anonime risolvono senza env. |
| `PICTORIUM_REGION` | `IT` | Nazione predefinita per classifiche e disponibilità streaming (`IT`, `US`, `GB`, `FR`, `DE`, `ES`, …). |
| `PICTORIUM_DATA_DIR` | `./data` | Cartella per configurazioni, poster salvati e cache locali. In Docker deve puntare al volume persistente (`/data`, scrivibile da uid 1000). Il file nasce al primo save, quindi "not found" con 0 poster a installazione fresca è normale. |
| `PICTORIUM_REDIS_URL` | *(vuoto)* | Redis nativo (TCP) per HA multi-replica senza volume `/data`. Vince su Upstash REST se entrambi sono settati (nessuna migrazione automatica). Su Kubernetes è letto anche il semplice `REDIS_URL`. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | *(vuoto)* | Credenziali Upstash REST canoniche per deploy serverless. I nomi legacy iniettati da Vercel `KV_REST_API_URL` / `KV_REST_API_TOKEN` portano le stesse credenziali e sono accettati con warning di deprecazione. |
| `PICTORIUM_KV_CACHE` | *(attiva con KV)* | Con Redis/KV, `0` tiene la cache delle risposte solo in memoria (lo stato resta su KV). Utile sulle istanze pubbliche; sconsigliato su serverless. |
| `PICTORIUM_IMAGE_FORMAT` | `webp` | Formato poster per i client che non dichiarano preferenze: `webp` (~25–30% più leggero a pari qualità) o `jpeg` (universale, per client datati). `?fmt=` resta override per richiesta nei due sensi. Richiede restart; il cambio invalida la cache una volta sola. |
| `PICTORIUM_AV_SPECS_URL` / `PICTORIUM_AV_SPECS_REFRESH_HOURS` | GitHub raw / `24` | Snapshot remoto delle specifiche A/V (4K, HDR, Dolby Vision, Atmos, IMAX per id IMDb) aggiornato in background sopra il seed incluso; fail-closed. URL `off` lo disattiva; ore `0` = una volta per processo. |
| `PICTORIUM_THEATRICAL_URL` / `PICTORIUM_THEATRICAL_REFRESH_HOURS` | GitHub raw / `6` | Snapshot remoto giornaliero dei film al cinema o in arrivo ma non ancora digitali, per regione (alimenta i badge "Al cinema" / "Prossimamente" e il filtro film non usciti), aggiornato in background; fail-closed, ignorato se più vecchio di 3 giorni (subentra il rilevamento live TMDB/JustWatch). URL `off` lo disattiva; ore `0` = una volta per processo. |
| `PICTORIUM_AWARDS_URL` / `PICTORIUM_AWARDS_REFRESH_HOURS` | GitHub raw / `24` | Snapshot remoto settimanale di premi (vincitori e candidati) e IMDb Top 250, aggiornato in background sopra le liste incluse; può solo aggiungere premi; fail-closed. URL `off` lo disattiva; ore `0` = una volta per processo. |
| `PICTORIUM_HOSTED_BY` | *(vuoto)* | Sponsor/hosting pubblico: `elfhosted` mostra il banner ElfHosted (rilevamento automatico da host `elfhosted.com`). Vuoto = nessun banner. |
| ~~`PICTORIUM_PUBLIC_INSTANCE`~~ | *(rimossa)* | Vecchio switch, non più letto: se ancora impostato viene ignorato e non apre nulla. Le route admin sono sempre fail-closed senza token o sessione PIN. |

### Chiavi API e provider

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_TVDB_API_KEY` | *(opzionale)* | Chiave TheTVDB per ordinamenti stagioni alternativi, descrizioni episodi e liste TheTVDB (BYOK: header, query `tvdb_key` o chiave del profilo vincono su questa). |
| `PICTORIUM_MDBLIST_KEY` | *(opzionale)* | Chiave MDBList per liste personalizzate, cataloghi anime e rating aggregati. |
| `PICTORIUM_FANART_KEY` | *(opzionale)* | Chiave progetto Fanart.tv per la sezione poster verticali nell'editor (solo server, mai esposta al browser). Senza, la sezione spiega che non è configurata. |
| `PICTORIUM_OMDB_KEY` | *(opzionale)* | Chiave OMDb (letta anche da `OMDB_API_KEY`). Completa i voti IMDb, Rotten Tomatoes e Metacritic che le altre fonti non hanno restituito e abilita IMDb come fonte della trama (solo in inglese). Ogni utente può salvare la propria nel suo spazio. |
| `PICTORIUM_MDBLIST_BATCH_WINDOW_MS` | `75` | Per quanto (ms, max 500) le richieste di rating MDBList vengono raccolte in un'unica richiesta a lotti (fino a 200 titoli, contata come una). `0` disattiva il raggruppamento e il pre-caricamento dal catalogo. |
| `PICTORIUM_RATING_MIN_VOTES` | `10` | Numero minimo di voti per fonte per i rating aggregati MDBList: le fonti con `votes` note sotto questa soglia vengono escluse; `0` disattiva il filtro. Conteggi assenti/malformati restano sempre; RogerEbert è esente. |
| `PICTORIUM_TRAKT_CLIENT_ID` | *(opzionale)* | Client ID API Trakt (registrazione app Pictorium unica) per le liste pubbliche come cataloghi custom e per l'OAuth per-spazio (PKCE, senza secret), e per i voti IMDb letti tramite Trakt (fonte ★ episodio primaria). |
| `PICTORIUM_TRAKT_REDIRECT_URI` | *(opzionale)* | URI di redirect OAuth esatta registrata nella dashboard Trakt (il path è sempre `/api/trakt/callback`, es. `https://your-instance/api/trakt/callback`). Mai derivata dalla richiesta. |
| `PICTORIUM_CUSTOM_RATING_*` | *(non impostate)* | Provider voti personalizzato (`_ENABLED`, `_ENDPOINT`, `_API_KEY`, `_API_KEY_HEADER`) più `PICTORIUM_CUSTOM_RATINGS` per la riga predefinita. Endpoint e header si possono impostare anche dall'editor; la chiave è solo env. Vedi [docs/custom-rating.md](custom-rating.md). |
| `PICTORIUM_IMDB_DATASETS_URL` | `https://datasets.imdbws.com` | Voti IMDb di titoli ed episodi dai [dataset non commerciali](https://developer.imdb.com/non-commercial-datasets/), scaricati da ogni istanza (circa 65 MB al giorno, ogni giorno alle 03:00 UTC) e salvati come `imdb-ratings.bin` nella data dir; su Vercel il file viene creato al deploy e si aggiorna solo al redeploy. Senza storage persistente ogni riavvio riscarica. `off` disattiva. IMDb consente solo l'uso personale e non commerciale. |
| `PICTORIUM_EPISODE_RATINGS_PROVIDER` | `trakt` | Fonte ★ per episodio nelle miniature TV: `trakt` (voto IMDb via Trakt, poi dataset IMDb, poi voto episodio TMDB), `imdb-datasets` (dataset, poi TMDB) oppure `tmdb`/`off` (solo voto episodio TMDB). Senza `PICTORIUM_TRAKT_CLIENT_ID` guidano i dataset. I vecchi valori `cinemeta`/`imdb`/`showgrid` sono alias del default; valori sconosciuti loggano un warning e usano il default. |
| `PICTORIUM_SERIESGRAPH_API_KEY` | *(opzionale)* | Chiave API gratuita di [Series Graph](https://seriesgraph.com/developers) (una per istanza, solo lato server). Abilita la fonte voto **Series Graph** nelle miniature episodio: sono voti della community di Series Graph, non voti ufficiali IMDb o TMDB. Senza chiave l'opzione è visibile ma disattivata; gli episodi senza voti usano la fonte della riga sopra. |
| `TMDB_API_KEY` / `MDBLIST_API_KEY` / `TVDB_API_KEY` | *(optional)* | Nomi senza prefisso accettati come fallback di `PICTORIUM_TMDB_KEY`, `_MDBLIST_KEY` e `_TVDB_API_KEY`. |
| `PICTORIUM_SIMKL_CLIENT_ID` | *(optional)* | Client ID Simkl per le liste Simkl (letto anche da `SIMKL_CLIENT_ID` / `SIMKL_API_KEY`). |
| `PICTORIUM_MULTI_USER_ALLOW_ENV_FALLBACK` | `0` | Solo multi-utente: `1` permette alle richieste di uno spazio utente di ripiegare sulle chiavi env d'istanza (spento di default: ogni spazio consuma la propria quota). |

> [!NOTE]
> **Voti IMDb.** Episodi: Trakt (`/shows/{id}/seasons/{s}/episodes/{e}/ratings`, client ID dell'istanza, nessun login utente), poi dataset IMDb, poi voto TMDB. Titoli: dataset IMDb, Cinemeta, Trakt, JustWatch, poi MDBList. Le richieste Trakt si fermano su un 429 fino a `Retry-After` e passano alla fonte successiva (fail-open). Trakt è citato nel README.
>
> **Quota MDBList.** La quota giornaliera è per account, condivisa tra chiavi e app; le chiamate rating senza chiave vengono saltate (restano i fallback Cinemeta/nativi).
>
> **Trakt OAuth.** Una sola registrazione app Trakt per istanza (client ID + redirect URI, NESSUN client secret: le nuove app Trakt usano PKCE e non ricevono secret — un `PICTORIUM_TRAKT_CLIENT_SECRET` residuo viene ignorato, rimuovilo). Gli utenti collegano il proprio account da Impostazioni → Spazio; Pictorium importa solo la watchlist e le liste standard private, in sola lettura (nessuna scrittura, nessuna cronologia, Smart Lists non supportate). I token sono cifrati con `PROFILE_ENCRYPTION_KEY` su storage persistente; senza persistenza le connessioni si perdono al restart. Disconnect elimina i token locali (verificato, fenced) ma la revoca upstream è best-effort: per revocare davvero l'accesso rimuovi anche l'app da https://trakt.tv/settings/apps.

> **L'ID dello spazio è la chiave dell'addon.** L'UUID dello spazio nel link dell'addon Stremio funziona come una password in lettura: chi ha il link può sfogliare tutti i cataloghi serviti dall'addon (comprese le liste Trakt private) e consuma le chiavi API dello spazio. Condividi il link dell'addon solo con persone di fiducia. Modificare lo spazio richiede comunque il suo segreto.

### Hardening per hosting condiviso

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_POSTER_PARAMS` | *(auto)* | `presets` limita le richieste non-preview a un set finito di render (allowlist cache key, step 5/10/5px, `ac` solo palette, niente free-text/override keyless anonimi); `free` è il comportamento storico. Auto-`presets` su hosting condiviso (`HOSTED_BY=elfhosted` o `MULTI_USER=1`); la preview WYSIWYG resta live negli spazi utente e nelle sessioni sbloccate. |
| `PICTORIUM_PREVIEW_AUTH` | *(auto)* | Su hosting condiviso le preview anonime (`preview=1` senza spazio né sessione) vengono declassate e cachate come normali richieste (niente bypass bot). Spazi utente e sessioni sbloccate restano live. `0` forza OFF, `1` forza ON; nessun effetto sulle istanze private. |
| `PICTORIUM_IMAGE_QUALITY_OPTION` | `0` | Se `1`, mostra sotto l'anteprima delle impostazioni il selettore **Qualità immagini** (bassa / media / alta), separato per poster verticali, poster orizzontali e miniature episodio. I poster cambiano compressione (WebP 72/85/92, JPEG 70/82/92); le miniature episodio in `/meta` cambiano anche risoluzione (larghezza 320/640/1280 px, offset dei badge scalati per corrispondere all'anteprima a 320 px). Senza l'opzione le miniature sono a 640 px sulle istanze private e a 320 px su quelle condivise. Solo istanze private: ignorata con `HOSTED_BY=elfhosted` o `MULTI_USER=1`, dove la qualità resta media. Le miniature episodio sono servite in WebP (JPEG con `PICTORIUM_IMAGE_FORMAT=jpeg` o `?fmt=jpeg`; `?fmt=png` restituisce il render lossless). |
| `PICTORIUM_PROXY_ALLOW_DOMAINS` | *(private: aperto; condivise: deny)* | Allowlist comma-separated di host (sottodomini inclusi) che il proxy addon può contattare. Su istanze condivise una lista non impostata è default-deny: un'istanza pubblica non deve essere un open relay. Le istanze private self-hosted mantengono il comportamento aperto storico. Una lista esplicita vale anche per i cataloghi addon contenuti nei config token (`/c/<token>`), che chiunque può creare. |
| `PICTORIUM_PROXY_ALLOW_ANY` | `0` | **Pericolosa, mai su istanza pubblica**: riapre il proxy addon a qualsiasi host quando non c'è allowlist (open relay / SSRF-by-proxy per chiamanti anonimi). Preferisci `PICTORIUM_PROXY_ALLOW_DOMAINS`. |
| `PICTORIUM_PROXY_ALLOW_UNSIGNED` | `0` | Dalla 1.29.1 il proxy addon serve solo i link creati da Pictorium (finestra Proxy), che portano una firma del target. Imposta `1` per continuare ad accettare i link proxy creati prima della 1.29.1; gli host di una lista `PROXY_ALLOW_DOMAINS` esplicita sono sempre accettati anche senza firma. |
| `PICTORIUM_PROXY_SIGNING_SECRET` | *(generato)* | Segreto che firma i link proxy. Vuoto: 32 byte casuali generati al primo uso e salvati in KV o in `DATA_DIR`. Impostalo sui deploy stateless (senza KV né disco persistente) così i link sopravvivono ai riavvii. |
| `PICTORIUM_TRUST_PROXY` | `0` | Imposta `1` **solo** dietro un reverse proxy/Cloudflare: le chiavi di rate-limit arrivano da `x-forwarded-for` contato da **destra** (l'indirizzo aggiunto dal tuo proxy, vedi `TRUST_PROXY_HOPS`), poi da `x-real-ip`. Gli hop interni (indirizzi privati di ingress o load balancer) e gli edge Cloudflare vengono saltati da soli; se l'hop visto dal tuo proxy è un edge Cloudflare si usa `cf-connecting-ip` (lo scrive Cloudflare). Fuori da Cloudflare `cf-connecting-ip` viene ignorato, perché qualsiasi client può inviarlo. Senza un proxy fidato questi header sono falsificabili, quindi di default non ne viene letto nessuno e i chiamanti anonimi condividono un unico bucket (`local`). |
| `PICTORIUM_TRUST_PROXY_HOPS` | `1` | Con `TRUST_PROXY=1` e senza `CLIENT_IP_HEADER`: quanti proxy fidati aggiungono a `x-forwarded-for` (1-5). Cloudflare e gli hop di rete privata sono già saltati, quindi serve solo con altri proxy pubblici in catena davanti al tuo. |
| `PICTORIUM_CLIENT_IP_HEADER` | *(vuoto)* | Con `TRUST_PROXY=1`, fida esattamente un header (es. `cf-connecting-ip` dietro Cloudflare). Deve portare un solo valore impostato dal proxy: nomi con virgole o invalidi vengono rifiutati con un warning una tantum. |
| `PICTORIUM_ALLOWED_HOSTS` | *(vuoto)* | Hostname pubblici comma-separated fidati come `X-Forwarded-Host` dal controllo same-origin (CSRF). Lascia vuoto salvo che un proxy inoltri un host diverso dall'`Host` della richiesta. |
| `PICTORIUM_RATELIMIT_POSTER_MAX` | `200` | Budget burst del bucket rate-limit dei poster (accettati 10–10000; valori invalidi ricadono su `200`). |
| `PICTORIUM_FRAME_ANCESTORS` | `'self'` (su HF Spaces: `'self' https://huggingface.co https://*.huggingface.co`) | Sovrascrive i `frame-ancestors` CSP. Di default solo l'istanza stessa può incorporare l'app; su HF Spaces (rilevato da `SPACE_ID`/`SPACE_HOST`) è ammessa anche la pagina dello Space su huggingface.co. Gli altri `*.hf.space` non sono mai ammessi di default. |
| `PICTORIUM_CSP_ALLOW_INLINE` | *(vuoto)* | Con `1` torna ad ammettere qualsiasi script inline. Di default le pagine eseguono solo gli script con cui sono state compilate. Serve solo se un proxy davanti a Pictorium riscrive l'HTML e le pagine restano bianche. |

### Multi-utente

| Variabile | Default | Descrizione |
|---|:---:|---|
| `CONFIG_HMAC_SECRET` | *(vuoto)* | Chiave HMAC che firma i link `?config=`/`/c/<config>/` di condivisione e installazione. Obbligatoria in produzione: senza, i token non firmati vengono rifiutati (fail-closed). Accettata anche come `ENCRYPTION_KEY_SECRET`. |
| `PICTORIUM_MULTI_USER` | `0` | Se `1`, abilita gli spazi isolati per utenti su `/u/<uuid>/configure`. La card PIN d'istanza e lo store chiavi API d'istanza vengono nascosti: ogni spazio usa la propria password di sessione e le proprie chiavi, mentre le impostazioni d'istanza si sbloccano con `PICTORIUM_ADMIN_TOKEN`. |
| `PROFILE_ENCRYPTION_KEY` | *(vuoto)* | **Obbligatoria** con `MULTI_USER=1`. Chiave hex a 64 caratteri (AES-256-GCM, genera con `openssl rand -hex 32`). Impostala una volta e conservala: ruotarla rende illeggibili le chiavi API e i token Trakt salvati finché non vengono reinseriti. |
| `PICTORIUM_MAX_MAPPINGS_PER_USER` | `500` | Numero massimo di poster salvabili per ogni spazio utente. |
| `PICTORIUM_MAX_USERS` | *(illimitato)* | Limite massimo di spazi utente creabili. Il default illimitato è mantenuto per compatibilità (istanze esistenti possono già superare qualsiasi tetto fisso); **su istanze pubbliche imposta un valore esplicito** per limitare la creazione di spazi. |
| `PICTORIUM_PUBLIC_STATS` | `1` | Imposta `0` per restituire i conteggi utenti di `/api/status` solo agli admin (la striscia "spazi" in home resta nascosta ai visitatori). |
| `PICTORIUM_USER_RETENTION_DAYS` | `180` | La pulizia admin rimuove gli spazi inattivi da più di questi giorni; `0` = mai. |
| `PICTORIUM_UNUSED_USER_GRACE_DAYS` | `14` | La pulizia rimuove gli spazi mai usati (nessuna attività addon, nessuna chiave salvata) dopo questo periodo; `0` = mai. |

<details>
<summary><strong>Stili di rendering predefiniti</strong></summary>

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_BADGE_STYLE` | `shadow` | Stile badge genere & voto: `shadow`, `pill`, `bar`, `colored`, `bordo`, `vetro`, `minimal`, `ink`. |
| `PICTORIUM_RANKING_BADGE_STYLE` | `default` | Stile badge delle classifiche (`default`, `bar`, `colored`, `pill`, `netflix`). |
| `PICTORIUM_RIBBON_SIDE` | `left` | Lato del nastro Netflix Top 10 (`left` / `right`). |
| `PICTORIUM_RIBBON_ENABLED` | `1` | `1` = nastro all'angolo, `0` = badge classifica centrato. |
| `PICTORIUM_BLUR_ENABLED` | `1` | Attiva o disattiva lo sfondo sfocato cinematografico. |
| `PICTORIUM_TINT_STRENGTH` | `20` | Intensità della tinta di scena per lo sfondo sfocato (0–100). |
| `PICTORIUM_TOP_SHADE` | `50` | Intensità dell'ombra lineare superiore (0–100, `0` = spenta). |
| `PICTORIUM_TOP_SHADE_HEIGHT` | `25` | Altezza dell'ombra lineare superiore in % del canvas poster (0–100, `0` = spenta). |
| `PICTORIUM_BADGE_QUALITY` | `1` | Mostra/nasconde il badge di risoluzione video streaming (4K/FHD). |
| `PICTORIUM_AGE_BADGE` | `0` | Mostra/nasconde il badge di classificazione per età sotto lo stack qualità (etichetta originale del paese, nessuna conversione). |
| `PICTORIUM_AGE_COUNTRY` | `IT` | Paese della classificazione per età (ISO-2, es. `US`, `FR`; `GLOBAL` è rifiutato). Indipendente dalla lingua UI e dalla regione streaming. |
| `PICTORIUM_QUALITY_SOURCE` | `justwatch` | Sorgente live della qualità streaming: `justwatch` (solo JustWatch) o `none` (nessun provider live; il DB locale vale comunque). Il valore legacy `torrentio` e i valori ignoti sono normalizzati a `justwatch` e non causano mai chiamate live a Torrentio. I dati Torrentio servono solo ad ampliare/aggiornare il DB locale `av-specs.json` tramite gli script offline dell'operatore. Catena poster: param `quality` esplicito > DB locale > sorgente live. |
| `PICTORIUM_NETWORK_LOGO` | `1` | Mostra/nasconde il logo del network o studio di produzione. |
| `PICTORIUM_PRE_RELEASE` | `0` | Presentazione dello stato pre-release per i film non ancora in streaming: ON = nastro rosso d'angolo ("In uscita" con la data al cinema o digitale / "Prossimamente" / "Al cinema") più velo scuro finché il film non è uscito; OFF = le stesse etichette come normali badge extra beige (niente nastro, niente velo). Il rilevamento gira sempre per i film recenti/in arrivo. |
| `PICTORIUM_GRADIENT_HEIGHT` | `65` | Altezza percentuale della sfumatura scura inferiore. |
| `PICTORIUM_GLOBAL_BADGES` / `PICTORIUM_RANKING_BADGES` | `1` | Interruttore generale dei badge / dei badge classifica. |
| `PICTORIUM_BADGE_GENRE` / `_BADGE_YEAR` / `_BADGE_RATING` | `1` | Mostra genere, anno e voto nel badge in basso. |
| `PICTORIUM_RATING_SOURCES` / `PICTORIUM_SEPARATE_RATINGS` | *(built-in)* | Fonti voto separate da virgole; `SEPARATE_RATINGS=1` disegna un badge per fonte. |
| `PICTORIUM_BLUR_INTENSITY` / `_BLUR_FADE` / `_BLUR_DARKNESS` | *(built-in)* | Regolazione della sfocatura, stessa scala degli slider dell'editor. |
| `PICTORIUM_TOP_BADGE_SCALE` / `_OFFSET_X` / `_OFFSET_Y` | *(built-in)* | Scala e posizione del badge superiore. Stesso schema per `GENRE_BADGE_*`, `QUALITY_BADGE_*` e `NETWORK_LOGO_*`; `SEPARATE_BADGE_SCALE` ha solo la scala. |
| `PICTORIUM_QUALITY_BADGE_STYLE` / `PICTORIUM_AWARD_BADGE_STYLE` / `PICTORIUM_BADGE_FONT` | *(built-in)* | Stile badge qualità; presentazione dei premi (`badge`, `logo`, `logo-bare`, `laurel`); font dei badge (`inter`, `barlow-condensed`, `oswald`). |
| `PICTORIUM_VIDEO_FORMATS` / `PICTORIUM_QUALITY_MIN` | *(built-in)* | Marchi formato da mostrare (separati da virgole); qualità minima che merita un badge (`SD`, `HD`, `FHD`, `4K`). |
| `PICTORIUM_SASH_ORDER` | *(built-in)* | Priorità del badge superiore: `upcoming`, `rank`, `new`, `award`, `extra` separati da virgole. |
| `PICTORIUM_POSTER_SHAPE` / `PICTORIUM_LOGO_ALIGN` | `poster` / *(built-in)* | Formato predefinito (`poster`, `landscape`) e allineamento del logo (`left`, `center`). |
| `PICTORIUM_LOGO_FIT_ENABLED` / `PICTORIUM_AUTO_ROTATE_CLEAN` | *(built-in)* | Adattamento automatico del logo e rotazione tra i poster clean. |
| `PICTORIUM_DISABLE_CLEAN_POSTERS` | `0` | Esclude le immagini TMDB clean dalla selezione automatica dei poster **verticali**. |
| `PICTORIUM_DISABLE_CLEAN_BACKDROPS` | `0` | Preferisce gli sfondi TMDB con titolo stampato nella selezione automatica **orizzontale**. Usa uno sfondo clean se manca una versione con titolo. Se usavi `PICTORIUM_DISABLE_CLEAN_POSTERS`, imposta questa variabile separatamente dopo l’aggiornamento. |
| `PICTORIUM_EPISODE_METADATA_SOURCE` | *(built-in)* | Fonte dei metadati episodio: `tmdb` o `tvdb`. |

</details>

<details>
<summary><strong>Concorrenza & performance</strong></summary>

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_MAX_CONCURRENT_RENDERS` | Scalato sulla CPU `2`–`8` (`4` in docker-compose) | Render Sharp contemporanei massimi (anti-OOM). Non impostata = `min(8, max(2, availableParallelism()))`; un valore esplicito (1–32) vince sempre, un valore invalido ricade su `4`. |
| `PICTORIUM_MAX_CONCURRENT_FETCHES` | `12` | Fetch upstream/immagini contemporanei massimi nella pipeline (1–32). Chi attende non tiene buffer immagine, quindi questo budget è volutamente più alto di quello dei render. |
| `PICTORIUM_RENDER_SLOT_WAIT_MS` | `15000` | Attesa massima per uno slot di render prima di un 503 limitato (500–60000 ms). Su Vercel senza valore esplicito il default è `7500`. |
| `PICTORIUM_RENDER_QUEUE` | `0` | Coda di render limitata (0–128). `0` = chi attende si accoda fino a `PICTORIUM_RENDER_SLOT_WAIT_MS`; `N` > 0 = oltre `N` si riceve subito un 503 (backpressure invece di coda illimitata). |
| `PICTORIUM_ZOMBIE_GRACE_MS` | `10000` | Per quanto un render abbandonato dal deadline watchdog continua a occupare uno slot prima di essere rilasciato a forza (1000–120000 ms). Lo zombie continua in background finché non termina. |
| `PICTORIUM_RENDER_TIMEOUT_MS` | `30000` | Deadline massima di render prima di un 503 limitato con `Retry-After` (1000–40000 ms). Oltre la deadline il job tardivo non mette mai in cache e non conta doppio il 503. |
| `PICTORIUM_NEGATIVE_CACHE_TTL_MS` | `5000` | Per quanto un render fallito (500/503/404) viene ricordato, per non martellare un upstream rotto (1000–60000 ms). |
| `PICTORIUM_DYNAMIC_POSTER_TTL_MS` | `21600000` (6 h) | TTL di storage per i poster on-demand (non mappati), che guida anche gli header `Cache-Control`/Surrogate (clamp 5 min–24 h, jitter deterministico ±10% per cache key). I poster mappati seguono il refresh giornaliero. |
| `PICTORIUM_IMG_CACHE_MB` | `32` | Budget RAM per la cache byte delle immagini scaricate in-process (0–512 MB, `0` la disattiva). |
| `PICTORIUM_IMG_DISK_CACHE_MB` | `512` (spenta su Vercel) | Tetto della cache delle immagini originali in `DATA_DIR/image-cache` (16–10240 MB, `0` la disattiva). Solo immagini TMDB/TVDB, tenute fino a 60 giorni: un poster rigenerato non riscarica le sue fonti; si eliminano prima i file usati meno di recente. |
| `PICTORIUM_CACHE_MAX` | `4000` | Voci massime nella cache metadati in memoria (deve essere > 100, altrimenti `4000`). Un poster renderizzato occupa 2 voci (~60-110KB webp + header): con 4000 a limitare per primo è il tetto in byte `PICTORIUM_CACHE_MAX_MB`. È il knob del numero di entry: `PICTORIUM_CACHE_MAX_ENTRIES` non viene letto. |
| `PICTORIUM_CACHE_MAX_MB` | `150` | RAM massima per la cache metadati in memoria (deve essere > 10 MB, altrimenti `150`). |
| `PICTORIUM_POSTER_DISK_CACHE` | attivo (spento su Vercel) | Salva i poster renderizzati in `DATA_DIR/poster-cache`: dopo un riavvio/deploy tornano dal disco (~0,4 ms) invece di essere ri-renderizzati a freddo. Dopo un aggiornamento dell'app si serve il vecchio aspetto mentre ogni poster si rigenera in background. Stessi TTL/SWR della memoria; svuotato con il clear della cache o il salvataggio dei default globali. `0`/`false`/`off`/`no` lo disattiva. |
| `PICTORIUM_POSTER_DISK_CACHE_MB` | `512` | Tetto della cache poster su disco (16–10240 MB); si eliminano prima i file usati meno di recente. |
| `PICTORIUM_AUTO_FIT_TIMEOUT_MS` | `1200` | Tetto dello scoring dei poster clean (300–10000 ms). |
| `PICTORIUM_AUTO_FIT_FETCH_TIMEOUT_MS` | `5000` | Tetto dei download immagini del best-fit (1000–15000 ms). |
| `PICTORIUM_AUTO_FIT_CANDIDATE_COUNT` | `8` | Candidati TMDB valutati dal best-fit (1–32). |
| `PICTORIUM_BEST_FIT_ENABLED` | *(auto)* | Non impostata = decidono richiesta e impostazioni salvate; `1` forza il best-fit, `0` lo disattiva. |
| `PICTORIUM_RATING_WAIT_MS` | `1500` | Quanto un render aspetta i voti (300–10000 ms). |
| `PICTORIUM_MDBLIST_TIMEOUT_MS` | `1500` | Timeout richieste MDBList (300–10000 ms). |
| `PICTORIUM_CINEMETA_TIMEOUT_MS` | `1500` | Timeout richieste Cinemeta (300–10000 ms). |
| `PICTORIUM_ANIME_RATINGS_TIMEOUT_MS` | `1200` | Timeout dei voti anime (300–10000 ms). |
| `PICTORIUM_JUSTWATCH_TIMEOUT_MS` | `2500` | Timeout richieste JustWatch (500–10000 ms). |
| `PICTORIUM_CATALOG_TMDB_TIMEOUT_MS` | `2500` | Timeout TMDB nei cataloghi (500–15000 ms). |
| `PICTORIUM_TVDB_TIMEOUT_MS` | `5000` | Timeout richieste TheTVDB (1000–15000 ms). |
| `PICTORIUM_TVDB_EPISODES_BUDGET_MS` | `20000` | Budget totale per la paginazione episodi TheTVDB (5000–60000 ms). |
| `PICTORIUM_TVMAZE_TIMEOUT_MS` | `1500` | Timeout richieste TVmaze (300–10000 ms). |
| `PICTORIUM_SIMKL_TIMEOUT_MS` | `1500` | Timeout richieste Simkl (300–10000 ms). |
| `PICTORIUM_TRAKT_TIMEOUT_MS` | `8000` | Timeout dello scambio token Trakt (100–30000 ms). |
| `PICTORIUM_PROXY_DEADLINE_MS` | `20000` | Scadenza del proxy addon (5000–120000 ms). |
| `PICTORIUM_KV_COMMAND_TIMEOUT_MS` | `2000` | Tetto di un singolo comando Redis/KV (500–10000 ms). |
| `PICTORIUM_CACHE_REFRESH_HOUR` | `3` | Ora (0–23) del refresh giornaliero dei poster mappati. |
| `SHARP_CACHE_ITEMS` | `50` | Dimensione della cache operazioni di libvips. |

</details>

<details>
<summary><strong>Operatività & diagnostica</strong></summary>

| Variabile | Default | Descrizione |
|---|:---:|---|
| `PICTORIUM_SELF_WARMUP` | `1` | Preriscaldamento dei cataloghi core all'avvio (entrypoint Docker). |
| `PICTORIUM_TANISH` | *(non impostata)* | Impostata a `1`: l'impostazione "genere in alto se libero" (Impostazioni → Poster → Genere, voto e anno) diventa "solo in alto": se attiva, il badge genere/rating sparisce (invece di cadere in basso) quando lo slot alto è occupato; se disattiva, comportamento invariato. Solo portrait Standard. |
| `PICTORIUM_WARMUP_TOKEN` | *(non impostata)* | Secondo fattore opzionale per `POST /api/warmup`: se impostata, è accettato un header `x-warmup-token` corrispondente in alternativa a un token admin valido. |
| `PICTORIUM_WARMUP_ORIGIN` | *(derivata)* | Origin usata dal self-fetch del warmup. Default: `VERCEL_URL` se presente, altrimenti `http://127.0.0.1:<PORT>`. |
| `CRON_SECRET` | *(non impostata)* | Segreto che Vercel Cron allega come `Authorization: Bearer …` chiamando `GET /api/warmup`; senza, quella chiamata è fail-closed. |
| `PICTORIUM_LOG_LEVEL` | `info` | `debug`, `info`, `warn` o `error`. Valori invalidi ricadono su `info`. |
| `PICTORIUM_LOG_FORMAT` | `human` | `human` per righe leggibili, `json` per log strutturati. |
| `PICTORIUM_ALLOW_DEV_ADMIN` | `0` | Solo sviluppo: apre le route admin anche su host non loopback. Non impostarla su un'istanza deployata. |
| `PICTORIUM_ALLOWED_HOSTS` | *(vuoto)* | Vedi [Hardening per hosting condiviso](#hardening-per-hosting-condiviso). |
| `PICTORIUM_BIND_IP` | `0.0.0.0` | Solo Docker Compose: interfaccia host su cui viene pubblicata la porta. |
| `PICTORIUM_HOST_PORT` | `8080` | Solo Docker Compose: porta pubblicata sull'host (il container resta su `8080`). |
| `PICTORIUM_NODE_OLD_SPACE` | `384` | Solo Docker Compose: `--max-old-space-size` del container (alzalo per istanze condivise grandi). |
| `SHARP_CONCURRENCY` / `SHARP_CACHE_MEMORY_MB` | `2` / `64` | `2` è anche il default dell'app per la concurrency; senza env la cache è `32`. Il Dockerfile le imposta entrambe, sovrascrivibili in Compose. |
| `UV_THREADPOOL_SIZE` | `8` | Pool di thread libuv condiviso da sharp, resvg, I/O su file e risoluzioni DNS. Impostata dal Dockerfile e sovrascrivibile in Compose; su host con molti core si può alzare a 16. |
| `NODE_MAX_OLD_SPACE` | `384` | **Build arg** dell'immagine (`docker build --build-arg NODE_MAX_OLD_SPACE=1024 …`). `scripts/tune-env.mjs` può suggerire valori tarati. |
| `PICTORIUM_CONTACT_EMAIL` | *(empty)* | Contatto dell'operatore mostrato dal pulsante Segnala di Stremio. |
| `PICTORIUM_RATELIMIT_KV` | *(on with KV)* | `0` tiene i contatori del rate limit in memoria. |
| `PICTORIUM_DEBUG` | `0` | `1` registra la cartella dati all'avvio (storage su file). |
| `PICTORIUM_FILLER_OWN_URL` / `PICTORIUM_FILLER_OWN_REFRESH_HOURS` | GitHub raw / `24` | Snapshot remoto dei filler anime; URL `off` lo disattiva, ore `0` = una volta per processo. |
| `PICTORIUM_KOFI_VPS_CURRENT` / `PICTORIUM_KOFI_VPS_TARGET` | *(unset)* | Valori della barra obiettivo donazioni. |
| `NEXT_PUBLIC_SITE_URL` | *(placeholder)* | Origine pubblica usata dalla sitemap. |
| `NEXT_PUBLIC_POSTER_CDN_URL` / `POSTER_CDN_URL` | *(unset)* | Origine CDN per gli URL pubblici dei poster. |
| `NEXT_PUBLIC_PICTORIUM_FILLER_CORRECTION` | *(off)* | A build time: `1` attiva il prototipo di correzione filler. |
| `TMDB_BASE_URL` / `TMDB_IMG_URL` / `JUSTWATCH_API_URL` / `MDBLIST_API_URL` / `CINEMETA_API_URL` / `TVDB_API_URL` / `TVMAZE_API_URL` / `TRAKT_API_URL` / `SIMKL_API_URL` / `FANART_API_URL` / `KITSU_API_URL` / `ANILIST_API_URL` / `ANIZIP_API_URL` / `IMDB_CHART_URL` | *(official)* | Override degli URL upstream, per test e mirror. Di norma da non impostare. |

</details>

---

## ⚠ Limiti noti

Scelte architetturali deliberate, non bug:

* **Cache poster in-process** (RAM/disco, default 32 MB via `PICTORIUM_IMG_CACHE_MB`): mai in Redis/KV, che conserva solo metadati leggeri e cataloghi. Riversare binari immagine in KV causerebbe bloat RAM e saturazione banda interna.
* **Liste dei premi**: i badge vincitore e candidato arrivano dalle liste incluse nell'app (`src/lib/award-ids.ts`) più lo snapshot settimanale (`PICTORIUM_AWARDS_URL`), senza richieste per singolo titolo. Il regista dei film arriva da TMDB e resta in cache 7 giorni.
* **Persistenza dei rating grezzi MDBList** (48h per le uscite recenti / 7g per i titoli usciti da oltre due settimane; miss dei titoli sconosciuti 24h / 7g; disco o KV): le risposte grezze riuscite del provider — indicizzate per ID IMDb più hash della chiave API, mai in chiaro — vengono salvate anche su storage (`DATA_DIR/mdblist-raw`, un JSON per identità, ≤10000 voci / ≤16MiB applicati per processo da una prune in background innescata dalle scritture, oppure l'envelope L2 condiviso su KV quando è configurato un backend Redis/KV), così i restart servono rating recenti senza rifare le richieste. I record su disco ripopolano la cache in memoria con la loro vita residua (mai estesa); vengono persistiti anche i miss genuini (titolo o voti sconosciuti a MDBList), mai errori e richieste interrotte; le scritture sono fire-and-forget fuori dal percorso caldo con concorrenza limitata (le scritture in eccesso vengono scartate fail-open), le letture sono probe asincroni su singolo file di proprietà dell'operazione di fetch condivisa (una lettura lenta senza altri chiamanti non avvia mai un fetch upstream), e tutta l'I/O è fail-open. La retention converge per processo; scritture concorrenti possono superare temporaneamente i tetti fino alla prune successiva di ciascun processo. La persistenza su disco richiede storage durevole configurato esplicitamente (`PICTORIUM_DATA_DIR` impostata — sempre vera in Docker grazie al default `/data` dell'entrypoint); con il default nudo `./data` o in modalità KV il disco non viene mai letto, scritto o scansionato.
* **Paginazione JustWatch**: la GraphQL upstream pagina solo via `$first` — il server fa overfetch (max 60) e taglia in locale. Uno `skip` profondo può costare più di un fetch upstream.
* **Suite E2E visiva Chromium-only**: snapshot deterministici su un solo browser; Firefox/WebKit non coperti di proposito.
* **HSTS al reverse proxy**: il container non forza `Strict-Transport-Security` con preload (romperebbe LAN/Docker in HTTP). TLS+HSTS stanno a Caddy / Cloudflare / Nginx — vedi il deploy con Caddy sopra.
* **Warmup limitato**: all'avvio si scaldano solo 8 cataloghi core (`WARMUP_CATALOG_IDS`). Scaldare tutto causerebbe 429 TMDB e boot oltre i probe di liveness.
* **Interfaccia in ebraico (RTL)**: `he` è selezionabile tra le lingue, ma il layout non applica la direzione destra→sinistra (`dir="ltr"` fisso in `src/app/layout.tsx`): i testi ebraici sono tradotti, l'impaginazione resta sinistra→destra. La composizione delle etichette tiene conto delle stringhe RTL (es. il numero di stagione sta *dentro* la stringa tradotta, così ogni lingua decide dove metterlo), ma la pagina non è impaginata a specchio.
* **Versione dell'app negli artefatti container**: `APP_VERSION` è automatica e conta i commit dalla versione in `package.json`, quindi richiede la storia git. Il `Dockerfile` del repo esclude `.git` dal build context: senza il build-arg `APP_VERSION` l'immagine riporta la versione base del `package.json`. Le build CI su tag passano il build-arg e riportano la versione di rilascio.
