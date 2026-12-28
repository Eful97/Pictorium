# Ridisegno della pagina Cataloghi

Stato: **tappe da 1 a 7 fatte, non committate; e2e streaming da adattare e verifiche finali sospese in attesa di altre aggiunte** (2026-12-28).
Prototipo di riferimento (privato): <https://claude.ai/artifact/N5SdbgrZc9XLAGPZfr3ygE>

## Obiettivo

La pagina mostra i cataloghi attivi **nell'ordine in cui escono in Stremio**, in una lista sola, e si comandano da lì.
Oggi è divisa per provenienza (personali, JustWatch, piattaforme o Top 10 scelte, anime), mentre ordine, nomi e visibilità
stanno nella finestra "Priorità & Nomi".

## Deciso

- Film e Serie **affiancati** nella riga del catalogo (uno sotto l'altro sotto i 1024px), senza selettore. Deciso il 2026-12-28 dopo la tappa 3: sostituisce il selettore Film | Serie.
- Sulla pagina i poster sono solo verticali, anche per i cataloghi con formato orizzontale in Stremio (deciso il 2026-12-28).
- Resta lo scorrimento attuale: poster sovrapposti, striscia orizzontale, apertura al passaggio del mouse, massimo 10 poster.
  Clic sul poster: editor. Clic sul resto della striscia: griglia completa.
- Telefono più piccolo e calmo della prima bozza (misure sotto).
- La finestra "Aggiungi catalogo" resta com'è.

## Regole del lavoro

1. Una tappa per volta, con schermate e ok dell'utente prima della successiva.
2. Nessun commit o push senza ok esplicito.
3. **Nessun cambio ai dati salvati, al manifest o agli id.** Si usano le azioni che esistono già in `src/lib/useCustomCatalogs.ts`.
4. Il gestore attuale resta raggiungibile fino alla tappa 7: l'app è rilasciabile a ogni tappa.
5. Tappa chiusa solo con: `tsc` ed eslint puliti, test mirati verdi, controllo a occhio (chiaro, scuro, computer, telefono).
6. Prima della tappa 1: chiudere le modifiche non committate già presenti. Toccano `globals.css`, `AppShell.tsx` e le
   traduzioni, cioè file che servono anche qui.

## Come si uniscono Film e Serie

In Stremio Film e Serie sono **due cataloghi distinti**, ognuno con posizione, nome, home e formato propri.
La riga unica è solo una vista: non aggiunge dati salvati.

**Si uniscono** se valgono tutte:
- stessa origine: Top 20, stessa piattaforma, stesso catalogo personale misto, oppure stessa Top 10 (servizio, paese
  e fonte), con gli accoppiamenti di `pairCuratedLists`: ammette varianti diverse quando la coppia è univoca (esempio: Rai);
- entrambi accesi;
- uno accanto all'altro nell'ordine;
- nomi compatibili: nessuna rinomina → si uniscono; due rinomine → solo se uguali, tolto il suffisso "Film" o "Serie TV";
  una sola → restano separate.

Titolo della riga unita senza rinomine: per gli anime `ui.trendingAnime`, per Crunchyroll la parte prima di " — ", negli altri
casi il nome senza suffisso. Un nome confermato senza modifiche non salva rinomine.

In ogni altro caso restano due righe. Chi oggi li ha separati li ritrova separati: la pagina non sposta nulla da sola.

**Azioni sulla riga unita:** ordine, nome, accensione, home, formato ed eliminazione valgono per entrambi.
- Nome: si scrive su tutti e due gli id con lo stesso schema dei nomi di base. Se torna uguale a quello di base, la rinomina si
  cancella (come oggi: altrimenti il nome non seguirebbe più il paese).
- Home o formato diversi tra i due: il menu lo dice e non cambia nulla finché non si tocca il comando.

**Separa Film e Serie:** mostra due righe, da spostare subito. Se restano vicine, alla visita dopo tornano unite.
**Unisci:** compare sulle righe separate della stessa origine e porta la Serie accanto al Film.

## Vincoli già nel codice

| Vincolo | Effetto sulla pagina |
|---|---|
| Anime di base in fondo (`partitionAnimeCatalogsLast`, usata dal manifest) | Deciso il 2026-12-28: restano in fondo finché l'utente non li sposta in Riordina (marcatore in `catalogOrder`) |
| Top 20 e altri cataloghi di base si spengono, non si eliminano | Nessuna voce "Elimina" nel menu |
| Un catalogo personale misto si accende e si spegne intero | Da separati, l'interruttore agisce su entrambi: il messaggio lo dice |
| Un catalogo personale misto si elimina solo intero | Da separati, "Elimina" avvisa che spariscono Film e Serie |
| Una Top 10 può essere mista (`all`) | Riga singola, a tutta larghezza |
| Formato con tre valori: segue il globale, verticale, orizzontale | Il menu li offre tutti e tre |
| Fonte Top 20 separata per Film e per Serie, non disponibile con la classifica globale | La scelta usa la logica di `RankingSourceSection`, per slot |
| Marchio JustWatch solo se quello slot viene davvero da JustWatch | L'icona segue Film o Serie selezionato |
| Chi non ha mai scelto le Top 10 vede tutte le piattaforme storiche | Molte righe: poster caricati solo quando la riga si avvicina allo schermo |

## Dove finisce ogni comando

| Oggi | Domani |
|---|---|
| Torna alla home | Resta |
| Aggiorna liste | Menu della pagina; "Aggiorna adesso" nel menu della singola riga |
| Priorità & Nomi | "Riordina" |
| Aggiungi catalogo | Resta |
| Filtri per piattaforma | Tolti: la lista è una sola. Si riconsiderano alla tappa 8 se con molte righe manca qualcosa |
| Fonte Top 20 | Frase sopra la lista |
| Accendi/spegni, casetta home, cestino | Interruttore sulla riga; il resto nel menu "…" |
| Data di aggiornamento sotto ogni scheda | Nel menu; sulla riga solo se manca o è vecchia |
| Credito della lista MDBList anime | Resta visibile sulla riga anime |
| Nome dell'addon e della lista d'origine | Menu "…" |
| Variante della Top 10 (pillola) | Accanto al nome, altrimenti due righe avrebbero lo stesso nome |
| Rinomina, nome originale, ripristina nome | Clic sul nome su computer, "Rinomina" nel menu; il nome originale sta sotto il campo |
| Frecce, trascinamento, selezione multipla, in cima, in fondo | "Riordina" |
| Eliminazione di gruppo con conferma | "Riordina", con la stessa conferma |
| Emoji nei nomi | Menu della pagina |
| Parole chiave stagionali | Menu della pagina: apre la sezione che c'è già nelle impostazioni |
| Ripristina ordine, nomi, liste di base | Menu della pagina, con conferma |
| Impostazioni, riga "Priorità & Nomi" | Porta alla pagina Cataloghi in "Riordina" |

## Misure

| | Computer | Telefono (sotto 760 px) |
|---|---|---|
| Poster verticale | 137 × 206, sovrapposti di 26 | **104 × 156**, sovrapposti di 16 (oggi 146 × 216) |
| Riga | Riquadro con luce del primo poster | Senza riquadro né luce, striscia fino al bordo |
| Testata | Maniglia, nome, fonte, numero, Film/Serie, interruttore, "…" | **Una sola riga: nome, Film/Serie, "…"** |
| Interruttore Stremio | Sulla riga | Nel menu "…" |
| Trascinamento | Dalla maniglia, sempre | Solo in "Riordina" |
| Tocco sul nome | Rinomina | Apre la griglia |
| Azioni della pagina | "Riordina", "…", "Aggiungi catalogo" | "…" e "+"; "Riordina" sta nel menu |
| Menu | Vicino al pulsante | Dal basso |

Su uno schermo da 375 × 760 si vedono quasi tre cataloghi. Aree da toccare di almeno 44 px in altezza.

## Tappe

### 1. Un solo elenco dei cataloghi (nessun cambio visibile)

- Estrarre da `CatalogManagerModal.tsx` la costruzione dell'elenco e le regole per accendere ed eliminare in
  `src/lib/catalog-inventory.ts`: funzioni pure, usate dal gestore attuale.
- Aggiungere il raggruppamento Film/Serie con le regole sopra. Per le Top 10 riusare `pairCuratedLists` e poi tenere solo le
  coppie vicine: da sola accoppia anche liste lontane.
- Test nuovi: **stesso ordine del manifest** (con ordine vuoto, parziale, id vecchi e anime); unione e separazione; rinomina
  uguale al nome di base; misto personale; liste con varianti.
- Test esistenti del gestore verdi senza modifiche.

### 2. Riga del catalogo

- `src/components/catalogs/CatalogRow.tsx`: testata, colonne Film e Serie, striscia, stati di caricamento, vuoto, errore con "Riprova" e
  chiave TMDB mancante, **per singola riga**.
- La striscia è quella di `SimklCard`: si estrae la parte dei poster, senza riscriverla. Il gruppo di regole `.posters` in
  `globals.css` prende le nuove misure tramite variabili.
- Verificare la nitidezza: oggi le miniature sono `w185`, poche per 137 px su schermi ad alta densità.
- Test: tastiera, colonne Film e Serie, icona della fonte per slot, segno "già salvato".

### 3. Pagina con la lista unica

- `CataloghiView.tsx` mostra le righe attive nell'ordine del manifest al posto delle sezioni; in fondo "Non attivi", chiuso,
  senza caricare poster.
- Ogni riga carica i dati dalla sua fonte attuale (JustWatch, piattaforme, Top 10, personali, anime), solo quando si avvicina
  allo schermo. Una fonte rotta non blocca le altre.
- Restano: griglia completa con caricamento a pagine, posizione di scorrimento al ritorno, contesto per le scene stagionali.
- "Priorità & Nomi" resta al suo posto.
- È la tappa più rischiosa: la fa la sessione principale.

### 4. Comandi sulla riga

- Interruttore, rinomina, menu "…" (home, formato, fonte Top 20, separa o unisci, aggiorna, elimina).
- Messaggio con **Annulla** per spegnere, separare ed eliminare. L'annullamento dell'eliminazione deve riportare anche
  posizione, nome, home, formato e fonte Top 20 collegata: `removeCustomCatalog` e `removeStreamingSelection` li puliscono.
  Se non si riesce a ripristinare tutto, si usa una conferma prima di eliminare, senza Annulla.
- Menu usabile da tastiera, con ritorno del focus al pulsante.
- Fatto il 2026-12-28: eliminazione **con conferma nel menu, senza Annulla** (un catalogo personale riaggiunto avrebbe id nuovi).
  La fonte Top 20 è una **frase senza riquadro sopra la lista**, con tutte le fonti (deciso il 2026-12-28, niente voce nel menu). In "Non attivi" ogni voce ha l'interruttore per riaccenderla.

### 5. Riordina

- Righe compatte con maniglia, frecce, in cima, in fondo, selezione multipla e azioni di gruppo.
- Trascinamento con pointer events, valido anche col dito (il gestore usa il drag HTML, inaffidabile sul tocco), con
  scorrimento automatico ai bordi. Su computer si può partire anche dalla maniglia della riga normale: le strisce si chiudono.
- Una riga unita sposta i due id insieme. Si salva l'ordine completo con `setCatalogOrder`, come oggi.
- Test: riga unita, selezione multipla, anime fermi in fondo, tastiera.

### 6. Telefono e menu della pagina

- Misure e testata da telefono come in tabella, menu dal basso, "Riordina" nel menu.
- Menu della pagina: aggiorna, emoji, parole stagionali, ripristini con conferma.
- Prova su un **telefono vero**: trascinamento col dito, scorrimento della striscia che non blocca quello della pagina, menu.
- Controllo in arabo ed ebraico: striscia, menu e frecce da destra a sinistra; nomi lunghi in tedesco.

### 7. Via il vecchio

- Si eliminano `CatalogManagerModal.tsx`, le sezioni e i filtri non più usati, le traduzioni rimaste orfane.
- La riga nelle impostazioni e `settings-search-index.ts` puntano a "Riordina".
- I test del gestore si spostano sui nuovi componenti: **ogni comportamento coperto oggi resta coperto**, con un elenco
  vecchio test → nuovo test. Aggiornare `e2e/pictorium-streaming-catalogs.spec.ts`.
- Aggiornare `.agents/catalog.md` e la guida in `docs/` dove nominano la finestra.

### 8. Chiusura

- Testi nuovi tradotti in tutte le lingue di `src/lib/translations/`.
- Controllo voce per voce della tabella "Dove finisce ogni comando".
- Prova con molte righe (piattaforme storiche più una decina di personali): fluidità, richieste di rete, bisogno di un filtro.
- Batch completo di `AGENTS.md`, revisione del diff, voce nel changelog. Commit e push solo su ok.

## Rischi

- **Ordine diverso da Stremio:** coperto dal test della tappa 1, che confronta pagina e manifest.
- **Impostazioni perse:** coperto dalla tabella dei comandi e dall'elenco dei test alla tappa 7.
- **Annulla incompleto dopo un'eliminazione:** alla tappa 4 c'è già l'alternativa.
- **Troppe richieste con molte righe:** caricamento vicino allo schermo, controllo alla tappa 8.

I poster generati per Stremio non cambiano: `RENDER_VERSION` non va rigenerata, salvo modifiche a file di render.
