# Ridisegno dell'editor: piano a tappe

Stato: **approvato il 2026-12-27**, si procede una tappa per volta. Render approvato in `editor-redesign/`.
Si aggiorna questo file alla fine di ogni tappa (casella spuntata + note).

## Decisioni già prese

- Una colonna di strumenti, un solo pannello, il poster grande al centro della scena.
- Sfondo: **Luce del poster**, cioè l'immagine scelta molto sfocata e scurita. Cambia con il titolo e con l'immagine.
- Layout: gli **stessi disegni delle impostazioni** (`LayoutMini`), più grandi. Nessuna anteprima generata:
  il server disegna solo il poster grande, al clic.
- Le parti hanno gli **stessi nomi e gli stessi comandi** delle nuove impostazioni.

## Scelte confermate dall'utente

1. **Strumenti:** Layout, Immagine, Titolo (nel render era «Logo»), Badge, Trama; «Ordinamento e miniature» solo per le serie.
   Badge apre l'elenco delle sue parti: Classifica, Etichette e premi, Genere, voto e anno, Rating, Qualità ed età, Network.
   Così la colonna resta quella del render, senza dodici voci.
2. **Trasforma e Posizione spariscono come schede.** Posizione e dimensioni stanno nella pagina di ogni parte, come nelle impostazioni.
3. **Preset in cima a Layout**, dettagli del titolo (ID e link) dietro il nome in alto a sinistra. Oggi occupano l'inizio di ogni scheda.
4. **Uscita senza conferma**, come oggi: è una scelta voluta e ha i suoi test.
5. **«Segui il titolo» del Network** non ha più un interruttore: scegliendo «Sopra» o «Sotto il titolo» si aggancia da solo, come già deciso per le impostazioni.
6. **Niente vista «Nel catalogo»**: era nel render, tolta su richiesta dell'utente.

## Regole valide per tutte le tappe

1. **Cambia solo l'interfaccia.** Valori salvati, URL dei poster, `usePosterSaveActions`, `useShapeSwitch`, `useShapeAutoSelect`,
   `useMappingDirty` e file di render non si toccano. Se una tappa lo richiede, ci si ferma e si chiede.
2. **L'editor di oggi resta in uso fino alla tappa 12.** Quello nuovo cresce accanto, dietro un interruttore di prova locale
   (`pictorium_editor_preview`). Il progetto resta rilasciabile a ogni tappa.
3. **Nessun poster in più senza motivo.** Ogni tappa controlla nella scheda di rete quante immagini chiede al server.
4. **Una tappa è chiusa solo se:** le voci dell'inventario assegnate ci sono e salvano; `tsc` ed eslint puliti; test mirati verdi;
   controllo a occhio nell'app (chiaro, scuro, computer, telefono); schermate mostrate all'utente; ok dell'utente.
5. Nessun commit o push senza ok esplicito.

## Cosa si riusa e cosa no

| | |
|---|---|
| **Si riusa così com'è** | `LayoutMini`, `StyleGallery`, `PlacementGroup`, `SliderField`, `SettingsRows`, `LogoTiles`, i disegni degli stili (`drawGenreStyle` e simili), `PosterBadgeDragLayer` in modalità `stage`, `usePerTitleBadgeGeometry` |
| **Si riusa la logica, cambia la veste** | `PosterOptions`, `BackdropOptions`, `LogoOptions`, `PlotControls`, `EpisodeGroupControls`, `PerTitlePresetChooser` |
| **Non si riusa** | le pagine intere delle impostazioni (`GenrePage`, `RankingPage`…): leggono e scrivono i valori **generali**. Montarle nell'editor cambierebbe tutti i poster invece del titolo aperto. Le pagine dell'editor sono nuove, sottili, fatte con gli stessi pezzi |

## Inventario: dove va ogni comando

