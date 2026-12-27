# Ridisegno delle impostazioni: piano a tappe

Stato: **in attesa di approvazione**. Render approvati in `settings-redesign/`.
Si aggiorna questo file alla fine di ogni tappa (casella spuntata + note).

## Decisioni già prese

- Si parte dal poster: due schede in alto, **Poster** e **Generali**.
- Poster = palco scuro con il poster vero, elenco delle parti con il valore attuale, pannello della parte scelta.
- Stili dei badge: **disegnati** nel browser con i builder di `src/lib/badge-svg/`
  (niente ritagli, nessuna chiamata al server). Prima la famiglia, sotto le sue varianti.
- Layout: i **disegni minimal di oggi** (`LayoutMini` in `PosterLayoutPicker.tsx`), più grandi. Niente poster veri.
  Una griglia sola che segue In classifica / Fuori classifica.
- La barra Salva compare solo se c'è qualcosa da salvare.

## Regole valide per tutte le tappe

1. **Cambia solo l'interfaccia.** `useSettingsSession`, `useShapeDefaults`, chiavi salvate, URL dei poster e
   file di render non si toccano. Se una tappa lo richiede, ci si ferma e si chiede.
2. **Il pannello di oggi resta in uso fino alla tappa 11.** Quello nuovo cresce accanto, dietro un interruttore
   di prova locale. Il progetto resta rilasciabile a ogni tappa.
3. **Una tappa è chiusa solo se:** le voci dell'inventario assegnate ci sono e salvano; `tsc` ed eslint puliti; test mirati verdi;
   controllo a occhio nell'app (chiaro, scuro, computer, telefono); schermate mostrate all'utente; ok dell'utente.
4. Nessun commit o push senza ok esplicito.

## Inventario: dove va ogni impostazione

### Poster