| Nuovo posto | Voci | Oggi in |
|---|---|---|
| **Barra in alto** | indietro; nome, anno, tipo; dettagli (TMDB, IMDb, TVDB e altri link, posizione in classifica, «clean», non salvato / salvato); prova in Stremio; salva; nel menu: salva solo l'immagine, togli dai miei poster | testata, Dettagli, sotto l'anteprima |
| **Barra sotto il poster** | verticale, orizzontale; ingrandisci (badge singoli, griglia, cornici). **Nuovo:** originale | intestazione dell'anteprima |
| **Layout** | preset: configurazioni rapide, i miei preset, collegamento alle impostazioni generali; 12 layout; 3 colori di Card; avviso se fuori classifica il layout è diverso; font dei badge; cornice stagionale | preset, Badge → Aspetto, Badge → Voti |
| **Immagine**, verticale | griglia per gruppo: senza testo, lingue, Fanart, TVDB; ordine TMDB o Best Fit; scegli la migliore; dettagli del punteggio; indirizzo esterno (anche TPDb); rotazione ogni 24 ore con lingue incluse; aggiungi o togli dalla rotazione; escludi e ripristina; immagine base da uno sfondo; sfocatura e sfumatura con preset salvati, altezza, intensità, dissolvenza, oscurità, tinta; ombra superiore e altezza | Poster, Trasforma, Badge → Aspetto |
| **Immagine**, orizzontale | sfondi TMDB, TVDB, Fanart; automatico; ordine; scegli il migliore; indirizzo esterno; rotazione; escludi e ripristina; stesse sfumature, con valori propri | Sfondi, Trasforma |
| **Titolo** | loghi TMDB e TVDB per lingua; mostra altri; logo da indirizzo; titolo scritto e il suo font; senza logo; posizione; dimensioni; cornice: togli per questo titolo, usa quella generale | Logo, Posizione, Trasforma |
| **Badge → Classifica** | acceso/spento; stile (nastro, numero, badge) e varianti; posizione; dimensioni; cornice | Badge → In alto, Posizione, Trasforma |
| **Badge → Etichette e premi** | testo automatico, dall'elenco o libero; stile, «Ereditato»; premi: testo o logo; posizione; dimensioni; cornice | Badge → In alto, Posizione, Trasforma |
| **Badge → Genere, voto e anno** | acceso/spento; genere, anno, voto; stile; posizione; dimensioni; cornice | Badge → Voti, Posizione, Trasforma |
| **Badge → Rating** | fonti, abilita tutte, solo IMDb; voti separati e layout; rating personalizzati; posizione; dimensioni; badge singoli (da «Ingrandisci», come oggi); cornice | Badge → Voti, Posizione, Trasforma |
| **Badge → Qualità ed età** | qualità, stile, formati rilevati, marchi scelti, ripristina; età, paese, stile; posizione; dimensioni; badge singoli e riunisci al gruppo (da «Ingrandisci», come oggi); cornice | Badge → Qualità, Posizione, Trasforma |
| **Badge → Network** | acceso/spento; stile del logo; segui il titolo; posizione; dimensioni; cornice | Badge → Aspetto, Posizione, Trasforma |
| **Badge → Colori** | colore in alto e in basso: automatico, scelto, codice esadecimale, ripristina; quale colore è davvero usato e dove | Badge → Aspetto |
| **Trama** | testo, salva, ripristina; puntino se c'è una trama scritta a mano | Trama |
| **Ordinamento e miniature** (serie) | ordine degli episodi: automatico, TMDB, TVDB, AniZip, gruppi; salva ordine; miniature degli episodi e studio | Stagioni |

### Solo nelle impostazioni generali, come oggi

Lato del nastro, secondo genere, generi abbreviati, separatore, colore della stella, maiuscolo, icona del tipo, ombra del logo,
qualità delle immagini, priorità delle etichette, piattaforme. L'editor non può salvarli per un titolo: non li mostra.

### Comportamenti da non perdere

- [ ] modifiche non salvate di un formato conservate passando all'altro, e salvate insieme
- [ ] modifiche mai trasferite al titolo aperto dopo
- [ ] verticale e orizzontale indipendenti
- [ ] «Prova in Stremio» mostra lo stato salvato e avvisa se ci sono modifiche
- [ ] salvataggio: in corso, riuscito, errore con nuovo tentativo; Ctrl+S; un solo invio alla volta
- [ ] «Salva solo l'immagine» non blocca layout e badge
- [ ] rimozione con conferma; uscita immediata senza conferma
- [ ] apertura diretta su Trama (Ordinamenti) e su Stagioni o studio (Miniature)
- [ ] primo titolo senza attesa: i pannelli si caricano in anticipo e la home non li scarica
- [ ] colore mostrato = colore dipinto, senza richieste in più
- [ ] layout con aspetto proprio: spiegazione al posto dei comandi che non hanno effetto
- [ ] profilo da sbloccare, chiave mancante e benvenuto invariati
- [ ] anteprima: caricamento, errore, riprova

## Tappe

- [x] **0. Preparazione.** Controllo «nessuna voce persa».
    Fatta: `src/lib/editor-pages.ts` (strumenti e parti, con nomi e ordine delle impostazioni) e `src/__tests__/editor/editor-redesign-coverage.test.ts`:
    ogni valore salvato per un titolo ha una pagina; se ne manca uno il typecheck fallisce (provato togliendo la trama).
    Verifica l'assegnazione, non che il comando sia sullo schermo: quello si aggiunge pagina per pagina.
    Senza comando nemmeno oggi, restano come sono: `backdropScale`, `backdropOffsetX`, `backdropOffsetY`, `ribbonSide`. `qualityGroupLayout` ha avuto il suo comando il 27/12/2026 (pagina Qualità: Verticale / Orizzontale), qui e nelle impostazioni.
    L'interruttore di prova passa alla tappa 2: prima non c'è niente da accendere.
- [x] **1. Render mancanti.** Badge aperto su una parte; Titolo con posizione e dimensioni; preset; Immagine con rotazione, esclusi e sfumatura;
      Colori; Stagioni; dettagli del titolo; orizzontale; tema chiaro; tablet; errore di salvataggio. *Ok dell'utente prima del codice.*
      Render fatti il 2026-12-27 in `editor-redesign/` (`a`/`b` computer, `tab` tablet, `tel` telefono): approvati il 2026-12-27.
      Le altre parti dei Badge non sono disegnate: seguono la pagina «Genere, voto e anno» e le impostazioni.
- [x] **2. Struttura.** Interruttore di prova; barra in alto, strumenti, pannello, scena con «Luce del poster», barra sotto il poster; salva, menu, dettagli,
      prova in Stremio, cambio formato. Nei pannelli si montano per ora i comandi di oggi: da qui l'editor nuovo è già usabile per intero.
      Fatta il 2026-12-27: `EditorShell.tsx`, `useEditorPreview.ts`, stili `.ed-*` in `globals.css`, test in `EditorShell.test.tsx`.
      Si accende con il pulsante «Prova il nuovo editor», visibile solo in sviluppo; si spegne dai dettagli del titolo.
      Provvisorio, da togliere nelle tappe 3-7: linguette Trasforma e Posizione dentro Immagine, Titolo e Badge; colori, network, sfocatura e cornice ancora sotto Layout.
      Poster chiesti all'apertura: 6, come oggi. Sfondo: copia da 92 px, sfocata in piccolo e ingrandita; provato con immagine bianca.
      Errore di salvataggio: il pulsante diventa «Riprova» e resta la notifica di oggi, al posto del riquadro del render (sarebbero stati due avvisi).
      «Ricomincia» e «Originale» non ci sono: tappa 10.