| Nuova parte | Voci | Oggi in |
|---|---|---|
| **Preset** (prima riga dell'elenco) | configurazioni rapide; guida "Crea il tuo preset"; i miei preset: salva, aggiorna, elimina, importa, esporta, esporta tutti, nome autore; pubblica; galleria: mi piace, rimuovi, vedi tutti | Preset |
| **Layout** | formato poster; 12 layout; Card solo in classifica, con i suoi 3 colori; layout fuori classifica; regole comuni: font dei badge, badge sopra in maiuscolo, "se non c'è spazio" | Poster, Badge, Posizione |
| **Immagine** | disattiva poster clean; verticale da immagine orizzontale; qualità immagini; sfocatura (tipo, altezza, intensità, preset salvati); sfumatura; velatura; intensità tinta; ombra superiore (intensità, altezza) | Poster, Trasforma |
| **Titolo** | ombra del logo; titolo logo automatico; compatibilità logo verticale e orizzontale; posizione; dimensioni | Poster, Posizione, Trasforma |
| **Classifica** | acceso/spento; stile; numero; freccia di tendenza; posizione; dimensioni | Informazioni, Badge, Posizione, Trasforma |
| **Etichette e premi** | badge extra; stile ("Segui classifica", "Ereditato"); priorità; premi; pre-digitale e In uscita; badge automatici (17 tipi); posizione; dimensioni | Informazioni, Badge, Tag e Network, Posizione |
| **Genere, voto e anno** | genere, voto, anno, secondo genere, generi abbreviati, salta Animation, icona tipo; stile; separatore; colore stella; badge sotto in maiuscolo; genere in alto se c'è spazio; posizione; dimensioni | Informazioni, Badge, Poster, Posizione, Trasforma |
| **Voti separati** | acceso/spento; provider; abilita tutti, solo IMDb; media; scala nativa; layout; colore barra o pill; rating custom (endpoint, prova); posizione; dimensioni | Informazioni, Badge, Posizione, Trasforma |
| **Qualità ed età** | qualità; stile icone; formati A/V; età; stile età; paese classificazione; posizione; dimensioni di gruppo; correzioni dei badge singoli; riunisci al gruppo | Informazioni, Badge, Posizione, Trasforma |
| **Network** | logo; segui il logo del titolo; dove guardare; piattaforme massime; paese streaming; marchi accesi/spenti (con "Altri loghi"); posizione; dimensioni | Informazioni, Tag e Network, Posizione, Trasforma |
| **Miniature** (formato) | accese/spente; layout; stile badge e varianti; provider del voto; voto cerchio (dentro, sotto, a fianco); entrambi; banner filler e stile; sfocatura; posizione badge; cornice; ripristina automatico; rotazione | Miniature, Poster |

Sempre visibili: formato, In classifica / Fuori classifica, "Prova con", zoom e trascinamento, griglia, ripristina.
Verticale e Orizzontale mantengono valori separati, come oggi.

### Generali

| Pagina | Voci | Oggi in |
|---|---|---|
| **Lingua e paese** | lingua; paese classifiche; secondo paese; formato data | Preferenze |
| **Episodi e trame** | fonte metadati episodi; fonte miniature; miniature episodi (stesso valore del formato Miniature); fonte trama | Preferenze |
| **Rotazione ogni 24 ore** | verticale (poster in rotazione); orizzontale; miniature | Preferenze |
| **Cataloghi** | nascondi non ancora usciti; parole chiave stagionali, Halloween, Natale; priorità e nomi | Cataloghi |
| **Aspetto dell'app** | tema; tinta dinamica | Preferenze |
| **Il mio spazio** (solo multiutente) | spazio personale; chiavi personali; Trakt | Il mio spazio |
| **Chiavi API** | chiavi d'istanza: mostra, verifica, rimuovi, importa dal browser, salva; stato dello storage | Dati |
| **Backup** | cosa includere; chiavi in chiaro; esporta; importa; sovrascrivi | Dati |
| **Sicurezza** | PIN: imposta, cambia, rimuovi; token admin | Sicurezza, Dati |
| **Stato e cache** | memoria, uptime, servizi; precaricamento; svuota cache; ripeti configurazione guidata | Dati |

### Comportamenti da non perdere

- [ ] conferma all'uscita con modifiche (Salva / Scarta / Continua), anche prima di installa, esporta, importa e guida
- [ ] avviso di conflitto quando i valori cambiano altrove
- [ ] salvataggio parziale: errore dei cataloghi separato, con "Riprova"
- [ ] apertura diretta su una sezione da toolbar, benvenuto, tour, Trakt, galleria, cataloghi, scelta preset per titolo
- [ ] vecchi nomi delle schede (`rankings`, `badge`, `trasforma`…) ancora validi
- [ ] ricerca: porta al controllo, nel formato in cui esiste
- [ ] tastiera: frecce, Tab, Esc, focus che torna al punto di partenza
- [ ] formati che non hanno un controllo: spiegazione, non sparizione muta
- [x] anteprima flottante su telefono: sostituita dal poster fisso (tappa 9)

## Tappe

- [x] **0. Preparazione.** Hub di installazione già committato a parte (`57480966`); ramo `feat/settings-redesign`, creato sopra quel commit.
      Controllo "nessuna voce persa" in `src/__tests__/settings-redesign-coverage.test.ts`: ogni valore salvato e ogni voce
      della ricerca ha una pagina assegnata. I valori salvati li controlla `npm run typecheck`, la ricerca il test.
      Verifica l'assegnazione, non che il comando sia sullo schermo: quello si aggiunge pagina per pagina dalla tappa 2.
      Cinque valori non hanno un comando nemmeno oggi e restano come sono: `badgePresets`, `customRatingApiKeyHeader`, `logoAlign`,
      `defaultLogoFitEnabled`, `minQuality`. (`qualityGroupLayout` era il sesto: comando aggiunto alla pagina Qualità il 27/12/2026.)
- [x] **1. Render mancanti.** Preset, Immagine, Titolo, Etichette e premi, Voti separati, Qualità ed età, Network;
      pagine Generali non disegnate; barra di salvataggio, uscita, conflitto, errore; tablet. *Ok dell'utente prima del codice.*
      Disegnati il 27/12/2026 (`p*` poster, `g*` generali, `s*` stati, `t*` tablet, `m*` telefono): **approvati**.
      Emerso dai render: la posizione usa una griglia 3x3 oltre ad Automatica / Sopra / Sotto il titolo; con i layout che hanno un aspetto proprio
      le parti mostrano solo "Mostra" + avviso; la qualità delle immagini passa da Generali a Immagine; su telefono il poster fisso sostituisce l'anteprima flottante.
- [x] **2. Struttura.** Finestra, schede, palco, elenco, pannello, ricerca, Salva, uscita, conflitto, aperture dirette, tastiera.
      Dentro si montano per ora le sezioni di oggi: da subito funziona tutto.
      Si apre solo in locale con `?settings=new` (`?settings=old` per tornare). Stessa sessione, stesse guardie e stesse sezioni del
      pannello attuale (`SettingsPanel.tsx`), dentro la nuova finestra (`settings/SettingsShell.tsx`); pagine e ricerca in `lib/settings-pages.ts`.
      Da fare nelle tappe seguenti: valore attuale sotto ogni parte dell'elenco; «Voto» sta ancora in Rating separati, va in Genere, voto e anno (tappa 4);
      l'interruttore generale dei badge extra compare sia in Classifica sia in Etichette (tappa 5); ricerca delle impostazioni su telefono: lente accanto alla chiusura (fatta in tappa 9).

- [x] **3. Generali.** Le dieci pagine. Attenzione a Chiavi, Backup e Sicurezza: si sposta la veste, non la logica.
    Fatta: `SettingsRows.tsx` (righe comuni e contesto che sceglie la veste), `GeneralPrefs.tsx`, `KeyLine.tsx`; le altre sezioni hanno due vesti sulla stessa logica (togliere la vecchia in tappa 11).
    Diverso dai render perché la realtà è diversa: sei chiavi del server (c'è Fanart.tv, Trakt sta nello spazio), una sola fonte per gli episodi, le due lingue della rotazione si sommano, sei sezioni nel backup.
    Da vedere su un server multiutente vero: «Il mio spazio» (provato con risposte finte e test).
- [x] **4. Stili disegnati + Genere, voto e anno.** Componente unico famiglia/varianti con i builder veri; font Inter, Barlow Condensed e Oswald
      caricati nel browser; confronto disegno/poster per tutti i 21 stili; fondo chiaro/scuro dove uno stile rende poco (Vetro).
    Fatta: `StyleGallery.tsx` (famiglie e varianti), `PlacementGroup.tsx` (posizione, scala, valori precisi), `GenrePage.tsx`.
    Scelta dell'utente: le famiglie tengono le icone piccole di oggi (`BadgePreview`), i disegni veri stanno solo nelle varianti. Vale anche per le tappe 5 e 6.
    Fondo unico marrone scuro: basta anche per Vetro. Costola: sul poster verticale è in piedi, nel disegno è in riga (in piedi non si leggerebbe).
    L'interruttore «Voto» è anche in Voti separati fino alla tappa 6.
- [x] **5. Classifica + Etichette e premi.** Riuso del componente della tappa 4.
    Fatta: `RankingPage.tsx`, `LabelsPage.tsx` (con la sotto-pagina «Scegli una per una»), `useTopBadges.ts` (regole di accensione, ordine e aspetto del numero, usate anche dal pannello di oggi).
    Classifica: nastro, numero e badge stanno in un solo elenco di 8 famiglie; il lato compare solo per nastro e numero.
    «Segui classifica» / «Ereditato» esistono solo in orizzontale, come oggi: riga «Stesso stile di».
    Ordine: trascinamento e frecce della tastiera; col dito, pulsanti su e giù.
    La voce di ricerca «Tag e Network» porta alla pagina Network.
- [x] **6. Voti separati + Qualità ed età + Network.**
    Fatta: `RatingsPage.tsx`, `QualityPage.tsx`, `NetworkPage.tsx`, `LogoTiles.tsx`, `SingleBadges.tsx`, `SliderField.tsx`; `useNetworkFollow.ts` e `useCustomRatingTest.ts` sono usati anche dal pannello di oggi.
    Accendere Voti separati riaccende anche badge e voto, se erano spenti: senza non si vedrebbero.
    Scelte dell'utente: freccetta sulle famiglie con varianti; ogni numero ha cursore, valore scrivibile, doppio clic e pulsante di ripristino; barra Salva sottile e sempre visibile, con Salva spento se non c'è nulla; finestra di uscita con un pulsante grande e due uguali sotto.
    «Segui il logo del titolo» tolto dalla pagina (tappa 7, scelta dell'utente): con Sopra/Sotto il logo è già agganciato. Se era salvato spento, scegliere una posizione lo riaggancia; il pannello di oggi lo mostra ancora fino alla tappa 11.
    Difetto del motore non toccato: spento con «Sopra/Sotto il logo» somma le coordinate fisse alla posizione relativa (`poster-badge-geometry.ts`) e il logo finisce fuori dal poster.
- [x] **7. Layout + Immagine + Titolo + Preset.** Layout: riuso dei disegni attuali.
    Fatta: `LayoutPage.tsx`, `ImagePage.tsx`, `TitlePage.tsx`, `PresetTile.tsx`; `useLayoutChoice.ts` è usato anche dal pannello di oggi; `PresetsPanel`, `VisualPresetsSection` e `SharedPresetsSection` hanno due vesti sulla stessa logica.
    Le vecchie sezioni Poster non sono più montate nel nuovo pannello.
    Layout: la griglia segue In classifica / Fuori classifica sotto il poster. In fondo resta il ripristino del solo formato aperto.
    Immagine: fascia in basso con miniature disegnate dai numeri del preset; in più «Spenta», che prima non si poteva scegliere.
    Preset: sei configurazioni rapide, le altre su richiesta; dei propri, «Applica» in riga e il resto nei tre puntini.
    Da provare: galleria dell'istanza su un server multiutente vero; posizione del titolo in orizzontale con layout Standard.
- [x] **8. Tocca il poster.** Toccare una parte apre il suo pannello; trascinare e ridimensionare con il motore attuale (`PosterBadgeDragLayer`);
      "Valori precisi" al posto di Trasforma e Posizione.
    Fatta: `PosterBadgeDragLayer` ha una modalità `stage` (una parte alla volta, quella della pagina aperta); `POSTER_PAGES[].family` lega pagina e parte.
    Tocco = apre la pagina, trascinamento = sposta, angoli = misura, doppio clic = ripristina, Maiusc = dritto, frecce = 1 px. Sotto i 5 px è un tocco.
    Fresh e Card: le parti aprono la pagina ma non si muovono. Layout propri: non comunicano le parti, il tocco apre Layout. Sfondo: apre Immagine.
    Il nastro di classifica non ha riquadro dal motore: area di tocco fissa nell'angolo, non si sposta.
    Il pulsante sotto il poster apre l'editor grande (badge singoli, griglia, cornici).
    Il palco chiede al server le posizioni a ogni modifica: un disegno in più per ogni anteprima.
    Dopo la tappa 8, su idea dell'utente: «Rating separati» si chiama «Rating»; fonti sempre visibili (valgono anche per la media), i separati sono un'opzione dentro la pagina, niente interruttore accanto al titolo.
    Alla tappa 9: Miniature sul palco, poster più grande su telefono (la riga di aiuto ruba spazio).
- [x] **9. Miniature, telefono e tablet.**
    Fatta: `ThumbnailPages.tsx`, quattro pagine (Layout, Immagine, Voto, Banner filler; `THUMBNAIL_PAGES`); la vecchia `ThumbnailSettingsSection` resta solo nel pannello di oggi.
    Miniature spente: ogni pagina mostra solo l'interruttore. La rotazione delle miniature è in Generali > Rotazione ogni 24 ore.
    Palco: il voto si sposta e si ridimensiona; il banner ad angolo si tocca e apre la sua pagina, la barra no (il motore non dice dov'è). Layout fissi: il tocco apre Layout.
    Telefono: poster più alto (niente riga di aiuto); ricerca del titolo e ingrandimento sono due pulsanti; mentre si cerca un titolo il poster lascia il posto ai risultati.
    Tablet: finestra a tutto schermo, comandi a sinistra e poster grande a destra.
    Corretto anche nel pannello di oggi: a miniature spente l'anteprima dava errore (richiesta a TMDB vietata dalla CSP), ora è una normale immagine.
    Alla tappa 11: voci di ricerca per le singole parti delle miniature (l'indice è condiviso col pannello di oggi).
- [x] **10. Rifinitura.** 19 lingue, ebraico e arabo da destra a sinistra, testi lunghi (tedesco), tema chiaro, lettori di schermo, contrasto, movimento ridotto.
    Fatta: tutte le pagine aperte in 19 lingue a 360, 820 e 1440 px cercando testi tagliati, chiavi mancanti e scorrimento laterale; ebraico e arabo guardati a occhio.
    Nomi di stili, network e preset su due righe invece che troncati; lo stesso per i valori nell'elenco e per In classifica / Fuori classifica.
    axe-core (WCAG A e AA) su tutte le pagine in chiaro e scuro, computer e telefono, finestra di uscita compresa. Corretti: arancione e grigio su `surface2` (classe `settings-shell`), titolo delle pagine generali per i lettori di schermo su telefono, nome del pulsante Svuota.
    Movimento ridotto: transizioni del pannello azzerate.
- [x] **11. Passaggio.** Il nuovo pannello diventa l'unico; aggiornare i test legati alle vecchie schede; togliere interruttore, codice e traduzioni orfane;
      aggiornare documentazione e note. Batch finale completo: unit, visuale, parity, `/code-review`.
    Fatta: tolti le vecchie schede, l'interruttore `pictorium_settings_preview`, i componenti rimasti senza uso e 83 traduzioni per lingua.
    `settings-values.test.tsx` raccoglie le verifiche sui valori che stavano nei test delle vecchie schede.
    La ricerca trova le singole pagine delle miniature.
    Test del browser spostati sul pannello nuovo (`e2e/settings-helpers.ts`); immagine della pagina stato aggiornata.
    Dalla revisione: `usePaintedPlacement.ts` (cursori e ripristini agiscono sul titolo mostrato, dentro o fuori classifica; una cornice salvata mostra il suo ripristino), elenco del telefono chiuso dalla scorciatoia, Invio di composizione ignorato nelle parole stagionali.
    Poster di prova: `usePreviewSample.ts` mostra un titolo il cui layout disegna davvero la parte aperta (in classifica o fuori) e non lo cambia se va già bene. I layout «scena» ignorano stile, posizione e misura di ogni parte; le etichette e i premi compaiono solo fuori classifica. Se nessun layout usa la scelta, la pagina lo dice (`FixedStyleNote`).
- [ ] **12. Commit e push.** Solo su ok.

Dipendenze: 1 → 2 → il resto. 3 è indipendente da 4-7. 5 e 6 dipendono da 4. 8 dipende da 4-7. 11 per ultima.

## Rischi

| Rischio | Contromisura |
|---|---|
| Una voce si perde nello spostamento | inventario + test della tappa 0 |
| Molti test cercano le vecchie schede | il pannello vecchio resta fino alla 11; si riscrivono i passaggi di navigazione, non le verifiche sui valori |
| Il badge disegnato differisce dal poster | stessi builder; confronto dei 21 stili in tappa 4 |
| `BadgeDefaultsSection` (1894 righe) mescola più parti | divisa una parte per volta, tappe 4-6 |
| Verticale e Orizzontale si influenzano | test di indipendenza dei formati a ogni tappa Poster |