- [x] **3. Layout e preset.** Griglia con i disegni delle impostazioni, font, cornice stagionale.
      Fatta il 2026-12-27: `LayoutTool.tsx`, `usePerTitleLayout.ts` (logica tolta da `BadgeControls`, usata da entrambi gli editor), `PosterLayoutPicker` con `large`, `PerTitlePresetChooser` con `page`.
      I preset sono una pagina a parte, aperta dalla prima riga di Layout. Miniature con il tramonto delle impostazioni, non con il titolo (scelta dell'utente, 2026-12-27).
      Colori, network e sfocatura restano sotto Layout, con l'aspetto di prima, fino alle tappe 4 e 7.
- [x] **4. Immagine.** Griglia prima di tutto, il resto in righe che si aprono.
      Fatta il 2026-12-27: `ImageTool.tsx`, `Fold.tsx`, `useTitleGradient.ts` (sfumatura, usata anche dall'editor attuale), `settings/BandStyles.tsx` (stili della fascia, usati anche dalle impostazioni).
      La pagina resta montata anche quando non si vede: sceglie il poster migliore e la rotazione di un titolo mai salvato.
      Chiesto dall'utente nella stessa tappa: logo che porta alla home; «Salva solo poster» a vista accanto a Salva; colonna di sole icone a destra del poster
      (in alto verticale, orizzontale, modifica poster; in fondo «Testa URL Stremio» e rimuovi; sul telefono resta una riga sotto il poster); il menu della freccia non c'è più.
      Un solo strumento «Ordinamento e miniature» (nuova voce `ui.orderingAndThumbnails`, 19 lingue).
- [x] **5. Titolo.** Loghi, titolo scritto, posizione e dimensioni.
      Fatta il 2026-12-27: `TitleTool.tsx`, `useTitlePlacement.ts` (scala automatica, limiti e cornice, usati anche dall'editor attuale); posizione e misura con il `PlacementGroup` delle impostazioni.
      Il titolo scritto è sempre disponibile (oggi solo se TMDB non ha loghi): vince sul logo, e scegliere un logo lo svuota.
      «Senza titolo» (nuova voce `ui.withoutTitle`, 19 lingue) usa le azioni di oggi: su un titolo già salvato togliere il logo si salva subito.
      Il suggerimento sul trascinamento resta nascosto fino alla tappa 9.
- [x] **6. Badge, prima metà.** Elenco delle parti con il valore attuale; Classifica; Etichette e premi; Genere, voto e anno.
      Fatta il 2026-12-27: `BadgesTool.tsx` (elenco con il valore di ogni parte, pagine Classifica, Etichette e premi, Genere).
      Gallerie degli stili in `settings/BadgeGalleries.tsx`, usate da impostazioni ed editor; `TitleLabelPicker`, `useTitleRankStyle`, `useBadgeFrames` condivisi con l'editor attuale.
      Classifica ed etichette hanno un solo interruttore salvato (`rankingBadges`): le due pagine lo dicono (`ui.topBadgesTogether`).
      Rating, Qualità, Network e Colori sono già nell'elenco, ma aprono i comandi di oggi (`part` / `only`) fino alla tappa 7; Network e Colori hanno lasciato Layout.
- [x] **7. Badge, seconda metà.** Rating; Qualità ed età; Network; Colori. Da qui Trasforma e Posizione non servono più.
      Fatta il 2026-12-27: `RatingQualityPages.tsx`, `NetworkColorsPages.tsx`, `BadgePlacementFrame.tsx`.
      Con l'editor attuale condividono `useTitleNetworkFollow` e `useAccentControls`; con le impostazioni le gallerie in `BadgeGalleries.tsx`.
      Network senza «Segui il titolo» (decisione 5): scegliere una posizione qualsiasi riaggancia il logo al titolo.
      Ritocchi su richiesta: l'interruttore di Rating accende e spegne solo il voto (genere e anno restano come sono);
      miniature delle famiglie di stili tutte della stessa misura, in editor e impostazioni; frasi nuove ricontrollate nelle 19 lingue.
- [x] **8. Trama e Stagioni.** Studio delle miniature compreso: si cambia da dove si apre, non lo studio.
      Fatta il 2026-12-27: `PlotControls`, `EpisodeGroupControls` ed `EpisodePreview` hanno la proprietà `page` (stessa logica, aspetto nuovo).
      Una stagione si apre sul posto e mostra i suoi episodi con le miniature (richiesta dell'utente); un episodio apre lo studio su di sé, «Vedi tutti» sul primo.
      La trama non salvata si perde cambiando strumento, come nell'editor attuale.
- [x] **9. Tocca il poster.** Tocco = apre la parte, trascinamento = sposta, angoli = misura, come nelle impostazioni.
      Le posizioni costano un disegno in più al server: si chiedono solo quando servono (puntatore sul poster, o pagina di una parte aperta).
      Fatta il 2026-12-27: `edit-view/PosterTouch.tsx`, sopra lo strato delle impostazioni (`PosterBadgeDragLayer`, con le nuove opzioni `framesFixed` e `onReady`).
      Posizioni chieste solo con mouse o tastiera sul poster, con un tocco, o con la pagina di una parte aperta; una volta per ogni versione del poster. All'apertura: zero.
      Parti ferme (il tocco apre solo la pagina): dentro una cornice, Network fissato a mano, nastro della classifica, layout con aspetto proprio. Con il puntatore il pannello non ruba il focus, con Invio sì.
      Titoli fuori classifica con posizioni proprie nelle impostazioni generali: il trascinamento parte da dove la parte si vede. I cursori della pagina mostrano ancora il valore di base, come nell'editor attuale.
      Corretto dopo, con l'ok dell'utente: in un titolo mai salvato il primo cambio di formato copiava misure e posizioni dall'altro formato
      (`useShapeSwitch.ts`: ora l'ultimo ripiego sono i valori generali, come all'apertura).
- [x] **10. Le cose nuove.**
      «Originale»: l'immagine senza elementi. «Ricomincia»: torna all'ultimo salvataggio, con conferma.
      Fatta il 2026-12-27. «Originale» (occhio) si spegne da sola appena il poster cambia; nessun disegno del server.
      «Ricomincia» riapre il titolo (`reopenTitle` nel contesto) e butta le bozze di tutti e due i formati e della trama; lo strumento aperto resta.
      «Modifica poster» non apre più una finestra (richiesta dell'utente): il tasto mostra sul poster una barra con Gruppi / Badge singoli, Cornici e Griglia
      (`ArrangeBar` in `PosterTouch.tsx`, stesso `PosterBadgeDragLayer`). Con la barra aperta il tocco sceglie la parte e non apre la pagina; su telefono il pannello si nasconde.
      `PerTitleBadgeEditor` resta solo per l'editor di prima: eliminarlo alla tappa 12.
      **Limite già presente:** senza logo né testo scritto, il titolo automatico si può trascinare ma non si sposta (`poster-url.ts` manda `oy` solo con un logo o un testo).
- [x] **11. Telefono, tablet e rifinitura.** 19 lingue, da destra a sinistra, testi lunghi, tema chiaro, lettori di schermo, contrasto, movimento ridotto.
      Fatta il 2026-12-27. Disposizione a colonna sotto 560px, o sotto 820px se lo schermo è alto più di 520px; il telefono sdraiato ha il poster di fianco (`max-height: 520px`).
      Tablet dritto: 5 riquadri per riga. Schermi stretti o bassi: «Ordinamento e miniature» diventa `ui.orderingsNavShort` (il nome intero resta ai lettori di schermo), sotto 430px in alto resta solo l'anno.
      Su telefono gli angoli per ridimensionare compaiono solo con «Modifica poster»; campi a 16px (iOS non ingrandisce la pagina); testo mai sotto 12px, tranne la voce lunga (11,5px).
      Provate tutte le pagine nelle 19 lingue a 360px, più 320, 768, 844x390 e 1440. Non provato su un telefono vero.
- [x] **12. Passaggio.** Il nuovo editor diventa l'unico; aggiornare i test; togliere interruttore, codice e traduzioni orfane; aggiornare la guida iniziale,
      i contratti in `.agents/` e la documentazione. Batch finale completo: unit, visuale, parity, `/code-review`.
      Fatta il 2026-12-27. Via interruttore, componenti di prima e testi non più usati; `useRightTabs` è diventato `useEditorLanding`.
      `EditorShell` ha una `key` per titolo: aprendone un altro si riparte dalla prima pagina, e «Modifica poster» non resta acceso.
      Persi di proposito: frecce della tastiera sulla griglia delle posizioni (un Tab per casella, come nelle impostazioni) ed «Esporta sfumature».
      Il server accetta ancora `sample=title`, che nessuno chiede più. `public/Screen/editor.jpg` del README mostra ancora l’editor di prima.
- [ ] **13. Commit e push.** Solo su ok.

Dipendenze: 0 e 1 → 2 → il resto. 3, 4, 5 e 8 sono indipendenti fra loro. 7 dipende da 6. 9 dipende da 5 e 7. 12 per ultima.

## Differenze dal render

- **Parti cliccabili con i layout che hanno un aspetto proprio** (Strappo, Vinile, Manifesto…): il motore non dice dove sono titolo e badge.
  Nel render le avevo misurate a mano. Nell'app il tocco apre Layout, come già succede nelle impostazioni.
  Per averle davvero serve un lavoro sul motore di resa, fuori da questo piano.
- **Miniature dei layout:** disegni, non il poster del titolo.

## Rischi

| Rischio | Contromisura |
|---|---|
| Un comando si perde nello spostamento | inventario + test della tappa 0 |
| Un comando dell'editor modifica i valori generali | niente pagine delle impostazioni montate nell'editor; un test per pagina verifica che i valori generali non cambino |
| Verticale e orizzontale si influenzano | `useShapeSwitch` non si tocca; test di indipendenza già presenti, da tenere verdi a ogni tappa |
| Molti test cercano le schede di oggi (`In alto`, `badge-section-*`, `.editor-panel-footer`) | l'editor di oggi resta fino alla 12; poi si riscrivono i passaggi di navigazione, non le verifiche sui valori |
| Sfondo sfocato pesante su telefono | immagine piccola ingrandita e sfocatura fissa; misura in tappa 2 |
| Scritte poco leggibili su sfondi chiari | velo scuro fisso; controllo del contrasto con un'immagine quasi bianca in tappa 2 |
