# Pictorium - Render Parameters (Client ↔ Server)

## Indice rapido

Cerca il titolo indicato e leggi la sezione pertinente.

| Argomento | Heading da cercare |
|---|---|
| Geometria e badge | «Registro della geometria badge», «Badge Genere/Rating», «Badge Ranking/Extra», «Quality badge pack», «Badge contenuto», «Controllo dei SINGOLI badge» |
| Stili e colori | «Accento automatico adattivo», «Stili additivi», «Pillola a notch», «Gradiente fondo poster», «Cornici chrome» |
| Loghi e rating | «Logo Network», «Riga multi-rating», «Colonna rating separati», «Logo titolo», «Logo clean poster», «Logo testuale» |
| Layout | «Geometria per layout whole-poster», «Base portrait senza poster clean», «Layout copertina Fresh», «Layout "scena"», «Layout copertina Card» |
| URL, editor e preset | «Parametri URL (query string)», «Trascinamento diretto dei badge», «Regola di ancoraggio», «Preset personali» |
| Cache e implementazione | «Performance senza pixel», «Files coinvolti» |

> **Source of truth.** This file is the canonical map of every visual render parameter
> in Pictorium. The client preview is a single `<img src={previewUrl}>` that loads
> `/api/poster/{type}/{id}` — the same endpoint used by Stremio. There is no
> duplication: preview = final poster. When this file and the code disagree on
> current behavior, **CODE WINS** — update this file. Vale solo per la
> descrizione fattuale del comportamento attuale rispetto a documentazione
> obsoleta: mai su requisiti utente, contratti pubblici o policy di sicurezza.

Quando modifichi un parametro di resa visiva, ispeziona l'implementazione
condivisa e i consumer interessati (URL client e lato server) e aggiorna solo
quelli toccati — mai edit speculari forzati su entrambi i lati per cambi
solo-server al renderer condiviso. Lo skill `poster-sync` guida il workflow.

## Registro della geometria badge

Scala e offset di tutte le famiglie di badge (18 parametri) sono definiti in
`src/lib/badge-geometry-params.ts`: nome query, limiti, schemi, catena server,
overlay per formato e hardening della cache derivano da lì. Restano scritti a mano
l'emissione degli URL (l'ordine dei parametri è un contratto) e stato/controlli
dell'editor: `badge-geometry-params.test.ts` fallisce se uno di quei file non ne
nomina uno (controlla la presenza, non ogni singolo uso). Le altre famiglie di parametri non sono ancora migrate.

## Livelli di design: Contenuto vs Chrome

Due livelli, mai mescolati:

- **Badge di Contenuto** (genere, ranking, extra): espressivi, stilabili dall'utente
  (`shadow`/`pill`/`bar`/`colored`/`bordo`/`vetro`/`minimal` in basso;
  `default`/`pill`/`colored`/`bordo`/`vetro`/`netflix` in alto).
- **Chrome di Sistema** (qualità streaming, network logo, rating separati/multi):
  marchi tecnici fissi, mai stilabili. Qualità e rating separati/multi usano la
  pill satinata (come Dolby/IMAX sul poster); il logo network **non** è una pill
  (mark SVG ricolorato + ombra baked nel bitmap, vedi tabella). Restano coerenti
  per **griglia** (stessa linea top, stessi margini), non per materiale.

## Griglia superiore (chrome top line ~39px, portrait @500×750 = `STD_W×STD_H`, scala 100%)

Il canvas di consegna è `STD_W=500 × STD_H=750` (`src/lib/image-utils.ts`);
i vecchi valori @380×570 erano il riferimento di design, non la griglia
spedita. Le misure contano sui **box visibili**, mai sui bitmap (che includono
il padding ombra trasparente `TOP_SHADOW_PAD=14`, `badge-svg-shared.ts`):

- Network: bitmap == box, `top = netPadY(round(18 × CH/570) = 24) + NETWORK_LOGO_SHIFT_Y(10)` → **34**; l'inchiostro cade a **39** (padding ombra baked `shadowBlur 4 + 1`).
- Qualità: bitmap `top = netBaseTop(24) - 10 + 5 = 19`, + `qoy` di fabbrica **6** → box a **39** (+14 pad).
- Ranking pill: bitmap `top = toy + pillTopGap(10)`, box a **24** (+14 pad; px assoluti, non scalano col canvas).
- Ranking/extra `bordo`/`vetro`/`tinta`/`sfumato`: bitmap senza pad in alto, `pillTopGap` **24** (`topBadgeTopGap` in `badge-layout.ts`) → stessa quota visibile della pill.
- Ranking default: placca a filo, box a **0** (tab ancorato al bordo, pattern a sé).
- Margini X a box: network `netPadX(round(18 × CW/380) = 24)` a sinistra (inchiostro a 29 con il pad ombra); qualità ancorata a `netPadX` a destra e poi `qox` di fabbrica **-4** → margine visibile **28** (≈ inchiostro network 29: stessa linea, angoli non sfalsati). `netPadX` su entrambi i lati, pad-aware in scala — niente numeri magici.
- Colonna separati: ancorata al **fondo box** qualità (pad inferiore sottratto
  in scala) + gap ottico **6px**; senza qualità parte da `netBaseTop - 10`.

## Badge Genere/Rating (GenreRatingBadges)

**Componenti configurabili** (`bg`/`by`/`br`): genere, anno e voto si attivano **indipendentemente**. Default tutti ON → `Dramma • ★ 8.2 • 2024` (la resa centra la riga in entrambi i renderer; non è byte-identica al passato: il vecchio flusso con `dx` decentrava la riga di ~13-18px in Blink tagliando la prima lettera). Il badge si mostra se almeno un componente abilitato ha un valore disponibile (`hasGenreBadge = badgesEnabled && ((genre && bg) || (rating > 0 && br) || (year && by))`). Lato SVG i segmenti sono condizionali in `badge-svg-shared.ts:buildGenreTextFlow` — ogni segmento visibile ha il suo `<text>` ad ancora centrale posizionato dalle stime (niente `dx`/`dy`: Blink li include nella misura dell'ancoraggio mentre resvg li esclude e ignora `textLength` sui flussi multi-tspan, vedi sotto) e la stella è un path posizionato, mai un glifo Noto in un tspan. La riga resta centrata in entrambi i renderer per costruzione. In landscape i badge si rendono con `pw = 500` (`badgePw` in `poster-service.ts`: stessi pixel assoluti del portrait); il badge superiore centrale (rank/extra, non nastro) è al 120% (`topBadgePw`); posizioni, overflow-protection e chiavi cache restano sul canvas vero (`LAND_W/H`). Le barre genere in landscape non esistono (lo stile `bar` degrada a `shadow` come il ranking); la `bottom-bar` dei separati è disattivata in landscape (normalizzata a `bottom-pills` DOPO cascata via `getSeparateRatingsStyleForShape`, raw salvati intatti) e le pills landscape sono ancorate a DESTRA con la geometria base del badge genere (`landscapeRightAnchorLeft`, extra 0 opticalShift 0: margine pieno senza +40 genere, niente `gox`/`goy`). Il logo in landscape è contenuto a max 40% larghezza e 24% altezza (`LANDSCAPE_LOGO_*` in `logo-layout.ts`, stessi di `context.tsx` e `poster-fit-score.ts`) col fondo a ~10px dal bordo, in linea col badge genere (`LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT`/`TOP_OFFSET`). Il gradiente di default in landscape è 20% invece di 30% (solo quando non esplicitato).

| Parametro | Server (`svg-badge.ts:renderGenreBadge`) |
|---|---|
| Font size | `finalFs = 28.6 * pw / 380` (base; pill/colored NON ridimensionano il font, solo la cornice) |
| Gap genere→bullet | `round(fs / 3)` |
| Gap stella→voto | `round(fs / 6)` |
| Padding orizzontale | `genreBadgeSafePad(finalFontSize) = round(finalFontSize * 1.15)` dentro SVG; scatola genere pill/colored `padX = round(fs * 0.55)` (`GENRE_PILL_PAD_X_FACTOR`, solo cornice — font invariato); altri container `round(fs * 0.75)` (`BADGE_BOX_PAD_X_FACTOR`) |
| Larghezza bullet | `bulletW = round(finalFontSize * 0.35)` |
| Larghezza stella | `starW = round(finalFontSize * 0.92)` |
| Altezza badge | `svgH = badgeBoxHeight(fs) = fs + round(fs * 0.40) * 2` (~`1.8 * fs` unificato per tutti i container); scatola genere pill/colored `fs + round(fs * 0.30) * 2` (`GENRE_PILL_PAD_Y_FACTOR`, solo cornice) |
| Colori testo | `#e5e7eb` |
| Text shadow | `"0 4px 6px rgba(0,0,0,0.5)"` |
| Overflow protection | `totalW + safePad*2 > min(pw - 20, round(pw * 0.84))`, usa `genreBadgeDims()`. Per pill usa `genrePillMaxW(pw)` su `textContentW + padX*2 + safePad*2` (`padX = round(fs * 0.55)`, nessuna ombra esterna; loop max 3 iterazioni con margine 4px) |
| Misura testo | `estimateTextWidth()` per-glyph in `badge-svg-shared.ts`; ogni segmento è un `<text>` a tspan singola vincolato con il proprio `textLength` + `lengthAdjust="spacingAndGlyphs"` (onorato sia in Blink che in resvg, a differenza del vecchio `textLength` sull'intera riga multi-tspan che resvg ignorava) |
| Allineamento verticale | Un `<text>` per segmento con `text-anchor="middle"` sulla sua stima (niente `dx` di separazione, niente `adjustedX`), stessa `y` e `dominant-baseline="central"` per tutti; stella come path SVG posizionato (stesso ingombro del glifo ★) |
| Font badge (`bfont`) | `fontFamilyFor(testo, font)` in `badge-svg-shared.ts`: "inter" → Inter, "barlow-condensed" → Barlow Condensed, "oswald" → Oswald; ebraico/arabo → sempre Rubik (nessuno dei tre ha quei glifi). `estimateTextWidth(testo, fs, font)` scala la stima Inter di 0.73 (Barlow) / 0.80 (Oswald), rapporti misurati con resvg su 10 stringhe × pesi 600/700/900; nessuna scala sul testo Rubik. La ★ del voto è sempre un path SVG 5 punte (`starPath`, stessa tinta oro o `starFill`) in uno slot dedicato posizionato dalle stime (coi font non-Inter evita anche il fallback resvg che duplicava il glifo precedente e allargava ~+40% quando una tspan ★ Noto seguiva contenuto non-Inter nello stesso `<text>`). |
| Chiavi cache | `badgeFont` entra in tutte le chiavi badge (`genre`/`rank`/`quality`/`comingsoon`/`separate`); `bfont` è in `POSTER_CACHE_ALLOWLIST` e fail-closed in `normalizePosterCacheParams` (invalido = assente = Inter). |
| Stili badge (`badgeStyle`) | `shadow` — textShadow; `minimal` — separatore pipe `|` + textShadow discreto (1px); `pill` — gradiente satinato `satinPillStops(bottomLight)` + stroke adattivo 1.5px (`bottomLight ? black 0.12 : white 0.22`, come quality/bar) + testo ad alto contrasto (`bottomLight ? 0.95 white : 0.88 black`) + ombra 3D singola + padding simmetrico 14; `bar` — gradiente satinato `satinPillStops(bottomLight)` full-width (polarità del fondo) + bordo profilo 1.5px adattivo + testo ad alto contrasto (`bottomLight ? 0.95 white : 0.88 black`), nessuna ombra esterna; `colored` — bg tinta di scena same-hue (bottom per genere, top per ranking; `ac=` vince) normalizzata ad automatic lightness fissa HSL 5/12 (100/240 dialogo Windows: hue/saturazione intatte, solo L; `ac=` manuale byte-identico, blur/tinta naturali invariati) + testo adattivo (pill piatta, niente satinatura); `bordo` — rect arrotondato con bordo 2px + stroke calibrato + bg protettivo (`bottomLight ? white 0.55 : black 0.32`: milky su fondi chiari, smoky su fondi scuri) + testo adattivo (`bottomLight ? dark : #e5e7eb`, come vetro); `vetro` — vetro liquido iOS (gradiente multi-stop + bordo 1.5px, stesso box model e dimensioni identiche al bordo: padding e rect coincidenti; sheen superiore invariato, centro protettivo `light ? white 0.55 : black 0.22` con base `light ? white 0.38 : black 0.45`) + testo adattivo come bordo |
| Barra (`bar`, `bar-colored`) | angoli dritti; altezza fissa = `badgeBoxHeight(round(28.6 × pw/380)) × 0.88`: scala, corpo font e testi lunghi cambiano solo il testo (font ≤ 75% dell'altezza). `bar-colored` = tinta piatta dell'accento, testo `textColorForBg` |
| Sfondo pill/bar | bar (`buildGenreBarSvg`) = gradiente satinato `satinPillStops(bottomLight)` full-width + bordo profilo 1.5px adattivo + ombra 3D singola (code tagliate = bordo poster, invisibili); pill genere = gradiente satinato `satinPillStops(bottomLight)` (polarità del fondo, non del top) + ombra 3D singola + padding simmetrico 14 (colored inclusa: tinta piatta + ombra); pill ranking/extra = `satinPillStops(topLight)` |
| Posizione Y unificata | Box model normalizzato: zero salti di baseline tra stili (`genreStyleShiftY` rimosso); altezza uniforme `badgeBoxHeight(fs)`; la riga multi-rating segue sopra il badge |
| Testo pill/bar | bar = ad alto contrasto `bottomLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)"` (su fondi chiari la barra diventa grafite scura, come la pill); pill genere/ranking/extra = ad alto contrasto (`bottomLight`/`topLight ? 0.95 white : 0.88 black`, come quality); nastro Netflix e riga multi-rating restano `0.80`; pill colored resta tinta piatta + `textColorForBg` (APCA: il candidato chiaro vince se il suo |Lc| + bias 5 ≥ quello del candidato scuro — es. `#E67E22` bianco Lc 59.4 vs scuro 47.4 → bianco; fondi beige/grigi/pastelli chiari → scuro) |
| Stella voto | gradiente oro verticale `#FCD34D → #F59E0B` (`linearGradient#starg`) sul `tspan` stella; bullet `•` a opacità 0.45 (solo ingombro visivo, metriche invariate); stella `pill` satinata e `bar`: inchiostro del testo sul contenitore chiaro (`starInkFor(bottomLight, "bar", textColor)`, stessa polarità `satinPillStops`), oro sul contenitore scuro; stile `colored` su accent caldo (`isWarmGoldAccent`: hue 20-70, sat > 0.35): stella piatta in colore testo (l'oro annegherebbe) |
| Bordo bar | profilo 1.5px adattivo (`bottomLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"`), come quality-badge; la vecchia `line` 1px `rgba(0,0,0,0.10)` è rimossa |
| Box Model Unificato | Altezza scatola `badgeBoxHeight(fs) = fs + round(fs * 0.40) * 2` (`1.8 * fs`), padding X `round(fs * 0.75)`, ombra uniforme `badgeShadowBox(h)` (`blur = max(round(h * 0.20), 4), off = max(round(h * 0.10), 2)`) condiviso da tutti i badge centrati |

## Accento automatico adattivo (genere/rank/extra `colored`)

L'accento AUTOMATICO estratto (tinta di scena same-hue) si adatta alla banda
locale del badge invece di restare alla lightness fissa 5/12: hue/saturazione
intatti, L in [0.24, 0.60] (`solveAdaptiveAccent` in `accent-color.ts`), testo
renderer 4.5:1 (metrica WCAG 2) prima priorità (`textColorForBg`), separazione fondo 3:1 seconda;
se 4.5 è irraggiungibile nei bound, vince il best-contrast documentato
(`feasibleText=false`, nessuna garanzia pretesa). Genere = banda bottom,
rank/extra = banda top. Approssimazione a DUE BANDE, mai pixel-exact per badge:
media striscia 8% sul canvas effettivo (portrait `STD_WxSTD_H`, landscape
`LAND_WxLAND_H` — il service campiona il buffer già fittato dalla route) +
velo nero analitico (top: alpha `0.75·topShade/100`, nullo con `tsh=0`; bottom: `blurDarkness`
solo a blur attivo) misurato in luminanza WCAG lineare sui canali velati, non
sulla media Rec.709 non-lineare. Vignetta/pre-release/scrim laterali non
modellati (stima conservativa); offset espliciti possono portare il badge fuori
banda (vale l'anchor-nearest). `ac=` manuale resta byte-identico (bypass);
fallback genere senza estrazione e tinta senza banda restano alla
normalizzazione legacy 5/12 byte-identica (tutto `GENRE_FALLBACK`, Comedy
inclusa); la tinta estratta `#555555` (scena monocroma senza genere noto) è invece
restituita invariata, così gli stili notch la riconoscono come neutra e usano la
propria palette. Palette fisse provider-glass/neutral mai adattive; Fresh/Card hanno
aspetto fisso (solo un extra `colored` automatico riusato dentro Fresh/Card si
adatta via path condiviso). Il picker auto in UI (pagina Colori dell'editor, `edit-view/BadgesTool.tsx`) mostra la
shade EFFETTIVA dipinta (header `X-Pictorium-Accent` della stessa risposta
immagine caricata via XHR blob da `usePosterPreview`, hook
`useEffectiveAccent`, display-only: mai dentro `isManualAccent`/`ac=`/mapping;
la base legacy `autoAccentColor` da `useRootColors` resta solo identità
canonica per il confronto manuale): nessuna fetch JSON dedicata nel flusso
normale, nessuna dipendenza da finestre TTL (`?accentmeta=1` resta solo
diagnostica read-only, mai necessaria al picker; record vecchi senza header =
unknown onesto): default picker = banda bottom/genere (la
card del picker), top/rank solo quando è l'unico a dipingere, con entrambe le
zone etichettate (`ui.accentAutoTop/Bottom`, anche se uguali) e provenienza
`manual` etichettata senza riscrivere il canonico; stili che non dipingono /
loading / unknown = caption onesta (`ui.accentAutoNone/Detecting/Unavailable`,
picker disabilitato su placeholder) con percorso manuale sempre disponibile
(`ui.chooseManualColor`, scrive il canonico solo su scelta esplicita).
Sotto il picker la caption `ui.accentAutoHint` lo chiarisce. Blur sempre sulla
tinta naturale, mai sull'adattato. CPU bound: max 2 crop cachati
(`poster-extract` 24h) + max 2x~38 valutazioni solver, nessun fetch/decode in più.
Estrazione e bande solo per gli stili che dipingono l'accento (genere `colored`,
top `colored`/`corner`/extra-`number`/`default` con accentFill; `follow-rank`
segue il fallback `rs` del renderer): gli altri stili e le bande manuali `ac=`
non decodificano nulla e tengono il valore legacy stabile in chiave cache.

## Badge Ranking/Extra

| Parametro | Server (`svg-badge.ts:renderRankingBadge/renderExtraBadge`) |
|---|---|
| Font size base | `30 * pw / 380` (rank), `×0.9` per extra; nastro Netflix a base `24 * 1.15 * 1.10` (+10% rispetto al default precedente) |
| Dicitura nastro | I nastri di classifica mostrano `TOP`, numero e periodo (`ribbonLabel`: "Oggi" localizzato; override custom esplicito vince sulle rank-key) in maiuscoletto spaziato (senza tracking per gli script non latini). Un periodo lungo con spazi va su due righe. Altezza `w × 1.65`, `TOP` a `0.145h`, numero a `0.42h`, periodo a `0.74h`. Senza `ribbonLabel` il periodo resta nascosto (`w × 1.35`). |
| Padding X | `px = round(finalFontSize * 0.75)` (unificato con genre badges) |
| Altezza scatola | `boxH = badgeBoxHeight(fs) = fs + round(fs * 0.40) * 2` (unificato con genre badges) |
| Border radius | `r = round(finalFontSize * 0.45)` per default (`RANKING_DEFAULT_RADIUS_FACTOR`: squadrata ma non a spigolo; nella placca default rank/extra testo ×1.08, padding 0.9/0.44 em, e con accent su top scuro fondo schiarito 10%; nessun contorno; anche `corner`, con padding laterale 0.65 em), `boxH / 2` per pill (lo stile `bar` del ranking è rimosso: `?rs=bar` degrada a default) |
| Ombra | `default`/extra-default: ombra 3D singola stile nastro (`dx=3, dy=3, blur 3.5, 0.65`, solo contenitore) + padding `TOP_SHADOW_PAD=14` su lati/basso (in alto la placca resta a filo, altrimenti sembra staccata); `pill` ranking-extra: stesso filtro ma padding simmetrico 14 anche sopra (`boxH + 28`, `oy = PAD`) perché la pill è staccata di `pillTopGap` dal top — prima l'ombra superiore era tagliata; `badgeShadowBox` resta per stime overflow — `blur = max(round(boxH * 0.20), 4)`, `off = max(round(boxH * 0.10), 2)` dove ancora usato |
| Sfondo | `default`/extra-default/`pill` — gradiente satinato `satinPillStops(topLight)` + bordo sagomato polarizzato 1.5px (`topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"`) + ombra 3D singola sul contenitore, canvas = box + padding ombra (`totalW + 28 × boxH + 14`, filo in alto; `pill` invece `boxH + 28`, simmetrico); `netflix` — nastro satinato senza bordo, con filo interno nel colore del testo (opacità 0.18; 0.35 sul pieno accent) e ombra morbida propria, testo `0.80` senza textShadow; col colore accent il nastro è pieno, con un leggero gradiente chiaro→scuro; `colored` — tinta accent piatta + `textColorForBg` (lo stile `bar` del ranking è rimosso) |
| Testo | `topLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)"` (default/pill, come badge qualità); `colored` = `textColorForBg` (APCA con bias 5 Lc per il candidato chiaro — su fondi chiari/beige/grigi/pastelli vince il nero); `vetro`/`bordo` traslucidi: adattivo inverso (`topLight ? dark : #e5e7eb`, come qualità/netflix ma sul vetro) |
| Stabilizzazione testo | `textLength` + `lengthAdjust="spacingAndGlyphs"` sul `<text>` per evitare differenze metriche tra Windows/local e Linux/HF |
| Overflow protection | `buildHouseRankingSvg`: base font 25 (griglia 380), cap `maxBadgeW = round(pw × 0.776)` su `projectedW = estimateTextWidth(fullText, finalFs) + round(finalFs × 2) + round(finalFs × 0.6) × 2`; oltre il cap il font scende proporzionalmente (floor `10`). `buildHouseExtraSvg`: stessa base e stesso cap, stessa proiezione (le label oltre il cap rimpiccioliscono, le corte restano invariate; lo `split` mantiene `pw - 20`). **I fattori `3.55`/`3.2` non esistono più** (`badge-svg-shared.ts`, `buildHouseRankingSvg`/`buildHouseExtraSvg`): nessun moltiplicatore per elemento, un solo cap testuale. |
| Posizione | Composito a `top: 0, left: round((pw - w) / 2)` (default/pill/colored); `corner` a `left: netPadX + tox`, `top: pillTopGap + toy` (alto-sx, rank ed extra: stesso anchor, il logo network in collisione impila sotto via `stackNetworkBelowCornerRank`); nastro Netflix a `left: 0` (Nuvio) o `left: STD_W - w` specchiato (Stremio, `side=right`); logo network segue a destra del nastro (`w + 10`) o a sinistra (`STD_W - w - 10 - logoW`) |
| Scala badge superiore (`topBadgeScale` classifica, `extraBadgeScale` extra-dopo-fallback) | Resize bitmap dopo il render (tutti gli stili; la **barra genere** scala nativa via font per restare full-width), prima di `fitBadgeToCanvas`; `%` 10..200, default 100; entra nella `rankBadgeKey` (valore effettivo per kind) |
| Geometria staccata (`isDetached`) | Solo stili centrati (default/extra; il nastro resta ancorato) con `toy !== 0`: tutti e 4 gli angoli raccordati (`rx = r`) invece del tetto dritto; stesso box di render; entra nella `rankBadgeKey` come `detached` (bitmap diverso) |
| Offset badge superiore (`topBadgeOffsetX/Y` classifica, `extraBadgeOffsetX/Y` extra-dopo-fallback) | Solo stili centrati: `left = center + tox`, `top = 0 + toy` (px, default 0) + `pillTopGap` (`topBadgeTopGap`: pill `+10`, bordo/vetro/tinta/sfumato `+24`, gli altri 0); il nastro resta ancorato; la matematica overlap usa `finalRankTop + h` |
| Posizione badge qualità | Angolo in alto a destra, margini a box: box destro a `netPadX` dal bordo (`left = CW - netPadX - boxW - pad`, pad in scala), `top = padY - 10 + 5` (bitmap; box a +14 pad); con nastro Netflix a destra (Stremio) va a **sinistra** con box sinistro a `netPadX` (`left = netPadX - pad`) per non restargli accanto, impilato sotto il logo network se occupa il top-left (`top = netBottom + gap`, senza shift) |
| Sfondo badge qualità | Gradiente satinato traslucido a polarità pill (`satinPillStops(topLight)`); altezza unificata `badgeBoxHeight(fs)`; bordo `topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"` 1.5px; ombra 3D singola + padding simmetrico 14; testo invariato (`topLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)"`) + crenatura `letter-spacing="0.06em"` (marchio tecnico; `textLength` pinnato su stima+tracking); font base `17 * pw / 380` (era `14`). Tag tier `standard` = la pill neutra storica (`buildQualityBadgeSvg` in `badge-svg-shared.ts` via `renderQualityBadge`, la STESSA ricetta della pill età `standard`: padding X `0.75 × fs`, raggio pieno `boxH/2`, stessa satinatura/bordo/ombra/testo/crenatura). Non esiste più un tag tier più largo/quadrato dedicato: ogni tier testuale usa la pill, quindi tier ed età condividono forma e padding. Nel gruppo con più elementi il box VISIBILE di ogni elemento testuale è pinnato alla larghezza del marchio 4K dello stile attivo (`targetW` = `markRefWidth`: pill 4K per `standard`, tag knockout 4K per `knockout`, cornice mono 4K per `mono`, icona 4K per `color`/`premium`, lastra Nova 4K per `nova`): le etichette più larghe (FHD, PG-13, TV-MA) riducono il font (`fitBadgeGlyphFs`, stesse metriche/tracking, `textLength` pinnato) invece di allargare la colonna o stirare i glifi, mentre altezza/raggio/padding restano quelli della base (banda comune). Un solo elemento resta il bitmap naturale storico; i marchi A/V portano la cornice dello stile e il glifo conserva l'aspect nativo DENTRO la cornice (mai stretch, inset condiviso `avPlateGlyphBox`). Tetto ottico unico dei glifi A/V in cornice/placca/tag: mai più alti del testo `4K` del tier dello stile (`avMarkCapHeight(fs)` = `fs × AV_MARK_CAP_HEIGHT_FACTOR` per pill/mono/knockout/naked; `boxH × QUALITY_TIER_ICON_TEXT_RATIO` (0.345, misurato sull'asset 4K color) per le placche `color`/`premium`), così HDR/Dolby non leggono più grandi del 4K; le wordmark larghe restano vincolate dalla larghezza della colonna. Placche A/V `color`/`premium` = la STESSA cornice dell'asset tier (`tierAssetPlateGeometry`: raggio `QUALITY_TIER_ICON_RADIUS_RATIO` e bordo `QUALITY_TIER_ICON_BORDER_RATIO` × boxH, misurati sull'asset 4K color, glifo con inset che libera il bordo); il tier `premium` è l'asset color ricolorato (`PREMIUM_TIER_RECOLOR`: cornice → `PREMIUM_PLATE_STROKE`, fondo → `PREMIUM_PLATE_BG`, lettere oro invariate), così ogni elemento della colonna ha una sola cornice. Marchi Dolby (DV, Atmos, combo DV+Atmos) negli stili testuali `nova`/`gradient`/`outline`/`strip`/`editoriale`: al posto dell'etichetta di testo il logo Dolby (`withDolbyLogo`), stessa cornice dello stile e stesso inchiostro dell'etichetta (hex o gradiente), dimensionato da `avPlateGlyphBox` (inset `DOLBY_LOGO_INSET_FACTOR`, tetto = altezza del testo `4K`); `editoriale` senza cornice lo dimensiona solo sull'altezza e lo appoggia sopra la sua sottolineatura. Gruppo `editoriale` (tier, età in gruppo editoriale, marchi A/V): nessuna colonna pinnata, ogni etichetta al font pieno `markFs` (mai ridotta da `fitBadgeGlyphFs`), quindi VM18/HDR10+ restano grandi quanto 4K. Strip unita (`qgl=row`): il segmento Dolby è il logo bianco alto quanto il testo `4K` (`buildStripBadgeSvg(..., segmentGlyph)`), larghezza = aspect del logo. HDR/IMAX restano testo. Il tier `mono` NON usa l'asset icona statico: usa la STESSA ricetta dinamica dell'età mono (`buildAgeEmphasisSvg`/`renderAgeEmphasisBadge`, etichetta reale 4K/FHD/HD/SD), quindi qualità `mono` ed età `mono` hanno un solo materiale; `color` (asset icona) e `knockout` mantengono le proprie ricette. Marchi formato A/V (unico set di asset per tutti gli stili, reso in `poster-service.ts`): larghezza VISIBILE normalizzata al badge 4K dello stile attivo (prima era `boxH × aspect del viewBox`: IMAX/HDR risultavano 2–4× più larghi), viewBox ritagliata sul box d'inchiostro misurato (`avMarkInkBox` in `quality-badge-styles.ts`, costanti guardate da un test che rimisura gli asset) e altezza naturale dall'aspect (mai stretch; sui marchi nudi la larghezza è quella dell'inchiostro, sulle placche è quella ESTERNA della placca con il glifo dentro). Ancora per stile: `standard` = larghezza della pill satinata 4K, marchio DENTRO la stessa pill del tier/età (raggio pieno `boxH/2`, gradiente `satinPillStops`, bordo 1.5) con inchiostro adattivo alla polarità (scuro su pill chiara, chiaro su pill scura); `mono` = larghezza della cornice mono 4K, marchio DENTRO il contorno alto contrasto dell'età mono (`fill="none"`, raggio `0.30 × boxH`, stroke `AGE_MONO_STROKE_*`, bianco su top scuro / nero su chiaro); `color` = glifo bianco su placca `#17181C` con cornice `#FFCB00` (palette campionata dall'asset 4K color, nessun colore nuovo); `premium` = glifo nell'accento del formato su placca neutra scura; `knockout` = stesso tag del tier, largo quanto serve al logo (`knockoutLogoGeometry`), logo ritagliato e inchiostrato, indipendente da `topLight`. Etichetta generica `HDR` preservata (mai `HDR10`). Priorità solo-render: se l'effettivo include sia `hdr` che `hdr10plus`, il gruppo disegna solo HDR10+ (dopo la selezione utente/default/mapping — DB, provenance, raw salvati e chiavi cache invariati; `hdr`-solo invariato). Stile `knockout` (`qbs`): solo tier ed età hanno un tag, bianco caldo `KNOCKOUT_BG`, raggio `KNOCKOUT_RADIUS_FACTOR` (0.18 × boxH), glifi peso 900 a 1.28 × font ritagliati via mask e riempiti di nero al 55% (`KNOCKOUT_INK_OPACITY`) sopra l'artwork, alone esterno `knockoutOuterShadow`. L'età `knockout` usa la STESSA ricetta (`buildAgeKnockoutSvg` → `buildQualityKnockoutSvg`) con padding 1.0. Loghi A/V sullo stesso tag, mai più stretto del 4K: altezza glifo 0.5 × boxH (Dolby e marchi alti, `DOLBY_PLATE_GLYPH_FACTOR`) o 0.34 × boxH (HDR/HDR10+/IMAX). Anche in `color`/`premium` le placche Dolby si allargano con la stessa regola (`widePlateGeometry`); gli altri marchi restano larghi quanto il tier. Lato del gruppo (`qualityGroupSide`, in chiave cache per `knockout`/`color`/`premium`): la colonna si allinea al bordo esterno (centrata con ancora o cornice centrale); la riga `knockout` mette il tier verso quel bordo, la riga `color`/`premium` resta centrata. Lockup unito DV+Atmos di TUTTI gli stili = `dolby-vision-atmos.svg` (Dolby sopra, ATMOS·VISION sotto); con Dolby (verificato `localSpec`, combo `dv+atmos` o singolo) e altri formati impilati sotto il tier in colonna verticale come gli altri stili (vedi sopra); senza Dolby resta il tier knockout (mai fallback a standard). Stile `premium` (`qbs`, ADDITIVO, SOLO qualità — non sostituisce nessuno stile esistente): il tier riusa l'asset `color` invariato (`qualityBadgeIconStyle` mappa `premium` → set `color`: nessun set di asset nuovo) e i marchi A/V sono glifi colorati su una placca COMPATTA scura neutra (`renderPremiumIconBadge` in `poster-service.ts`): altezza `badgeBoxHeight(fs)` come le altre icone (base `17 * pw / 380`, quindi ancoraggi/stack invariati), placca `rgba(16,17,21,0.88)` + stroke `rgba(255,255,255,0.20)` 1.5px, `rx = 0.30 * boxH`, larghezza ESTERNA della placca = larghezza del tier 4K dello stile attivo (icona `color`, 38px a pw380 / 49px a pw500: la placca non è mai più larga del tier), glifo proporzionale DENTRO la placca con inset uniforme piccolo `0.10 * fs` per lato (`AV_PLATE_GLYPH_INSET_FACTOR`, mai padding additivo che allarghi la colonna) e aspect naturale (l'altezza segue, mai stirata; tetto di sicurezza `0.56 * boxH` che preserva il rapporto, per futuri marchi stretti), ombra 3D condivisa (`TOP_SHADOW_FILTER`), padding ombra `TOP_SHADOW_PAD` simmetrico. Accenti = scelte di design Pictorium (mai una dichiarazione di colori ufficiali dei marchi, nessun asset copiato): HDR/HDR10+ `#F2C14E`, IMAX `#4FD1E3`, Dolby Vision/Atmos e combo `dv+atmos` `#B9A6FF` (un solo accento per il lockup unito). La placca è indipendente da `topLight` (sempre scura: leggibilità dei colori su fondi chiari e scuri, come il tag bianco `knockout`), quindi il bitmap premium non cambia con la polarità. Il tier degli altri stili resta quello condiviso (`renderQualityBadge` per `standard`, cornice dinamica condivisa con l'età per `mono`, asset icona per `color`, `renderQualityKnockoutBadge` per `knockout`), non toccato da `premium`; cambiano solo i marchi A/V per la normalizzazione di larghezza richiesta, e la pill età mantiene la propria ricetta (`standard` = pill neutra, `knockout` = tag dedicato), e precedenza HDR10+ su `hdr`, combo `dv+atmos`, identità/ordine dei marchi e chiavi cache restano quelli degli altri stili. Stile `nova` (`qbs`, ADDITIVO, nessun asset: `qualityBadgeIconStyle("nova")` resta null, nessun path inventato): lastra quasi nera bluastra (`AGE_NOVA_BODY_*`), bordo con gradiente metallico (`AGE_NOVA_BORDER_*`, spessore `AGE_NOVA_BORDER_WIDTH` DENTRO il box), sheen interno in alto (`AGE_NOVA_HIGHLIGHT_*`), glifi bianchi in grassetto con taglio corsivo (`AGE_NOVA_SKEW_X`, nessun font nuovo), indipendente dalla polarità (lastra sempre scura); è lo STESSO materiale dinamico (`buildAgeEmphasisSvg`/`renderAgeEmphasisBadge`, ramo `AgeEmphasisStyle "nova"`) di tier qualità, età e marchi A/V, quindi un solo look e zero file in `public/`. Stile `gradient` (`qbs`, ADDITIVO, 100% SVG dinamico, nessun asset: `qualityBadgeIconStyle("gradient")`/`qualityBadgeIconPath("gradient", …)` restano null come per `standard`/`knockout`): glifi extra-bold (`GRADIENT_MARK_FONT_WEIGHT` 900) su una PLACCA scura traslucida (`GRADIENT_PLATE_BG` `rgba(0,0,0,0.50)`), cioè UN solo `<rect>` di fondo col suo bordo hairline `GRADIENT_PLATE_STROKE` `rgba(255,255,255,0.14)` 1.5px, largo quanto il box visibile e col raggio condiviso delle placche A/V (`AV_PLATE_RADIUS_FACTOR` `0.30 × boxH`, bordo esterno sulla colonna e glifo dentro); la placca è SEMPRE scura, indipendente da `topLight` (come premium/knockout/nova), e l'ombra 3D condivisa (`TOP_SHADOW_FILTER`) avvolge l'intero lockup (placca + testo), non più il solo testo. Su tier 4K/FHD/HD/SD ed età i glifi hanno inchiostro bianco pieno (`GRADIENT_TIER_INK`), sui marchi A/V un gradiente ORIZZONTALE per formato (stop in `GRADIENT_MARK_STOPS`: `hdr` rosso→ambra, `hdr10plus` ciano→lime→ambra→arancio, `dv` blu→ciano, `atmos` viola→blu, `imax` ciano→ciano scuro, combo `dv+atmos` lavanda→ciano; `hlg` riservato, `av-specs.ts` non espone ancora quel formato), risolto per path icona da `gradientMarkStops` così `renderFormatMark` non cambia firma; la colonna del gruppo è la banda visibile del 4K bianco (`buildGradientMarkSvg("4K", …)`, stessa `badgeTextBox`/`badgeBoxHeight`/`TOP_SHADOW_PAD`/`TOP_SHADOW_FILTER`/`textFitAttrs`/tracking `0.06em` della famiglia testo), le etichette più larghe riducono il font (`fitBadgeGlyphFs`) invece di allargare la colonna. Un solo builder condiviso (`buildGradientMarkSvg` in `badge-svg-shared.ts`, wrapper `renderGradientMarkBadge` in `svg-badge.ts`) serve tier, età e marchi A/V (`renderQualityBadgeGroup`), e l'anteprima del selettore usa lo STESSO builder (quality = gradiente `hdr` sul `4K` reale, age = `Aa` bianco). Trasporto: `qbs` emesso da `normalizeQualityBadgeStyleForTransport` (derivato dall'enum `QUALITY_BADGE_STYLES`). |

## Quality badge pack (`formats` esteso)

I marchi qualità possono essere estesi da un **pack vendorizzato**:

- manifest: `src/data/quality-badge-pack.json` (import statico, nessun I/O a runtime;
  **default vuoto**: i marchi extra non hanno una fonte per-titolo, quindi non si inventa nulla);
- asset: `public/quality-badges/pack/*` (SVG o raster vendorizzati, **mai** URL remoti al render);
- registro client-safe: `src/lib/quality-badge-pack.ts` (`PACK_MARKS`, `QUALITY_MARK_IDS`,
  `MAX_QUALITY_MARKS = 8`);
- selezione: `src/lib/quality-marks-selection.ts` (built-in derivati dall'av-specs,
  pack solo se selezionati esplicitamente).

Due modalità per asset:

| Modalità | Cosa significa | Dati richiesti |
|---|---|---|
| `tintable` | SVG ricolorato/mascherato dagli stili esistenti (pill, cornice mono, placca color/premium, tag knockout) | `inkBox` misurato (unità viewBox) |
| `opaque` | artwork finito (PNG/WebP/SVG) incollato as-is: nessun tint, nessuna cornice/placca/mask | `aspect` (width / height) |

Semantica di resa:

- built-in (`dv`, `hdr`, `hdr10plus`, `atmos`, `imax`): come sempre, solo se il titolo
  li possiede nell'av-specs locale; precedenza HDR10+ e combo DV+Atmos invariate.
  Sorgente: seed `src/data/av-specs.json` (bundle, usato anche dal client) con overlay server-only
  `src/lib/av-specs-remote.ts` (snapshot GitHub `Eful97/pictorium-quality-database`, refresh 24h,
  fail-closed; voce remota > seed per id; env `PICTORIUM_AV_SPECS_URL`/`_REFRESH_HOURS`).
  Come i filler: i dati NON stanno piu nel bundle client (`av-specs.ts` e solo tipi/costanti); il client riceve
  `avSpecs` dalla route `/api/tmdb/{id}/details` (risolto lato server), e l epoca dello snapshot (hash del
  contenuto, `avSpecsEpoch()`) entra nella chiave cache del poster (`:av{epoch}`; assente finche non caricato).
  Al cambio dati la route non fa miss a freddo: senza copia nella chiave nuova serve la copia dell epoca
  precedente (`avSpecsPrevEpoch()`, o la chiave senza `:av` dopo un riavvio) come stale e ri-rende in background
  (`staleBridgeKey` in `cache-key.ts`; mai per preview ne per entry fact-capped).
- pack: nessun dato per-titolo → compaiono **solo** quando la selezione esplicita
  (`formats=` / mapping / default non vuoti) li contiene. `formats=none` o assenza
  di selezione = nessun pack mark (render legacy byte-identico).
- gli stili testuali (`strip`, `nova`, `gradient`, `outline`) disegnano la **label**
  del marchio tintable, non l'asset; i marchi `opaque` saltano ogni stile e
  vengono incollati as-is (short-circuit prima dei rami di stile); nella strip
  merged (`strip` + row) ogni segmento, opaque incluso, è una label.
- ordine: built-in disponibili, poi pack nell'ordine di selezione; dedupe e cap
  `MAX_QUALITY_MARKS`.
- un marchio `opaque` non viene ri-stilizzato: il selettore stile continua a
  governare tier/età e i marchi tintable.
- label del pack non localizzate e **univoche** (un test vieta di duplicare le label
  built-in: niente due "HDR" nel selettore).

Trasporto/cache: gli id pack viaggiano nello stesso parametro `formats=` (bound query
`MAX_QUALITY_MARKS * 33 = 264`, canonicalizzato in `poster-params-hardening.ts` con lo stesso cap). Il manifest
e ogni asset della cartella `public/quality-badges/pack` sono in `RENDER_VERSION`
(`RENDER_FILES` + `RENDER_DIRS`, glob deterministico). `npm run verify` + gate visuale
restano obbligatori quando si tocca il rendering.

Import di un pack esterno (operatore, offline): `scripts/import-quality-badge-pack.mjs`
(scarica gli asset una volta, misura ink box/aspect, scarta i pattern regex dei nomi
stream). Licenza: vendorizzare solo asset redistribuibili, con attribuzione in `NOTICE`.

## Stili additivi: `ink`, `split`, `outline`, `strip`, `naked`

> Cinque ricette ADDITIVE (nessuno stile esistente cambia): assenza = resa
> storica byte-identica, un solo builder condiviso per ogni ricetta
> (`badge-svg-shared.ts`), nessun secondo renderer né parametro URL nuovo.
> Gli enum sono l'unica fonte (`badge-styles.ts`) per schemi Zod, token,
> URL, cache e UI.

### Genere/rating `soft` (`bs=soft`, famiglia Testo)

Look BetterPoster: riga senza placca, genere, puntino, stella e voto nello stesso bianco al 62% (nessun oro), corpo base 34px/380. Solo portrait: la riga sale di `SOFT_ROW_LIFT_PX`; in layout Standard con badge il margine inferiore del logo passa a `SOFT_LOGO_BOTTOM_MARGIN_PCT` (`logo-layout.ts`). È legato allo stile, non al preset.

### Tinta del gradiente (`blur.ts`)

La tinta non è l'accento grezzo: `deepTint` ne tiene la tonalità a saturazione piena (i quasi neutri restano neutri) con lightness bassa guidata da `bd`, e la mescola secondo `tint`.

### Genere/rating `ink` (`bs=ink`)

Tipografia NUDA: stessa geometria di `shadow` (`genreBadgeSvgDims`, safe pad
`round(1.15 × fs)`, `shadowPad 8`, drop 5), nessuna placca/bordo/satinatura.
Fill dei glifi = accento risolto in gradiente orizzontale (accento →
stessa hue/saturazione a L + `GENRE_INK_LIGHTNESS_STEP` 0.12,
`accentInkLightHex`), sopra l'alone scuro 1px (`GENRE_INK_HALO_WIDTH`,
stroke-width disegnato `2`) della ricetta wordmark; sola ombra 3D condivisa
`TOP_SHADOW_FILTER`. Accento assente/invalido → inchiostro di ricetta
(`fallbackInk`), mai un colore inventato. L'accento entra dal canale per-banda
già esistente (`adaptiveAccentHexForBand`, stesso input di `colored`).

Su banda scura i due estremi del gradiente sono schiariti verso il bianco
(`GENRE_INK_PALE` 0.55) e il voto è scritto in bianco.

`pill` (genere, classifica, extra): su banda scura bianco caldo (`pillStops`),
testo `PILL_TEXT_INK`, stella `PILL_STAR_INK`; su banda chiara grafite storica.

**Regole stella** (l'unico punto in cui l'`ink` si distingue dagli altri):
in `ink` la stella NON usa il gradiente oro — su banda scura è l'off-white
minimale `GENRE_INK_STAR_INK` (`rgba(243,244,246,0.92)`), su banda chiara
prende l'inchiostro del testo all'85% (`inkStarInkFor`, parità per
costruzione con `starInkFor`). Per gli altri stili `starInkFor` lascia l'oro
storico `#FCD34D → #F59E0B` (`starg`) sui contenitori scuri e usa l'inchiostro
del testo sui contenitori chiari (`bordo`/`vetro`/`bar` con polarità
invertita): nessuna geometria cambia, solo il fill.

### Ranking `split` (`rs=split`, RANKING-ONLY)

Chip piatto a due celle, ancoraggio centrato e filo in alto come il default
(solo `detached` raccorda i 4 angoli). La taratura di fabbrica (`tox` -137, `toy` +32) vale solo con posizione automatica: con `tanc`/`xanc` attivo gli offset neutri restano 0. Numerale sinistro `0.9 × fs`
(`SPLIT_NUMERAL_FS_FACTOR`, weight 900, inchiostro `textColorForBg(accento)`,
`#1a1a1a` `SPLIT_NUMERAL_INK` solo sul giallo di fallback, shift ottico
`0.018em`), cella sinistra tinta piatta dell'accento
(assente → `SPLIT_ACCENT_YELLOW` `#FCD34D`; accento neutro `#555555` come gli
altri stili); divisore verticale `1px` (`SPLIT_DIVIDER_WIDTH`) con gap
`0.30em` per lato (`SPLIT_DIVIDER_GAP_FACTOR`); cella destra satinata
(`satinPillStops(topLight)`) con il periodo `0.72 × fs`
(`SPLIT_LABEL_FS_FACTOR`, minimo `0.55 × fs`, `SPLIT_LABEL_MIN_FS_FACTOR`);
box `textW + 2 × 0.75fs`, altezza `badgeBoxHeight(fs)`, raggio
`0.30 × boxH` (`SPLIT_RADIUS_FACTOR`); padding extra `1.1 × fs` per cella su
due cifre (`SPLIT_DOUBLE_CELL_PAD_FACTOR`). Riempie il vuoto tra `number`
(perde il periodo) e il nastro (lo comprime). `xbs=split` NON è un valore
valido: un extra raggiunto dal solo fallback legacy `rs=split` degrada alla
placca default storica (`buildHouseExtraSvg`), mai migrazione.

### Qualità/età `outline` (`qbs=outline`, `agebs=outline`)

Wireframe 100% SVG dinamico, nessun asset: rect tracciato ad alto contrasto
su uno scrim interno di contrasto e glifi in pill satinata.
`AGE_OUTLINE_STROKE_LIGHT` `rgba(0,0,0,0.62)` su fondo chiaro /
`AGE_OUTLINE_STROKE_DARK` `rgba(255,255,255,0.72)` su fondo scuro, spessore
`max(AGE_OUTLINE_STROKE_MIN 1.5, AGE_OUTLINE_STROKE_FACTOR 0.09 × fs)`,
scrim `AGE_OUTLINE_SCRIM_LIGHT` 0.22 / `AGE_OUTLINE_SCRIM_DARK` 0.55, raggio
condiviso `AV_PLATE_RADIUS_FACTOR` `0.30 × boxH`, bordo tenuto DENTRO il box.
Lo STESSO builder (`buildAgeEmphasisSvg`) serve tier qualità, pill età e
marchi A/V: un solo materiale, identità/ordine/box per-item invariati. Lo
swatch del selettore usa il builder condiviso (etichetta neutra `Aa` per la
famiglia età, `4K` reale per la qualità).

### Qualità `naked` (`qbs=naked`, GRUPPO INTERO)

Gruppo SENZA placca: il tier usa la STESSA scatola di testo dello `standard`
(`badgeTextBox` con `BADGE_BOX_PAD_X_FACTOR`, `badgeBoxHeight`,
`TOP_SHADOW_PAD`, larghezza naturale o pinnata alla colonna `markRefWidth`)
con gradiente satinato e bordo RIMOSSI; i marchi A/V passano al percorso
icona nudo già esistente e la pill età di DEFAULT perde la satinatura usando
lo stesso builder del tier. Builder unico `buildQualityNakedSvg` → raster
`renderQualityNakedBadge`; nessun asset nuovo, nessun secondo renderer.
Poiché la geometria è quella standard, `w`/`h`, colonna del gruppo,
anchor/scala/offset e cap downstream restano identici per costruzione
(`naked` vs `standard` = stessi box, byte diversi).

- **Inchiostro dinamico per polarità**: nero su top chiaro
  (`QUALITY_NAKED_INK_LIGHT #000000`), bianco su top scuro
  (`QUALITY_NAKED_INK_DARK #ffffff`) — la tinta della pill sarebbe illeggibile
  senza contenitore.
- **Nessun contorno, ombra dedicata**: un solo passaggio d'inchiostro, nessuno
  stroke sotto (l'alone nel tono di sfondo disegnava un bordo e non esiste
  più); la leggibilità viene dal filtro dedicato
  `QUALITY_NAKED_SHADOW_FILTER` (`id="qks"`, ricetta `bareInkShadow` in
  `primitives.ts`: bordo stretto `dy 0.5`/`blur 0.9`/`alpha 0.7` + alone
  `dy 1`/`blur 3`/`alpha 0.65`) applicato al SOLO gruppo dei glifi
  (`<g filter>`), quindi un'unica ombra dietro il testo e angoli del box
  completamente trasparenti. `TOP_SHADOW_FILTER` (dx3/dy3/blur3.5/alpha0.65)
  resta la shadow della placca e qui NON viene usata.
- **Gruppo completo (tier + età di default + marchi A/V)**: l'età di default
  (`standard`) perde la placca e usa lo stesso builder naked (box/geometria
  identici); un `agebs` esplicito NON-standard (`mono`/`color`/`knockout`/
  `premium`/`nova`/`gradient`/`outline`) vince e mantiene il proprio
  materiale — `naked` NON è un valore di `AGE_BADGE_STYLES`, quindi non esiste
  `agebs=naked`. I marchi A/V riusano `renderQualityIconBadge` →
  `renderBareAvIcon`: inchiostro di polarità, nessuna cornice/placca, larghezza
  d'inchiostro pinnata alla colonna e altezza dall'aspect dell'asset (mai
  stirata al box del tier). `formats=none` filtra solo i marchi A/V: il tier
  `naked` continua a dipingersi.
- **Parità d'ombra**: tier, età, marchi A/V nudi (`buildBareAvIconSvg`) e marchi
  `editoriale` (`buildEditorialMarkSvg`) usano la stessa `bareInkShadow`, così
  restano leggibili anche sulle zone chiare.
- Swatch del selettore (`BadgeStyleSelector`, famiglia qualità) = builder
  condiviso con etichetta `4K` reale, polarità scura dell'editor: mai il
  placeholder `~`.

### Qualità `artwork` (`qbs=artwork`)

Tier (4K/FHD/HD/SD) e marchi A/V built-in (`dv`, `hdr`, `hdr10plus`, `atmos`,
`imax`) come adesivi PNG già finiti, incollati as-is dal builder opaque
(`buildOpaqueMarkSvg`, stessa ombra condivisa): nessun tint, nessuna placca.

- ordine dei marchi: Dolby Vision e Atmos sempre per primi e vicini, poi gli
  altri nell'ordine dei dati (vale per tutti gli stili);
- asset: `public/quality-badges/artwork/*.png` (cartella in `RENDER_DIRS`, quindi
  in `RENDER_VERSION`); tabella `ARTWORK_TIER_ASSETS`/`ARTWORK_FORMAT_ASSETS` in
  `quality-badge-styles.ts` con aspect statici (un test li confronta coi PNG);
- colonna = larghezza dell'adesivo 4K a `artH = box testo × ARTWORK_HEIGHT_FACTOR`
  (1.35); ogni adesivo è contain-fit in quell'altezza, quindi le altezze
  possono differire (come `naked`: nessuna forzatura dell'aspect);
- età indipendente (`agebs`; `agebs=artwork` = adesivo dinamico `buildAgeArtworkSvg`, alto come i PNG nel gruppo `qbs=artwork`); DV + Atmos = due marchi separati
  (nessun artwork combo, niente `quality:combo`); marchi del pack `opaque` e
  asset mancanti → marchio standard, mai 500;
- provenienza: artwork generato dall'utente (loghi di terzi ridisegnati, non i
  marchi ufficiali): valutare la licenza prima di una release pubblica.

### Qualità `cinema` (`qbs=cinema`)

STESSO percorso di `artwork` con il proprio set di adesivi: lastra nera, bordo
metallico, etichetta grande sopra una linea colorata (stile home-video).
`artworkAssetSet(style)` in `quality-badge-styles.ts` sceglie il set
(`artwork` | `cinema` | null) e `quality-badges.ts` deriva `isArtwork` da lì:
colonna, marchi opaque, tier e altezza dell'età `artwork` usano il set attivo.

- asset: `public/quality-badges/cinema/*.png` (stessi 9 nomi di `artwork`,
  PNG palette con alpha, in `RENDER_DIRS`); tabella `CINEMA_TIER_ASSETS`/
  `CINEMA_FORMAT_ASSETS` con aspect statici verificati da test;
- `artH = box testo × CINEMA_HEIGHT_FACTOR` (1.2: l'etichetta è già grande);
- età: `agebs=cinema` esplicito, oppure `standard` dentro il gruppo
  `qbs=cinema`, rende la lastra età `cinema` con `fs × CINEMA_HEIGHT_FACTOR`
  (stessa altezza degli adesivi, larghezza pinnata alla colonna); gli altri
  `agebs` restano indipendenti; DV + Atmos = due marchi separati;
- provenienza: ritagli da un'immagine di riferimento fornita dall'utente
  (contiene loghi Dolby/IMAX): valutare la licenza prima di una release pubblica.

### Layout del gruppo qualità (`qgl=stacked|row`) + qualità `strip` (`qbs=strip`)

Layout ESPLICITO del gruppo qualità (`QUALITY_GROUP_LAYOUTS` = `stacked`|`row`,
`DEFAULT_QUALITY_GROUP_LAYOUT` = `stacked`), indipendente dallo stile e valido
per TUTTI gli stili (standard/mono/color/knockout/premium/nova/gradient/
outline/strip/naked). Catena: query `qgl` > mapping effettivo per formato > config
token > defaults effettivi per formato > `stacked` (fail-closed: presente ma
invalido = `stacked` esplicito, l'assenza può ereditare `row`; stesso pattern
di `freshScope`). In allowlist cache key e canonicalizzato in
`normalizePosterCacheParams`; in preview emesso solo quando definito (nessun
parametro nuovo sulle URL legacy), negli URL Stremio solo con `qgl=row`.

- `stacked` (default, resa storica): una bitmap per marchio in una sola
  colonna verticale, nessun wrap. Byte-identico all'assenza del parametro.
- `row`: le STESSE bitmap per-marchio disposte in orizzontale, riempite
  row-major a max `QUALITY_GROUP_ROW_MAX_ITEMS` (3) per riga — 3+1,
  3+2 con l'ultima riga dispari centrata — gap identico allo stack. Ogni
  marchio conserva la propria placca/cornice (nessun materiale nuovo: il
  layout non ridisegna nulla). Il numerale/qualità resta lo stesso bitmap
  (stessa larghezza, nessuno stretch).

Lo stile `strip` è l'UNICA eccezione, perché la sua placca è unita
(`isMergedQualityStrip(style, layout)` è l'unico predicato):

- `qbs=strip` + `qgl=row`: UNA sola lastra scura con tier, etichetta età e
  ogni marchio A/V come run separati da `QUALITY_STRIP_SEPARATOR` `·` a
  opacità `QUALITY_STRIP_SEPARATOR_OPACITY` 0.45 — un solo bitmap e un solo
  filtro ombra; la placca wrappa 3 per riga da sola (stessa regola). Una
  lastra unita non può staccare una fetta: nessun bitmap per-item e nessun
  ghost delle case (il report pubblica solo il box di gruppo).
- `qbs=strip` + `qgl=stacked` (default): UNA placca scura per marchio
  (medesimo materiale `GRADIENT_PLATE_BG`/stroke/raggio e padding airier,
  inchiostro bianco) impilata in colonna: identità/box per-item e ghost delle
  case attivi come ogni altro stile. Gli stili età (`agebs`) restano attivi
  per gli altri stili qualità: con `strip` il materiale dei marchi è quello
  della placca strip (come nella lastra unita).

### Placca: bordi hairline (premium / gradient)

Non sono nuovi stili: due placcature esistenti hanno un bordo coerente col
resto della famiglia, tenuto DENTRO il box (footprint invariato).
`PREMIUM_PLATE_STROKE` = `rgba(255,203,0,0.38)` (stessa hue del frame
`color` #FFCB00, nessun colore nuovo); `GRADIENT_PLATE_STROKE` =
`rgba(255,255,255,0.14)`, spessore `AV_PLATE_STROKE_WIDTH` 1.5 come le altre
cornici. `premium` e `color` condividono UN materiale di cornice: filo sottile
(`QUALITY_TIER_ICON_BORDER_RATIO`), lettere bianche in `color` e oro in `premium`; `gradient`
resta un solo rect di fondo (nessun secondo rect) più il suo bordo.

## Stili additivi 2: `tinta`, `sfumato`, `split` genere, `editoriale`, `rings`, vetro reale, anti-collisione logo

Tutti additivi (appesi in coda agli enum, nessun identificatore esistente
cambia; validazione/hardening/cache derivano dagli enum di `badge-styles.ts`).

| Stile | Famiglie | Resa (builder in `badge-svg-shared.ts`) | Accent |
|---|---|---|---|
| `tinta` | genere (`bs`), classifica (`rs`), extra (`xbs`) | `buildGenreTintSvg`: velo neutro (0.50 nero / 0.62 bianco su banda chiara) + accent 32% con bordo accent 60%; testo/stella = accent schiarito (`mixHex` +0.78, banda chiara −0.65). Accent assente/`#555555` → bianco neutro | sì |
| `sfumato` | genere, classifica, extra | `buildGenreGradientBorderSvg`: placca scura `rgba(10,14,24,0.74)` (chiara 0.80 su banda chiara) + cornice 1.6px in gradiente diagonale bianco → accent → bianco 0.25; stella oro | sì |
| `split` (genere) | solo genere (`bs=split`; lo `split` classifica resta `buildSplitChipSvg`) | `buildGenreSplitSvg`: cella accent con ★ + voto (inchiostro `textColorForBg`), cella satin con genere • anno (fs × 0.86); rating nascosto → solo cella satin; raggio 0.30 × boxH | sì |
| `editoriale` | solo genere | `buildGenreEditorialSvg`: maiuscolo Oswald 600 (fs × 0.92), tracking `EDITORIAL_TRACKING_EM` = 0.18em (`lengthAdjust="spacing"`), ordine GENERE · ANNO · ★ voto, lineetta 2.8fs × 1.5px sopra, nessuna placca, ombra testo morbida (assente su banda chiara); riserva in basso `TOP_SHADOW_PAD` = stessa linea visiva degli altri stili | no |
| `corners` (genere) | solo genere, solo portrait (`bs=corners`) | `buildGenreCornersSvg`: testo nudo con ombra di `shadow` su canvas largo quanto il poster; gruppo sinistro (icona, genere, genere2, anno) al margine `round(18 * pw / 380)`, voto ★ al margine destro (ogni gruppo = `buildGenreTextFlow`, ancore centrali + textLength); un solo gruppo presente → centrato. Posizionamento come `bar` (`isFullWidthGenreStyle`: niente scala bitmap, niente cornice, niente `genreAtTop`, X fisso) ma con la quota verticale di `shadow`. Landscape → degrada a `shadow` (`poster-config.ts`, come `bar`); Card → `shadow` | no |
| `stacked` (genere) | solo genere, solo portrait (`bs=stacked`) | `buildGenreStackedSvg`: testo nudo con ombra di `shadow`, canvas a larghezza contenuto (cornice, scala e offset come `shadow`), due righe centrate (genere/anno sopra, ★ voto sotto, passo 1.35 × fs); una sola riga se manca un gruppo; landscape degrada a `shadow` | no |
| `credits` | genere (`bs=credits`), classifica (`rs=credits`), extra (`xbs=credits`); appeso in coda agli enum | `buildGenreCreditsSvg`: linea piena a tutta larghezza (`CREDITS_RULE_WIDTH_FACTOR` = 0.82 × `pw`, spessore `max(2, 0.14 × fs)`) sopra una riga maiuscola spaziata a sinistra (fs = 0.46 × base, tracking `CREDITS_TRACKING_EM` = 0.24em, font badge utente, peso 500) `ANNO / GENERE / ★ voto` secondo i toggle `bg`/`by`/`br`; testo neutro di polarita (bianco 0.92 / nero 0.85 su banda chiara), ombra `feDropShadow` solo su banda scura; nessuna placca. Pensato con `logoAnchor=bl` + `bottomAnchor=bl` (titoli di coda sotto il logo a sinistra). In alto (rank/extra) `buildCreditsLabelSvg`: stessa riga maiuscola spaziata (fs × 0.62, tracking 0.24em) con la linea accent larga come il testo SOTTO; ancorato come `corner` (`isCornerAnchoredStyle`: alto-sinistra, stesso gap/collisioni). | linea e separatori `/` = accent portato a contrasto leggibile (`accessibleInkHex`, come `ink`; `genreBadgeConsumesAccent`); senza accent valido (assente/`#555555`) inchiostro neutro, mai un colore inventato |
| `costola` | genere (`bs=costola`), classifica (`rs=costola`), extra (`xbs=costola`); in coda agli enum | `badge-svg/costola.ts`: testi in verticale sul bordo sinistro, senza placca, sempre Oswald (Rubik per ebraico/arabo), inchiostro accent schiarito. Classifica: numero + periodo ruotato, corpo a 24px. Extra: etichetta ruotata + barra accent a filo dell'angolo. Genere portrait: colonna (genere/anno ruotati sopra il voto diritto), altezza dallo spazio sotto il badge superiore (`genreColumnH`, in chiave cache); se manca spazio cade l'anno, poi il secondo genere. Genere landscape: riga sotto il titolo. Col genere `costola` il titolo Auto sta nel riquadro `titleArea` (a destra della colonna o sopra la riga); `banc`, `gsep` e `gstar` sono ignorati. Network Auto va a destra e la qualità Auto scende sotto di lui (non conta come collisione per `bov=hide`). Velatura laterale `getCostolaScrim`. Fresh/Card: `shadow` (genere) e `default` (classifica/extra) | sì |
| `gigante` / `misura` | genere (`bs`), classifica (`rs`), extra (`xbs`); in coda agli enum | `badge-svg/gigante-misura.ts`: nudi, inchiostro bianco, accent schiarito. `gigante` (Barlow Condensed, `bfont` ignorato): numero grande + filetto + due righe (genere/anno, `TOP 10`/periodo); extra con numero iniziale → stesso blocco, altrimenti parola con trattino. `misura`: riga di testo + barra del voto su 10 (genere), dieci tacche dalla posizione (rank 1–10) o trattino (extra, rank > 10) |

- **`editoriale` esteso**: classifica (`rs`) ed extra (`xbs`) via
  `buildEditorialLabelSvg` (maiuscolo Oswald 600 a fs × 0.72, tracking 0.18em,
  lineetta SOTTO, riserva sopra `TOP_SHADOW_PAD`); qualità (`qbs`) ed età
  (`agebs`) via `buildEditorialMarkSvg` (stessa `badgeTextBox` + riserva degli
  altri marchi → colonna/home/anchor invariati; tier, età e marchi A/V con
  l'etichetta breve; un'età `standard` dentro un gruppo qualità editoriale
  diventa editoriale come nel `naked`). Nessun accent.
- **`gerarchia` / `filetto`** (solo qualità, `qbs`): testo Oswald senza placca
  (`badge-svg/quality-list.ts`), inchiostro scuro su top chiaro e bianco (con
  ombra) su top scuro, allineati al lato del gruppo (`side-` in cache key).
  `gerarchia`: tier grande sottolineato, poi età + formati (max 3 per riga), poi
  Dolby (lockup `DOLBY VISION · ATMOS`). `filetto`: colonna con asta sottile sul
  lato del poster, Dolby Vision e Atmos su righe separate. Dolby scritto, non
  logo. `qgl` e le colonne di `qfr` non cambiano la griglia; un `agebs`
  esplicito mantiene il proprio materiale. Nessun accent.
- **Anti-collisione logo titolo (genere, non-bar)**: `shrinkAwayFromRect` in
  `poster-service.ts` misura l'INCHIOSTRO del badge (alpha > 40) e del logo; se
  distano meno di `LOGO_BADGE_GAP` = 6px il badge si riduce (passo 0.05, floor
  0.75); se a 0.75 tocca ancora, torna a grandezza piena e sale sopra il logo.
  Il logo non si muove mai. Nessuna collisione → byte-identico. Sostituisce la
  vecchia regola "il logo non rimpicciolisce mai il genere".
- Metriche genere dei nuovi stili a placca (`tinta`/`sfumato`/`split`) =
  quelle della pill genere (`genrePillHeight`, `GENRE_PILL_PAD_X_FACTOR`, cap
  larghezza `genrePillMaxW`): stessa linea visiva e stessa distanza dal logo.
- Classifica/extra `tinta` (`buildTopTintSvg`) e `sfumato`
  (`buildTopGradientBorderSvg`) hanno la stessa FORMA del genere: capsula piena
  (`r = boxH/2`) con ombra condivisa, canvas con `TOP_SHADOW_PAD` ai lati e sotto
  (`bleed` = box visibile), staccata dal bordo da `topBadgeTopGap`; stessa ricetta materiale del
  genere (velo + accent / placca + cornice `gsf`). `bordo`/`vetro` restano
  rettangoli arrotondati. Landscape genere: `tinta`,
  `sfumato`, `split` prendono lo stesso shift d'angolo di `bordo`/`vetro`.
- `genreBadgeConsumesAccent` include `tinta`/`sfumato`/`split`;
  `topBadgeConsumesAccent` include `tinta`/`sfumato`.
- **Vetro reale** (`vetro`, genere + classifica/extra standard): nella
  composizione finale `insertFrostedGlassUnderlays` (`poster-render-helpers.ts`)
  compone una volta la base + i layer sotto la prima placca vetro, ritaglia
  l'area di ogni placca, la sfoca (σ = max(4, CW/40)) e la inserisce subito
  SOTTO la placca con la sagoma dell'alpha del bitmap badge (soglia 24). Solo
  quando c'è una placca vetro; fuori canvas/errore → vetro storico. `glassStops`
  su banda scura è più leggero (0.34 → 0.14 → nero 0.12 → nero 0.30).
- **`rings`** (`sepstyle=rings`): variante COLONNA dei rating separati
  (`isBottomSeparateRatingsStyle("rings") === false`, `useSeparate` vale anche
  per `rings`). `renderSeparateRatingStack(..., variant="rings")`: placca tonda
  scura (chiara su top chiaro), traccia, arco di progresso `value/10` nel colore
  primario del marchio (ripiego verde/giallo/rosso per voto), logo provider al
  centro, nessun numero. Riga in basso: `bottom-rings`.
- **Leggibilità** (soglie minime): wordmark TMDB con altezza logo minima
  (`logoHeightFor`); Roger Ebert ricolorato chiaro sulle placche scure di
  colonna/riga/notch; label del gradino notch `NOTCH_STEP_LABEL_MIN_FS`; font
  `credits` minimo 10px; inchiostro accent schiarito a contrasto 4.5:1
  (`accessibleInkHex`); contorno chiaro sul notch `inchiostro`; shift ottico
  del numerale classifica "1" (`NUMBER_ONE_OPTICAL_SHIFT_FACTOR`).
- **Anelli con voto** (`ring-number|label|capsule` in colonna,
  `bottom-ring-number|label|capsule` in riga): stili additivi, l'anello storico
  resta invariato. `number` = voto al centro, logo in un bollino in basso a
  destra; `label` = logo al centro, voto in un'etichetta a cavallo del bordo
  inferiore (polarità opposta alla placca); `capsule` = placca allungata con
  anello+logo a sinistra e voto a destra. Colonna e riga condividono
  `ringCellSize`/`ringVoteMarkup`. Classificazione solo tramite
  `isRingColumnStyle`/`isRingBottomStyle`/`ringVoteVariantOf`
  (`badge-styles.ts`). Nel layout Card: colonna → pill, riga → `bottom-pills`.
  UI: un'unica tessera "Anelli" che apre la fila delle varianti.
  Negli URL Stremio questi `sepstyle` sono emessi espliciti (non sono il default).

## Pillola a notch (`notch-crema|vetro|inchiostro|sfumato`)

Stile additivo per genere (`bs`), classifica (`rs`), extra (`xbs`), qualità
(`qbs`) ed età (`agebs`): una pillola col lato dritto incollato al bordo del
poster, fondo tondo e due raccordi concavi verso il bordo (apertura
`0.8 × boxH`, profondità `boxH/2`). Il materiale è codificato nel valore
(`notchMaterialOf`/`notchStyle` in `badge-styles.ts`): nessun parametro URL
nuovo, validazione/cache/mapping derivano dagli enum.

**Sagoma con ali** (genere, classifica, extra del poster; `wingSpan` di
`buildNotchSvg` → `wingedNotchPathD`): stile notch da telefono, corpo alto
`2.15 × fs`, fondo tondo (raggio `boxH/2`), spalla morbida e ali sottili larghe
in totale quanto `pw` (verticale: fino ai due bordi). `bleed` = corpo, le ali
non contano per le collisioni. Con il genere in basso il logo titolo sale
(`bottomMarginPct` in `poster-service.ts`). Miniature, anteprime UI, linguette
laterali e gruppo qualità/età restano sulla sagoma compatta descritta sotto. In UI è la famiglia
"Notch" (`NOTCH_GROUP` in `badge-style-groups.ts`) di ogni selettore: ogni
badge sceglie il proprio materiale come variante, con mini anteprima dal
builder condiviso.

| Aspetto | Resa (`buildNotchSvg` in `badge-svg-shared.ts`) |
|---|---|
| Metriche | `boxH = genrePillHeight(fs)`, `padX = max(fs × GENRE_PILL_PAD_X_FACTOR, 0.9 × boxH/2)`; canvas = corpo + raccordi + `TOP_SHADOW_PAD` sul lato interno e sugli estremi del raccordo, lato bordo a filo |
| Posizione | top (rank/extra): a filo `y = 0`, centrata, `pillTopGap` 0; genere: a filo `CH - h`, centrato (landscape `landscapeRightAnchorLeft`), offset Y e shrink anti-logo ignorati come `bar`; non conta come genere "in alto" (`genreAtTop`); qualità/età: vedi sotto |

| `crema` | bianco fisso `#FAFAFA`, mai tinto dall'accent; testo e stella `#1A1A1C` |
| `vetro` | velo `rgba(255,255,255,0.14)` (banda chiara `rgba(0,0,0,0.24)`) + filo luce sul lato interno; blur reale da `insertFrostedGlassUnderlays` (layer in `glassLayers`); niente ombra (allargherebbe la sagoma del vetro) |
| `inchiostro` | accent scurito `mixHex(a, -0.82)` (senza accent `#0C0D11`), testo bianco 0.92, stella oro |
| `sfumato` | gradiente dal colore della banda sul lato bordo (0.9) a una versione scurita/schiarita sul fondo tondo; inchiostro `textColorForBg` |
| Accent | crema/inchiostro/sfumato consumano l'accent (`genreBadgeConsumesAccent`/`topBadgeConsumesAccent`), vetro no |
| Card | la banda Card non è un bordo: il genere notch si rende come `pill` |

**Notch laterale (qualità/età).** `qbs=notch-<materiale>` e
`agebs=notch-<materiale>` rendono l'INTERO gruppo (tier, età, marchi A/V) come
**UN unico notch** (`buildQualityNotchGroupSvg`, `items: []` e nessun ghost
per-item): più badge non generano più linguette. `qgl` sceglie la composizione
della linguetta: `stacked` (default) = **due piani** — tier grande (`1.3 × fs`,
800) + età in chip invertita (`notchChipColors`), filo, poi i marchi A/V più
piccoli (`0.72 × fs`), a capo ogni `NOTCH_STACKED_MARKS_PER_LINE` (2): oltre
si aggiunge un piano, mai larghezza; senza marchi resta un piano solo
(`1.75 × fs`), senza tier/età i marchi salgono al primo piano. `row` = **cella tier** — una riga
(`1.75 × fs`) con il tier (o, se assente, l'età) in una cella piena
all'estremo tondo, poi età, filo e marchi; sul bordo sinistro la sequenza si
specchia e la cella resta sul lato tondo. `fs` è il font base dei marchi
ridotto da `NOTCH_GROUP_SCALE` (`stacked` 0.8, `row` 0.85: la lastra piena pesa
più delle placche singole; la riga ha anche spaziature più strette). Il vetro usa il velo APCA
(`adaptiveVeil`). Il lockup
Dolby Vision+Atmos usa il logo SVG esistente (`quality-badges/video/
dolby-vision-atmos.svg`, inchiostro del materiale), non la scritta. Il lato dritto
è a filo del poster: `right` di default, specchiato a `left` quando il nastro
Netflix/Coming Soon, un rank `number`/`corner` a destra o un network in alto
occupano l'angolo destro (`notchEdge` in `poster-service.ts`, calcolato prima
della cache key che lo include). I raccordi corrono in verticale, il gradiente
dei materiali è riorientato sull'asse X (`axis: "x"` in `notchMaterialSkin`) e
il testo resta orizzontale e centrato nel corpo. Il gruppo è ancorato a
`left = CW - w` (right) / `0` (left) senza `netPadX`; l'offset X utente `qox` è
ignorato come il genere notch ignora l'offset Y. I vecchi stili qualità/età e i notch top/bottom sono
byte-identici: il parametro `notchEdge` non li raggiunge. Vetro: il layer del
gruppo entra in `glassLayers`, quindi `insertFrostedGlassUnderlays` sfoca
davvero l'artwork sotto la linguetta.

**Colonna sotto il badge in alto:** se la colonna (qualsiasi stile, non linguetta, senza `sepanc`/`sfr`) si sovrapporrebbe al badge rank/extra/alloro, il suo top scende a 6px sotto quel badge; senza sovrapposizione la posizione è invariata.

**Stili editoriali** (`sepstyle=column-bare|column-ticks|bottom-verdict|bottom-ticks`, `renderBareColumn`/`renderTicksColumn`/`renderVerdict`/`renderTicksRow` in `separate-rating-renderer.ts`): sempre Barlow Condensed, blocco unico senza correzioni per-item, votanti se presenti. `column-bare` ha l'alone solo su sfondo chiaro; `bottom-verdict` (prima fonte scelta in grande) in portrait è a tutta larghezza a filo (X ignorata), in landscape un blocco ancorato a destra; il logo titolo si alza via `editorialBottomReserve`. Card: gli stili in basso degradano a `bottom-pills`, quelli in colonna a pill.

**Rating separati in linguetta laterale** (`sepstyle=column-notch-<materiale>`,
`columnNotchMaterialOf`/`isColumnSeparateRatingsStyle` in `badge-styles.ts`):
variante COLONNA (mai bottom, mai gradino) che rende i rating in UNA linguetta
(`renderSeparateRatingsSideNotch` in `separate-rating-renderer.ts`): una riga
per fonte (logo a sinistra, voto a destra, colonne allineate), font della
colonna × `SEPARATE_SIDE_NOTCH_SCALE` (0.75), agganciata allo stesso bordo del
gruppo qualità (`notchEdge`) con la lastra a `8 × CW/500` px sotto la lastra
qualità (`QualityBadgeGroupResult.body`, se il gruppo è notch; altrimenti sotto
il fondo del gruppo). `sepox` ignorato (resta a filo), `sepoy` valido; nessuna
correzione per-item; vetro in `glassLayers`. Fresh/Card restano invariati
(colonna meta / pill). Emesso negli URL Stremio come ogni variante colonna non
default. UI: il selettore (`SeparateRatingsStylePicker`) è per POSIZIONE —
Colonna (pill, anelli, linguetta ×4) / In basso (barra, pill, mono, colore,
gradino ×4) — con anteprima per variante (notch dal builder condiviso).

**Cornici editor (`netgeo=1`).** Le famiglie `quality` e `separate` sono
riportate strette sull'area dipinta: la lastra per le linguette notch
(`body`), altrimenti l'inchiostro opaco reale (`opaqueComponents` +
`tightenBoxesToInk` in `poster-render-helpers.ts`, alpha ≥ 100: ombre e tela
comune escluse). I marchi `quality:*` tengono il box dello slot (contratto
delle correzioni per-item e delle home) e portano l'area dipinta nel campo
`ink`, che `parseBadgeDragGeometry` usa per disegnare e colpire la cornice.
Calcolato solo quando la geometria è richiesta; il render non cambia.

**Gradino dei rating separati** (`sepstyle=notch-<materiale>`, `renderSeparateRatingsNotch` in `separate-rating-renderer.ts`): stile bottom (sopprime badge genere standard e riga custom) con UNA sagoma a due livelli a filo `CH - h`. Sul poster ha le ali (`wingedNotchPathD`): larghe `CW` in verticale, `badgePw` in orizzontale (bitmap intera ancorata a destra, come il genere); senza `wingSpan` resta `notchStepPathD`. La misura è la stessa da 1 a 5 rating (calcolata su una riga di cinque) e il numero di votanti non si disegna.

| Aspetto | Resa |
|---|---|
| Gradino basso | logo provider + voto (max 5) con divisori; `fs` = font della riga bottom (`notchStepFontSize`, scala `sepscale`), altezza `2.3 × fs`; si allarga sempre per contenere il gradino alto + raccordi |
| Gradino alto | `GENERE • ANNO` (flag RAW `bg`/`by` dalla route, mai la ★) in maiuscoletto: font `0.68 × fs` (minimo 11), spaziatura `0.14em` via `textLength`/`lengthAdjust="spacing"`, opacità 0.75, altezza `1.5 × fs`; raccordo concavo alla giuntura `0.6 × topH` |
| Casi limite | 0 rating → solo pillola genere (font `0.7 × fs`, altezza `genrePillHeight`); genere/anno spenti o assenti → solo gradino basso; niente → null |
| Materiale | UNA ricetta (`notchMaterialSkin`) su tutta la sagoma, gradienti dal bordo poster alla cima del gradino alto; crema/inchiostro/sfumato tinti con `accentColorGenre` (banda bassa adattiva, `stepPaintsAccent` accende l'estrazione); vetro con velo APCA (`notchGlassVeilFill`, \|Lc\| ≥ 60 sulle bande chiare) e blur `× NOTCH_STEP_GLASS_SIGMA_BOOST` |
| Posizione | portrait centrato sul corpo, landscape `landscapeRightAnchorLeft`; `sepox` attivo, `sepoy` ignorato; nessuna normalizzazione in landscape |
| Logo titolo | portrait: `bottomMarginPct` dall'altezza vera del gradino (`notchSeparateStepBodyHeight`), non dalla colonna equivalente; Fresh/Card esclusi |
| Card / Fresh | Card degrada a `bottom-pills`; Fresh invariato; miniature escluse |
| Cache | chiave `separate-bottom` + etichetta gradino + accent |
| UI | famiglia "Notch" nel selettore rating separati; con il gradino i toggle genere/anno restano attivi (hint `ui.separateRatingsNotchHint`) |

**Stili voto ★ miniature** (`bstyle`, lista unica `THUMBNAIL_BADGE_STYLES` in `badge-styles.ts`, usata da renderer, client, zod token/defaults e storage): `pill` (default, invariato), `bordo`, `vetro`, gli stili genere del poster `shadow`/`colored`/`tinta`/`sfumato` (via `renderGenreBadge`, solo voto) e i propri `branded`/`naked`/`score`/`circle`/`rings`. `rings` = anelli del poster (`bottom-rings` di `renderSeparateRatingsBottom`): un anello col logo e l'arco del brand per sorgente, in UNA riga — il voto (`source` imdb|tmdb) più, se è davvero per-episodio (`customRatings` con scope `episode`), il secondo rating accanto; senza voto per-episodio resta un solo anello. Logo mancante → pill neutra. Esclusi `bar` (barra a tutta larghezza), `minimal`/`ink`/`split`/`editoriale` (scartati per scelta di design) e `credits` (filetto a tutta larghezza + testo minuscolo). `notch-crema|vetro|inchiostro|sfumato` (`THUMBNAIL_NOTCH_STYLES`): corpo a filo di UN bordo con raccordi concavi (`buildNotchSvg` con `notchEdge`, body rect restituito come `bleed` solo quando `notchEdge` è passato → il poster resta invariato), fuori dallo stack ad angolo. Il bordo è il PIÙ VICINO tra basso / destra / sinistra, giudicato sulla posizione che anchor + offset darebbero alla placca normale (parità: basso, poi destra): di default `bl/br` = basso, `tl/tr` = bordo sinistra/destra in alto; trascinando oltre si aggancia al bordo vicino. L'asse libero è clampato (punte dei raccordi dentro la tela); polarità chiaro/scuro misurata sotto il corpo; cornice stack ignorata per il notch; nessuna collisione col filler. Gli stili che consumano l'accento (`genreBadgeConsumesAccent`) lo ricavano dallo still (`extractSceneTint` + `adaptiveAccentHexForBand`, deterministico sui byte → nessun termine in più nella cache key); gli stili extra e `vetro` misurano la luminanza sotto la placca e rifanno il render chiaro solo se le dimensioni coincidono (`pill`/`bordo` restano a render singolo). `bstyle` non valido → 400 con elenco. Selettore UI: griglia di chip (classici + speciali), niente dropdown.

**Layout miniature** (`tlayout`, lista `THUMBNAIL_LAYOUTS` in `badge-styles.ts`, renderer `thumbnail-layout.ts`): `standard` (default, byte e chiave storici), `voto`, `segnalibro`, `filo`, `angolo`, `tacche` (dieci barre riempite fino al voto, verde ≥7.5, giallo ≥6, rosso sotto: `scoreTone`; due voti = due righe). Composizioni fisse su griglia 640×360, solo voto episodio + etichetta filler, in alto a sinistra: mai numero o titolo (Stremio li scrive accanto, Nuvio sopra la parte bassa) e niente oltre x=536 (spunta "visto"). Con un layout attivo `bstyle`/`anchor`/`ox`/`oy`/`bscale`/`vfr`/`ffr`/`fillStyle` e i rating custom (livello titolo) non valgono e non entrano nella chiave (`:tl<id>`); restano `source` (1 voto = stella, `both` = loghi, `seriesgraph` = sempre icona), `blur`, `rotate`, `fill`. `badges=custom` ignora il layout. Geometria drag: `locked`. Default salvato `thumbnailLayout`; `/meta` omette `standard` salvo che lo spazio abbia salvato un altro layout; id non valido = 400.

**Fonte voto miniature** (`source`): `imdb` (default), `tmdb`, `both`, `seriesgraph` (voti community, `seriesgraph-ratings.ts`). `seriesgraph` ignora `bstyle`: badge fisso con icona + voto sul colore della fascia (solo icona per scelta di progetto: i termini API chiedono anche il nome, presente nella nota impostazioni), link in `/meta` `links`. Senza chiave/voti ricade su IMDb → TMDB con lo stile scelto; senza chiave il pulsante è disattivato (`/api/status` → `seriesGraph`). Dati 6 h + render 4 h + HTTP 2 h ≤ 12 h (limite cache dei termini).

**Miniature episodio** (`fillStyle=notch`, `thumbnail-renderer.ts`): il filler notch è centrato a `y = 0` con `notchPathD` (edge top, stesso contorno di `buildNotchSvg`) e sposta uno stack `tl`/`tr` sotto sé solo se gli span orizzontali si toccano (altezza notch + gap). Il voto ★ delle miniature non ha lo stile notch.

## Badge contenuto: vera storia / libro / prossimo episodio / soli N episodi

Quattro badge automatici opt-out via bucket `sash` (nessun nuovo parametro
URL, nessun nuovo contratto): riusano i fetch esistenti
(`next_episode_to_air`/`number_of_episodes` dai details, keyword dal fetch
keyword già usato per i sottogeneri) e il renderer unico esistente.
Selezione manuale dagli stessi meccanismi (menu Etichette dell'editor, `edit-view/BadgesTool.tsx` =
`getAllBadgeOptions`, override custom salvato vince sempre).

| Badge | Regola server (`poster-badge.ts`) | Priorità |
|---|---|---|
| `badge.trueStory` ("Based on a true story") | `getTrueStoryLabel`: match ESATTO su keyword TMDB normalizzata (lowercase+trim) in {`based on true story`, `based on a true story`} — mai sottostringhe né testo del titolo; film e serie | Extra, dopo il sottogenere e prima del libro (ordine deterministico documentato, sotto novità/rank/premi) |
| Demografica anime (Shounen/Seinen/Shoujo/Josei) | Regole in coda a `SUB_GENRES` (`subgenres.ts`, chiavi `demographic-shounen|seinen|shoujo|josei`, keyword a word-boundary, label 18 lingue); gate unico `isAnimeDemographicEligible` in `poster-badge.ts`: SOLO serie TV con genere Animation (id 16) — film e live-action mai, generi mancanti = non eleggibile. Nel pick automatico la demografica eleggibile vince sul sottogenere generico (stesso bucket `subgenre`); esclusioni `dct` per chiave (`subgenre:demographic-*`, chiave in `SUBGENRE_TAG_KEYS`) e famiglia già funzionanti; menu manuale dell'editor (Etichette) filtra con lo stesso gate | Extra, stesso bucket del sottogenere (sotto novità/rank/premi, sopra vera storia/libro) |
| `badge.basedOnBook` ("Based on a book") | `getBasedOnBookLabel`: match esatto in {`based on novel or book`, `based on novel`, `based on book`, `based on young adult novel`} — `based on comic book` resta fuori; film e serie; con storia vera valgono entrambe, auto = storia vera | Extra, dopo la storia vera (stesso bucket, mai sopra) |
| `badge.nextEpisode` ("Nuovo episodio · {data}") | `getNextEpisodeLabel`: SOLO serie TV, `air_date` futura di 1..14 giorni DI CALENDARIO (diff UTC DST-safe, oggi/passato/>14/assente/invalido esclusi; film mai); data formattata come l'upcoming (`df`/locale) | Bucket `new`, subito dopo la nuova stagione e sopra i premi (stesso ordine del fork); MAI congelato nel mapping (`resolveSavedBadgeExtra` lo esclude come upcoming/nuova stagione) + TTL effimero 120s quando mostrato, così la data non resta stantia oltre la messa in onda |
| `badge.onlyEpisodes` ("Solo {n} episodi") | `getFewEpisodesLabel`: SOLO tipo miniserie (`isMiniseriesType`, mai una serie ordinaria breve) con conteggio intero noto 1..8; fuori bound = Miniserie semplice invariata | Arricchisce la Miniserie in coda all'extra (stesso slot, non un nuovo bucket); congelabile come la Miniserie (formato permanente) |
| `badge.returningSeason` ("S{n} · {data}") | `getReturningSeasonLabel`/`resolveReturningSeason`: SOLO serie con stato Returning e TMDB `next_episode_to_air` = episodio 1 di stagione >= 2, data futura di calendario OLTRE la finestra del prossimo episodio (>14 e <=366 giorni; oggi/passato = TMDB in ritardo = nessuna etichetta); numeri via `nextEpisodeSeason`/`nextEpisodeNumber` (server `titleMeta`, client `metaInfo.next_episode_to_air`) | Sostituisce `badge.returning` nello stesso slot/toggle/ordine (nessun nuovo bucket); MAI congelato nel mapping; cap TTL `returningTakeoverDate` = mezzanotte locale di (premiere − 14 giorni), quando subentra `badge.nextEpisode` (solo restrizione, `resolvePosterFactCapMs`) |

Liste keyword e idee riusate dal fork kesemb2/Pictorium-HE al commit
pinnato documentato in NOTICE (solo `s_truestory`/`s_book`, `fewEpisodes`,
`getNextEpisodeLabel` + inserimento dopo la nuova stagione; niente rotazione
giornaliera né altre tag del fork). Finestra calendario DST-safe,
chiavi i18n 18 lingue, lifetime effimero e wiring editor sono integrazione
originale.

## Logo Network (SVG locali + fallback TMDB)

Nessuna pill: i mark locali e il fallback TMDB sono composti su canvas
trasparente (`background: alpha 0`) come **inchiostro + ombra baked**. Il
fallback TMDB (percorsi normale e raw) mantiene colori e trasparenza
originali, con la stessa ombra nera (alpha 0.55): non applica la
ricolorazione. La tabella seguente descrive i loghi locali, non il fallback
TMDB.

Lockup combinato: un titolo che elenca SIA Paramount+ SIA Showtime rende un
solo mark (`paramount_showtime`, `public/networks/Paramount+_with_Showtime_logo.svg`)
al posto di due mark separati o del primo match. La regola vive una volta in
`network-keys.ts:getCombinedNetworkKey` (nessun fork per funzione). Se il mark
dominante della lista è un'altra rete il lockup non lo sostituisce; se una
delle due marche (o il lockup stesso) è spenta, o se `Altri loghi` è OFF per
la metà non-featured `showtime`, si torna al primo match normale.

| Parametro | Server (`network-svgs.ts:loadNetworkPng` & `poster-service.ts`) |
|---|---|
| Sfondo / pill | **Nessuna pill**: canvas trasparente (`create({ background: { r:0,g:0,b:0,alpha:0 } })`). I vecchi valori di sfondo/bordo/padding/raggio della pill sono ritirati e non esistono più nel renderer. |
| Inchiostro | SVG locali ricomposti in tinta piatta tranne `marvel`/`dc` (colori brand): `topLight ? rgba(18,18,22,0.88) : rgba(255,255,255,0.88)` — scuro su fondo chiaro, bianco su fondo scuro (`loadNetworkPng`, `keepColor`). |
| Ombra | Ombra nera **baked nel bitmap** (nessuna ombra SVG): `alpha 0.55`, `blur = max(2, round(3 × pw/380))`, `dy = max(1, round(2 × pw/380))`; il canvas aggiunge `blur × 2` (+`dy`) di padding. |
| Dimensione | Area uniforme ~`3600px²` scalata `(pw/500)²` (`areaScale`: flat-wide `0.62`, `netflix` `0.4`, `dc` `0.75`), resize `fit: inside`. |
| Posizione | default in alto a sinistra (`top = round(18 * STD_H / 570) + 10`, `left = round(18 * STD_W / 380)`, resta a sinistra anche con `side="right"`); centrato sopra il logo film (`top = logoTop - h - gap + 10`) con logo film + badge alto (nastro Netflix, badge centrale rank/extra, o Coming Soon); senza logo film e con nastro: a fianco del nastro (`w + 10`). Vista Stremio: specchia a destra con angolo destro occupato (nastro rank / Coming Soon). Solo landscape col logo film: mai sopra il logo (zona bassa) — sempre in alto (a fianco del nastro se occupa l'angolo sinistro, sotto il Coming Soon, altrimenti top-left con shrink vs badge centrale). ECCEZIONE stile `corner` (rank o extra) col logo film: di default sopra il logo titolo come in portrait (`cornerNetworkAboveTitle` in `poster-service.ts`: `logoTop - h - gap - NETWORK_LOGO_SHIFT_Y`, centrato sul box del logo titolo in tutti i layout — centrato, Cinematic Left e titoli spostati; gap visivo = `gap`, scale/offset `netscale`/`nox`/`noy` invariati, dopo shrink ricalcolato sulle dimensioni finali); senza spazio sopra il titolo o con collisione irrisolta alla shrink minima → top-left storico; `netPos=top` esplicito e gli altri stili restano invariati, Coming Soon/nastri invariati. Se si sovrappone al badge centrale, rimpicciolisce fino a 0.55x |
| Scala (`netscale`) | Resize bitmap dopo il fetch, prima del fit; `%` 10..200, default 100 |
| Offset (`nox`/`noy`) | `top += noy`, `left += nox` (px, default 0) dopo il posizionamento automatico |
| Fallback TMDB | colori/trasparenza originali + stessa ombra nera `alpha 0.55`; nessuna ricolorazione inchiostro (`loadTmdbNetworkPng`) |

## Riga multi-rating (Custom Rating Provider)

Solo quando il provider è abilitato server-side (`PICTORIUM_CUSTOM_RATING_*`) ed esistono item: a provider OFF nessun pixel cambia (snapshot fermi, niente bump di `RENDER_VERSION`).

| Parametro | Server (`multi-rating-renderer.ts:renderMultiRatings`) |
|---|---|
| Font size | `20` fissa (non scala con `pw`) |
| Pill | `h = 38`, `rx = 19`, padding X totale `28`, gap `8` |
| Cap display | `MAX_CUSTOM_RATINGS = 5` (i dati restano completi, la riga mostra le prime 5) |
| Colori | convenzione ranking-badge: `topLight ? rgba(0,0,0,0.80) : rgba(255,255,255,0.80)` bg; testo `topLight ? rgba(255,255,255,0.80) : rgba(0,0,0,0.80)` |
| Testo | `fontFamilyFor(label)` per-pill (ebraico/arabo → Rubik) + `textLength`/`lengthAdjust="spacingAndGlyphs"` come gli altri badge; `dominant-baseline="central"`, nome troncato a 80 char, `escSvg` |
| Font embedded | Nessun `@font-face` negli SVG: i font si risolvono dal fontdb resvg via `FONT_FILES` (`fonts.ts`: Inter 400/700/900 + Noto Symbols + Rubik 400/700/900) |
| Fit | `w = min(maxWidth, width)` con `maxWidth = STD_W - 40`, `h` in scala proporzionale |
| Posizione | centrata, `top = legacyTop - h - 10` sopra il badge genere (o `STD_H - 20` senza badge) — `poster-service.ts` |

## Colonna rating separati (Separate Ratings)

Opt-in (`sep=1`, default OFF): sostituisce la media ★ nel badge con una colonna a destra di pill verticali (logo provider sopra, punteggio sotto). A OFF zero pixel cambiano.

| Parametro | Server (`separate-rating-renderer.ts:renderSeparateRatingStack` + `poster-service.ts`) |
|---|---|
| Font size | `round(max(14 * pw / 380, 11))` (più piccolo del quality-badge: pill compatte moderne) |
| Scala rating separati (`separateBadgeScale` / `sepscale`) | Nativa via font: `fs = round(base * scala / 100)` (a 100 percorso identico allo storico — esplicito 100 resta byte-identico); padding/gap/loghi derivano da `fs` → tutto scala proporzionalmente; `%` 10..200, default unico 130 per `column`/`bottom-bar`/`bottom-pills` (`getSeparateBadgeDefaultScale`; esplicito query/mapping/token/default, incluso 100, vince sempre); entra nella `separate` badge key; in `compactTuning` omessa e coperta da `dv`. UI solo relativa (`separateBadgeScaleToUI`/`uiToSeparateBadgeScale` in `badge-styles.ts`: raw 130 ↔ 100, range 8..154, raw persistiti mai migrati) |
| Stack | UN solo bitmap: pill verticali `logoH = round(fs * 0.95)`, `h = pt + logoH + gap + fs + pt` (`px = round(fs*0.6)`, `pt = max(2, round(fs*0.22))`, `gap = max(2, round(fs*0.18))`), gap stack `SEPARATE_STACK_GAP = 5`; larghezza uniforme `colW = max(contenuti) + px*2` (colonna dritta); `rx = round(maxH * 0.32)` condiviso; contenimento sopra il badge genere (o dentro il canvas senza genere): shrink proporzionale SOLO sull'overflow reale, misurato sul placement finale voluto (`stackTop + sepOY`, clamp dentro il canvas) contro il bordo genere con gap 6px — mai per conteggio (gruppi 1-5 che entrano restano byte-identici), a qualsiasi scala, mai enlarge |
| Cap display | max 5 (`pickSeparateRatings` in `ratings.ts`: ordine selezione `rsrc`, skip miss/0; vuoto → fallback media) |
| Formati | decimale 1 cifra (`7.3`); famiglia percent (`tomatoes`, `popcorntime`) come `88%` (`formatSeparateValue`). Con `sepnat=1` (scala nativa) per provider: `letterboxd` `3.9` (su 5), `rogerebert` `3.5` (su 4), `metacritic`/`mdblist` interi /100, `trakt`/`anilist`/`kitsu` `78%`; gli altri restano `/10`. Il valore resta /10 ovunque, cambia solo il testo (`SeparateRating.native`, cache key via `separateItemsKey`; varianti ring `number` rimpiccioliscono il testo per stare nell'anello) |
| Colori | convenzione quality-badge: `topLight ? dark pill : light pill`, bordo 1.5px adattivo, ombra dedicata ridotta (`seps`: dx=2, dy=2, blur 2, 0.55 — la 3D standard sbordava nel gap 5px sembrando squadrata) |
| Loghi | `public/rating/*.svg` a colori brand originali (mai ricolorati), embed `<image data:...>` come le pill network; asset mancante → pill skippata (mai 500) |
| Posizione | bordo destro allineato al badge qualità (`right = qualityRight`), `top = qualityBoxBottom + 6` + 5 portrait (`PORTRAIT_SEPARATE_SHIFT_Y`, solo formato poster; pad inferiore sottratto in scala, gap ottico 6px); senza qualità parte dal top (`netBaseTop - 10` + 5 portrait, "sale"); con nastro a destra segue a sinistra (stesso branch `isRightRibbonCorner`); in landscape segue il badge qualità come in portrait senza +5 |
| Offset gruppo (`separateBadgeOffsetX/Y` / `sepox`/`sepoy`) | intero gruppo (colonna o riga, mai singoli provider): `left += ox`, `top += oy` (positivo Y = giù, come gli altri offset) con clamp dentro il canvas; `bottom-bar` portrait full-width: X ignorata esplicitamente (solo Y); in landscape la barra è pills (X attiva); catena `query > mapping effettivo per formato > config token > defaults effettivi > 0`, clamp `±2000`, step 5 in presets; bitmap badge invariati (solo placement, chiavi `separate` invariate; chiave poster/`dv` li includono). UI: slider X/Y nella pagina Valutazioni di editor e Impostazioni, per formato (stesso range/bounds degli altri offset); X disabilitata con hint in `bottom-bar` portrait |
| Priorità | mai col custom provider: se la riga custom è renderizzata, lo stack si nasconde |
| Sostituzione | con stack attivo (`useSeparate`) il badge genere nasconde il segmento ★ (`badgeRating` effettivo = false) |
| Stile layout (`separateRatingsStyle` / `sepstyle`) | enum `column` (default storico), `rings` (colonna ad anelli: anello di progresso con il logo tondo dentro, arco nel colore primario del marchio estratto dal suo logo (`brandPrimaryColor`: colore saturo più frequente; ripiego verde/giallo/rosso per voto), nessun numero), `bottom-rings` (stessa resa in riga in basso), `ring-number|label|capsule`, `bottom-ring-number|label|capsule` (anelli con voto, vedi sezione stili additivi 2), `bottom-bar` (solo portrait), `bottom-pills`, `bottom-mono` (icone tonde + voti monocolore, senza contenitore), `bottom-color` (icone tonde brand + voti, senza contenitore); catena query > mapping effettivo per formato > config token > defaults effettivi > `column` (garbage → `column`); landscape: solo `bottom-bar` → `bottom-pills` DOPO cascata (`getSeparateRatingsStyleForShape` in `badge-styles.ts`, riusato da config/service/preview/UI — raw salvati intatti, portrait invariato; `bottom-mono`/`bottom-color`/`bottom-rings` passano invariati in entrambi i formati); emesso esplicito solo quando bottom negli URL Stremio (come `bs`/`rs`, mai in `dv`), sempre esplicito in preview (`column` incluso, WYSIWYG); in allowlist cache key + hardening enum |
| Bottom attivo | `badgesEnabled && badgeRating && sep && stile bottom` (centralizzato in `resolveSeparateDisplayState`, INDIPENDENTE dai valori: con voti assenti nasconde comunque genere+anno+voto, senza inventare valori); la soppressione è EFFETTIVA solo a render — `bg`/`by`/`br` salvati non mutati (tornando a `column` si ripristinano); in bottom la riga custom provider è esclusa (`suppressCustomRow`, mai duplicata; il custom conserva la priorità storica sulla colonna, invariata). UI: selettore `sepstyle` (Colonna/Barra/Pill/Monocolore/Icone colorate) visibile con rating separati ON — in landscape la Barra è disabilitata (visibile, mai selezionata, hint `ui.separateRatingsBarLandscapeHint`; selezione mostrata sullo stile normalizzato via `getSeparateRatingsStyleForShape`) e il raw salvato resta (in portrait torna); in bottom i toggle genere/anno sono disabilitati (visivo + aria, callback inattiva) ma i valori restano conservati — stesso comportamento nei default globali. Lo stile è condiviso tra formati in UI (niente selettore Orizzontale dedicato), ma un eventuale override `landscape` già salvato nei dati si rispetta in load/save (mapping effettivo, profilo preservato, stash cambio formato) |
| Colore barra/pill (`sepcolor`, `sepColor`/`defaultSepColor`) | globale, enum `auto` (default, assente) / `white` / `black`; query `sepcolor` valida > config token > server defaults > `auto` (garbage → assente); solo `bottom-bar`/`bottom-pills`: `black` = materiale scuro + testo chiaro (`bottomLight=true`), `white` = materiale chiaro + testo scuro; `resolveSeparateBottomLight` in `badge-styles.ts`, usata dal service (cache key già con `bl0/bl1`); in preview sempre esplicito, nei cataloghi Stremio emesso solo se forzato | 
| Riga bottom (`renderSeparateRatingsBottom` + `poster-service.ts`) | UN solo bitmap: logo provider + valore inline (logo a sinistra, valore a destra, `textLength` stabilizzato); `bottom-bar` = fascia satinata adattiva `satinPillStops(bottomLight)` full-width a filo in basso (SOLO portrait — in landscape normalizzata a pills a monte, mai renderizzata); `bottom-pills` = 1-5 pill adattive `rx = h/2` con bordo 1.5px + ombra `seps`, in portrait riga centrata con margine `round(20 * CH / 570)` dal bordo + 5 Y portrait solo pills (`PORTRAIT_SEPARATE_SHIFT_Y`; bar full-width a filo esclusa: il +5 sarebbe annullato dal clamp), in landscape ancorate a DESTRA con la geometria base genere (`landscapeRightAnchorLeft` extra 0 opticalShift 0: margine pieno `18*CW/380` senza il +40 ottico del genere, base landscape −20 X / −10 Y via `LANDSCAPE_BOTTOM_PILLS_SHIFT_*`, slider `sepox`/`sepoy` neutri 0 e additivi dopo); `bottom-mono`/`bottom-color` = icone tonde + voto senza pillola/barra né contenitore (stessa geometria pills: centrata in portrait, destra in landscape con stessa base −20 X / −10 Y, stessi slider e collisioni logo; `loadRoundRatingLogo` in `separate-rating-renderer.ts`: piastra tonda, mono = grigio `208` su fondo scuro / `32` su chiaro con voto monocolore — bianchi oltre 230 preservati come controforme — color = piastra brand originale (`imdb` gialla `#f6c700` senza rettangolo, `tomatoes` natural senza piastra, resto `#032541`) + voto chiaro su scuro); materiale/testo/bordo seguono `bottomLight` come il badge genere (fondo chiaro → pill scura + testo chiaro, fondo scuro → pill chiara + testo scuro) — loghi brand invariati; `bottom-rings` = anelli di progresso (logo tondo dentro, arco `voto/10` nel colore primario del marchio (ripiego verde ≥7.5 / giallo ≥6 / rosso), niente numero; geometria condivisa con la colonna `rings` via `ringGeometry`/`ringMarkup`), base font `14`, ogni cella con pad ombra orizzontale `SEPARATE_SHADOW_PAD`, altezza massima `0.22 * pw` (shrink proporzionale), plate che segue `bottomLight`; riserva logo titolo portrait = `bottomRingsRowHeight` (come il gradino notch); nel Card degrada a `bottom-pills`; reservation logo titolo = geometria colonna equivalente (`logoBadgeVisibility`, solo reservation); base font `round(max(15 * pw / 380, 11))` (`23` per i bare, `15` per bar/pills), scala % 10..200 nativa come la colonna; fit sul font (loop max 4 fino a `max(8, 55% base)` con rebuild coerente) + shrink bitmap proporzionale di sicurezza — mai clipping; vuota → null (mai placeholder) |
| Cache | chiave stack `badge:separate:<src+val,...>:<CW>:<topLight>` (un composite); chiave bottom `badge:separate-bottom:<stile>:<src+val,...>:<CW>:<bottomLight>:<scala>:<w>` (il segmento `<stile>` distingue anche `bottom-mono`/`bottom-color`: mai collisioni tra stili); flag `sep` nella cache key poster; valori sep nell'etag dei poster dinamici |

## Gradiente fondo poster (RITIRATO)

`bottomGradientSVG` **non esiste più** in `badges.ts` e non è chiamato da
nessun compositore: la vecchia tabella (altezza `ph * pct / 100`, colore +
opacità, direzione up/down, fade `svgFadeEnd`/`svgSolidPct`, `badgeY`)
descriveva un renderer rimosso e non va reintrodotta. Il trattamento del fondo
è oggi sfocatura + tinta (`applyBlur` in `blur.ts`): `blurHeight = gradHeight`
(`poster-config.ts`), `gh = min(max(round(CH × blurHeight / 100), 100), CH)`,
rampa ease-out continua `u = 1-(1-t)^γ` con `γ = 1 + (1-bf/100) × 2.5` e
dither Bayer deterministico (ETag stabile). L'ombra lineare superiore è
`topShadeSVG` (`ts`/`tsh`); il badge genere resta posizionato da
`poster-service.ts` (`CH - h - round(20 × CH / 570)`).

> **Preset sfumatura (Naturale/Colore/Nero + 3 custom, solo client):** scorciatoie in
> pagina Immagine dell'editor (`edit-view/ImageTool.tsx`) e delle Impostazioni (`ImagePage.tsx`)
> che scrivono i 5 slider esistenti (`gradHeight`/`blur`/`bf`/`bd`/`tint`) —
> nessun nuovo parametro URL, nessuna chiave cache. Riga condivisa
> `settings/BandStyles.tsx` (3 built-in + fino a 3 personali = 6 totali). Logica in
> `src/lib/gradient-presets.ts` (`GRADIENT_PRESET_COLOR`,
> `NATURAL_GRADIENT_DEFAULTS`, `adjustGradientForPosterChange`,
> `defaultHeightForPoster`/`defaultFadeForPoster`, store custom con
> `sanitizeCustomPresets`/`addCustomGradientPreset`/`deleteCustomGradientPreset`
> in localStorage per namespace). I custom fotografano gli slider correnti e non
> viaggiano mai al server. Il cambio artwork ricalibra
> altezza/fade solo da stato pristine (preset e tweak manuali sopravvivono);
> i default personalizzati restano assoluti (niente auto-calibrazione per tipo
> poster clean vs non-clean).
>
> **Sfumatura per formato (Verticale/Orizzontale):** i flat sono il profilo
> portrait. Il profilo landscape vive in due posti: `landscapeBlur` per-titolo
> (`PosterEditorContext`, init da `mapping.landscape` > default globali
> Orizzontale > default di formato) e `ServerDefaults.landscape` per i default
> globali (Impostazioni, formato Orizzontale; ogni valore sta nella pagina della sua parte:
> sfumatura completa — altezza/intensità/fade/darkness/tinta/ombra — + logo
> (scala null = auto-fit, offset null = 0) + scale/offset badge + stili/toggle
> per-titolo del profilo `landscape` (badge, classifica, qualità/formati/età,
> network — vedi "Badge per-titolo per formato" sotto); restano condivisi solo
> i controlli global-only (sash/qualità-minima/lato-nastro, senza campo
> per-titolo). Risoluzione server:
> query > mapping(.landscape) > config > defaults(.landscape) > default di
> formato (`effectiveDefaultsForShape` in `server-defaults.ts`, usato da
> `poster-config` e `stremio-poster-url`). L'editor segue gli stessi fallback:
> all'ingresso in landscape senza stash/profilo salvato gli slider badge
> partono dai default Orizzontale (`EditView`), all'apertura con default
> Orizzontale idem (`context`), e i cambi ai default a poster aperto si
> propagano live (solo senza mapping salvato, mai freeze involontario).
> La preview in landscape usa il profilo, il save per-titolo lo scrive in
> `mapping.landscape` (solo se toccato o save in landscape, mai freeze
> involontario al save portrait). Lo stash al cambio formato non copre le
> chiavi sfumatura. La pagina Immagine dell'editor è singola e segue il
> formato in editing (stessa riga preset condivisa).
>
> **Badge per formato (Verticale/Orizzontale):** unico selettore `editTargetShape`
> (`SettingsPanel`, `data-testid="format-target-<portrait|landscape|thumbnail>"`,
> in testa alla parte Poster, condiviso da tutte le pagine): sceglie solo il target di
> modifica — anteprima e default Badge seguono il formato in modifica, il formato
> di consegna (`defaultPosterShape`, Stremio) non cambia mai; fonti dati, regione,
> formato data e API restano condivisi. Le pagine legano i campi via
> `useShapeBadgeDefaults` (`useShapeDefaults.ts`):
> portrait = flat condivisi, landscape = profilo `landscape` (`land ?? flat`,
> `null` = eredita — tranne scala/offset logo dove `null` resta auto/zero da
> contratto storico). Il profilo server `landscape` (`server-defaults.ts`,
> `effectiveDefaultsForShape`) copre anche gli stili (`badgeStyle`,
> `rankingBadgeStyle`, `extraBadgeStyle`, `badgeFont`, `qualityBadgeStyle`,
> `videoFormats`), i toggle (`globalBadges`/`rankingBadges`/`badgeGenre`/
> `badgeYear`/`badgeRating`/`badgeQuality`/`customRatings`/`separateRatings`/
> `networkLogo`/`networkLogoPosition`/`preRelease`/`ribbonSide`/`ribbonEnabled`),
> `sashOrder` e `minQuality`; restano sempre condivisi fonti voto, fonte Top 20,
> regione, formato data, API/cataloghi, fit logo e rotazioni. Risoluzione server:
> query > mapping(.landscape) > config token > defaults(.landscape) > default di
> formato. `xbs` è solo-extra: assente ovunque = legacy `rs` (numeri/nastri
> degradano a pill angolo/piastra come oggi, mai migrazione in lettura), invalido
> = assente, il rank usa sempre `rs`. `RankingAppearanceSelector` (default e
> per-titolo): Nastro = `netflix`+ribbon, Numero = `number`+ribbon, Badge =
> `pill`+ribbon; le varianti `colored`/`standard` spengono il nastro (col nastro
> il renderer mostrerebbe il nastro, non il badge), `default` legacy è pura
> lettura (`resolveRankingAppearance`/`resolveRankVariant`, mai scritture). La
> riga posizione (Sinistra/Destra) vive solo nei default: nel per-titolo
> (`edit-view/BadgesTool.tsx`) è omessa — un'anteprima non persistibile al save. Card
> default: Classifica (master `topBadge` + bucket rank chirurgico su `sashOrder`
> + singola appearance, mai secondo switch nastro), Info (genere/anno + stile
> extra indipendente + categorie + Coming Soon), Valutazioni
> (fonti/separati/custom), Qualità (tier/formati/icone/network), Avanzate
> (priorità `sashOrder`, reset del solo profilo).
>
> **Badge per-titolo per formato (Verticale/Orizzontale):** gli stessi stili e
> toggle dei default vivono anche nel profilo per-titolo `mapping.landscape`
> (`LandscapeSettings`: `showBadges`/`rankingBadges`/`badgeGenre`/`badgeYear`/
> `badgeRating`/`badgeQuality`/`ageBadge`/`ageCountry`/`ageBadgeStyle`/
> `customRatings`/`separateRatings` + `badgeStyle`/
> `rankingBadgeStyle`/`extraBadgeStyle`/`badgeFont`/`qualityBadgeStyle`/
> `videoFormats` + `networkLogo`/`networkLogoPosition`/`ribbonEnabled` +
> `customBadge`/`accentColor` (più i campi ritirati inerti
> `badgePresetId`/`badgePresetRev`, mai resi); chiavi
> assenti = eredita il flat, mai migrazione in lettura — con semantica
> explicit-null-shadows per i quattro visuali un tempo condivisi: chiave
> PRESENTE nel profilo (inclusa `null`, per customBadge anche `""`) vince sul
> flat per la forma landscape (`null`/`""` nel profilo = la forma landscape
> rende automatico, mai resurrect del flat). Solo i manuali persistono
> per l'accento (auto mai congelato). Risoluzione
> server identica ai default: query > mapping effettivo per formato
> (`effectiveMappingForShape` in `types.ts`, riusato da `poster-config`,
> route pre-gate e `stremio-poster-url`) > config token > defaults effettivi
> per forma > default di formato; `xbs` segue le stesse regole own-rank dei
> default (`follow-rank` ombreggia il flat, legacy `null`/assente eredita).
> Restano condivisi per-titolo: fonti voto (`ratingSources`,
> intenzionalmente condiviso per disegno server), metadati/base/rotazioni; e i
> global-only senza campo
> per-titolo (sash/qualità-minima/lato-nastro) seguono i default effettivi
> per forma. L'età è per-titolo dal mapping effettivo (`ageBadge`/`ageCountry`/
> `ageBadgeStyle`, flat + profilo `landscape`, stessa regola degli altri
> toggle/stili: assente/null = eredita, `false` esplicito vince sul default
> ON). Editor: stato unico per formato in editing con stash al cambio
> (`EditView`, come il tuning) e init dal mapping effettivo (`context`); il
> save scrive il flat in portrait (preservando il profilo + backfill dei
> pre-edit cambiati via `snapshotMissingMappingLandscape`) e il profilo in
> landscape (preservando il flat verbatim; accent solo-manuale; campi Lab
> ritirati preservati verbatim, mai resi); "salva solo poster" azzera le custom come
> prima. Nessun nuovo parametro URL/chiave cache (`extra`/`ac`
> esistenti veicolano i valori effettivi di forma).
>
> **Boundary di salvataggio (l'indipendenza è reale solo se il save preserva
> l'altro formato — il POST `/api/mappings` è full-replace, la risoluzione
> per-formato da sola non basta).** Regole (`lib/poster-save/use-save-config.ts` e `style-backfill.ts`, puri in
> `visual-presets.ts`): save landscape = flat portrait preservato VERBATIM
> dal salvato (concreto resta, `null` resta `null`, assente resta assente —
> mai il live landscape; mapping nuovo = assente/eredita, mai clone del
> landscape); save portrait = backfill nel profilo del PRE-EDIT effettivo
> per le sole chiavi che l'edit muove (profilo sparse altrimenti): flat
> concreto = verbatim, flat inherit-`null`/assente = chain-effective
> (`mappingShapeChainEffective`: profilo default Orizzontale > default flat >
> factory storica fail-closed — mai il live editato, mai guess ciechi sotto
> default non-canonici; senza provenance resta il fallback legacy
> factory/skip, mai il live). Entrambi i formati editati prima di un singolo
> save = stash dell'altro formato (`otherShapeStash`: il
> portrait vince per i flat nel save landscape, il landscape vince per il
> profilo nel save portrait; tutte le 24 chiavi per-titolo — tuning/logo/sfumatura
> sulle regole esistenti). Lo stash dell'altro formato è condiviso per-titolo
> in `PosterEditorContext` (vedi `src/lib/shape-draft.ts`: un solo owner alla
> volta, chiave `userId:media_type:id` — un nuovo titolo, anche non salvato ma
> con identità reale, non legge mai lo stash del precedente; key mismatch =
> null): EditView vi specchia lo stash allo switch di formato e lo dichiara
> sul titolo aperto; il Save manuale passa il proprio stash esplicito (vince),
> TUTTI gli altri full-save (`saveConfig` senza stash esplicito e gli autosave
> di esclusione poster/backdrop via `useSharedShapeStash`) risolvono lo shared
> sullo stesso boundary — mai caduta al mapping salvato per lo staged. Il
> cover-only non viaggia mai sullo stash (clear intenzionale, contratto
> invariato). Stash verbatim (false/0/[]/`follow-rank` preservati, mai
> filtrati); la provenance logo-scale del ripristino allo switch resta locale
> in EditView (il save consuma i draft verbatim come il path esplicito).
> Logo al cambio formato: l'identità logo SALVATA è per-formato (flat =
> verticale, profilo `landscape`; `effectiveMappingForShape` fonde con la
> presenza esplicita, null incluso) e il live dell'editor è unico: al cambio
> formato viene stashato per-forma e ripristinato dal draft/salvato, mai
> ereditato dall'altro canvas. La provenienza resta per-titolo.
> `logoAutoSelected` (PosterEditorContext)
> marca i soli rami automatici (ingresso in Orizzontale, base clean, base
> portrait da backdrop, refresh lingua); `selectLogo` la imposta da
> `{ auto: true }` e `removeLogo`/reset la azzerano. Tornando in Verticale su
> una base col titolo cotto (poster in lingua, niente base auto da backdrop) il
> logo auto viene ritirato — era legittimo solo perché in 16:9 la base è il
> backdrop textless — mentre una scelta manuale o un override salvato restano
> sovrani. Su una base verticale textless (poster clean o base auto da
> backdrop) il logo auto resta: è lo stesso invariante del ramo automatico e
> del renderer (mai doppio titolo).
> Resta condiviso per disegno server solo `ratingSources` (fonti voto, senza
> chiave profilo). Azzeramento portrait (accento automatico esplicito):
> l'apertura ripristina il manuale salvato nel live e lo stash portrait
> dichiara la chiave PRESENTE (`null` = auto esplicito, mai inherit
> intoccato), quindi il save landscape azzera il flat (drop = auto, stesso
> contratto del save portrait dove `undefined` = drop = auto); senza visita
> portrait (chiave assente) il save landscape preserva il salvato verbatim.
> Il ricalcolo auto (`useRootColors`) riempie solo il canale auto e non
> clobbera mai un manuale esplicito (ripristinato all'apertura o dallo stash
> al cambio formato). L'accento automatico esplicito in landscape si scrive
> `null` di profilo (ombreggia il flat, mai resurrect).
>
> **Nastro Standard vs Colorato (U1):** stessa geometria nastro Netflix
> (`buildNetflixRankBadgeSVG`); Standard (`rs=netflix`) = satinato
> `satinPillStops(topLight)` + testo `0.80`, Colorato (`rs=colored`+ribbon) =
> tinta accent piatta + `textColorForBg` (stesso criterio dei badge colored).
> Legacy `netflix-color`/`default`+ribbon leggono Standard senza migrare il
> valore salvato (`resolveRibbonVariant`/`ribbonVariantValue`, mai scritture);
> `colored` come Badge spegne il nastro (`rankVariantValue`), come Nastro lo
> accende. Stesso accent → PNG diversi tra Standard e Colorato.
>
> **Preview contestuale default (U2):** `previewFamily` (`auto`/`rank`/`info`/`extra`/…)
> + `previewExtra` (campione `__badge.*` risolto server-side) viaggiano solo
> nella preview default (`buildDefaultsPreviewUrl`, stesso endpoint poster,
> nessun renderer duplicato) e non si salvano mai. `auto` rende la priorità
> effettiva salvata per forma (`sash`, `rank` incluso quando abilitato);
> `rank` restringe a `rank` quando la preview configurata può davvero
> dipingere un rank (master ON + bucket `rank` nella sash effettiva) e il
> layout configurato resta intatto (Fresh/Card inclusi); quando non può
> (master OFF o bucket rimosso) rende la composizione reale SENZA classifica
> (sash effettiva meno `rank` + campione info come `extra`), mai uno stato
> vuoto intermedio. Il selettore preview-only delle Impostazioni espone
> esattamente QUESTI due stati (con classifica / fallback reale) riusando le
> family esistenti (`rank` / `extra`, card e toolbar dell'editor ingrandito;
> la miniatura mobile senza chrome lo mostra nell'editor ingrandito) e
> disabilita "con classifica" quando la preview non può dipingere un rank;
> nessuna impostazione salvata toccata. L'idoneità è solo di CONFIGURAZIONE
> (master + bucket nella sash effettiva): che un numerale venga davvero
> dipinto lo decide il renderer, con il rank reale della fonte o con il
> campione demo già dichiarato quando il titolo in preview non ne ha uno — il
> selettore non promette mai una classifica live verificata.
> `info` e `extra` sono gli stati SENZA classifica: entrambi tolgono `rank`
> dalla sash effettiva (gli altri bucket abilitati restano, nulla viene
> inventato) qualunque sia la disponibilità del campione, quindi un numerale
> non può mai comparire mentre il selettore dice "senza". Lo stato premuto
> descrive la RICHIESTA che ha prodotto l'immagine: "con" solo quando la query
> si restringe a `sash=rank`, "senza" per `info`/`extra` e per ogni forma in
> cui la classifica non è configurata; `auto`/`logo`/`gradient`/`genre`/
> `ratings`/`quality` tengono la priorità effettiva completa (un `upcoming` o
> un premio può vincere sul rank), quindi sono richieste transitorie ignote e
> nessuno dei due stati resta premuto finché non si sceglie esplicitamente.
> `info` forza il primo campione info abilitato con `xbs` proprio (niente
> campione a categorie spente); `extra` (solo dalla card stile extra) forza il
> campione `extra` quando il bucket è consentito, altrimenti il primo info
> abilitato — mai un fantasma a categorie spente. `genre` (stile genere/font)
> forza un campione preview-only con `layout=standard`: Fresh/Card hanno
> aspetto fisso e nascondono il badge genere per contratto renderer (mai
> restyle), così `bs`/`bfont` restano visibili senza toccare lo staged/salvato.
> Le card segnalano la family su focus/pointer
> (mai hover, nessun move focus); Auto ripristina sash effettivo e rimuove
> `extra` forzato. `rank`/`auto` mostrano sempre il layout configurato
> (Fresh incluso); il ritorno a `rank`/`auto` ripristina Fresh.

## Parametri URL (query string)

La selezione automatica landscape usa i backdrop TMDB clean o con titolo stampato. `disableCleanBackdrops` è indipendente da `disableCleanPosters` (portrait). Con originali attivi, l’ordine è lingua del titolo, inglese, lingua originale, primo backdrop in lingua e infine clean. Sulle basi con titolo stampato il renderer usa il titolo nell’immagine. I mapping conservano la lingua del backdrop scelto in `backdropLanguage`; un `backdrop=` diverso viene classificato usando le immagini TMDB del titolo. Le variabili `PICTORIUM_DISABLE_CLEAN_POSTERS` e `PICTORIUM_DISABLE_CLEAN_BACKDROPS` impostano separatamente i due default.

| Parametro | Inviato da client (`context.tsx`) | Letto da server (`route.ts`) |
|---|---|---|
| `badges` | `globalBadges ? null : "0"` | `qBadges !== "0"` — master del SOLO gruppo basso genere/rating (`hasGenreBadge`, custom/separate rows, età): `badges=0` NON spegne la placca superiore (rank/extra restano se `ranking=1`, per disegno utente) |
| `ranking` | `rankingBadges ? null : "0"` | `qRanking !== "0"` — master della SOLA placca superiore (rank/extra, sash inclusa): `ranking=0` la spegne sempre, anche con `badges=1`; `badges=0` non la tocca |
| `rt` | `defaultRankTrend`/`rankTrend` → `rt=1` solo se true (poster-url, stremio-poster-params; toggle Impostazioni → Classifica, default OFF, INDIPENDENTE per forma: `defaultRankTrend` verticale / `defaultRankTrendLandscape` orizzontale, l'URL Stremio e l'anteprima leggono quello della forma del poster) | opt-in `rt=1`: freccia SOTTILE verde (↑) / rossa (↓) di movimento JW, disegnata DENTRO il badge rank (`attachRankTrendArrow`): stili con contenitore = spazio em riservato in coda al testo + freccia nello spazio; nastri netflix/colored = a destra del numerale; `number`/`editoriale` = accanto; Fresh = a destra dell'inchiostro del numerale, Card = sopra il numerale nel margine. Solo rank AUTOMATICO JW live: nessun effetto con `label=`, `rank=`/`rk=`, rank anime, rank di mapping salvato o fonti non JW; STABLE = nessuna freccia. Entra in cache key (`:lt<u\|d>`) e ETag. Dato: `ChartRow.trend` dello snapshot JW pinnato (`rank-trend-label.ts`) |
| `bg` | `badgeGenre === false ? "0" : null` | `qBg !== null ? qBg !== "0"` — nasconde il GENERE nel badge genere/rating |
| `by` | `badgeYear === false ? "0" : null` | `qBy !== null ? qBy !== "0"` — nasconde l'ANNO nel badge genere/rating |
| `gs` | `badgeGenreShort ? "1" : null` (solo se attivo: URL storici invariati; default globali per-forma: flat portrait + profilo `landscape.badgeGenreShort`, non per-titolo; la preview Impostazioni emette sempre `gs=0|1` esplicito perché la bozza vinca sul default server) | `qGs !== null ? qGs === "1"` → `configOverride` > `esd`/`sd` > off. Abbrevia SOLO il testo mostrato (`abbreviateGenreName`, `genre-abbrev.ts`: Science Fiction→Sci-Fi, Documentary→Docu, History→Hist, Biography→Bio, TV Movie→TV; nome ignoto invariato). `genreName` intero resta la chiave di accent/tinta (`GENRE_FALLBACK`); chiave cache badge usa l'etichetta mostrata |
| `gskip` | `badgeSkipAnimationGenre` (default globale per-forma: flat portrait + profilo `landscape.badgeSkipAnimationGenre`, non per-titolo; preview titolo e Impostazioni SEMPRE esplicita `gskip=0|1` — un OFF staged deve vincere sul default salvato ON; Stremio solo `gskip=1`) | `resolveGenreSelectionFlags` (query presente = esplicita, `"1"` = ON, altro valore presente = OFF; altrimenti `configOverride.badgeSkipAnimationGenre` > defaults effettivi `esd` > flat `sd` > off). Salta Animation (id TMDB 16) nella selezione del genere MOSTRATO quando esistono altri generi (`pickDisplayGenres` in `genre-select.ts`, riusata da preview client e dai rami server live/mapping). Mai il `genreName` salvato (filtro Anime in MyPostersView legge il salvato). La chiave accento segue il genere mostrato (come `gs`) |
| `g2` | `badgeSecondGenre` (default globale per-forma come `gskip`; preview sempre esplicita `g2=0|1`; Stremio solo `g2=1`) | Stessa catena di `gskip`. Con `1`, il secondo genere della stessa selezione (`pickDisplayGenres`) entra nella riga come segmento aggiuntivo dopo il primo, con glifo/larghezza `gsep` (`GenreParts.showGenre2` + `genreName2` nei builder `genre-basic`/`house`/`svg-badge`; `buildGenreTextSvg`/`buildGenreBarSvg`/`buildGenrePillSvg` + Card via `renderCardMainBadge`). Stili speciali (notch/tinta/sfumato/split/editoriale/credits/ink), gradino notch e Fresh restano a genere singolo. La chiave accento resta il PRIMO genere; `genreName2` mostrato entra nelle chiavi cache badge (`poster-badge-placement`, `poster-genre-placement` fullKey, Card). Assente/OFF = resa storica byte-identica |
| `genreName2` | preview titolo: secondo genere selezionato lato client (`pickDisplayGenres` su `metaInfo.genres`, normalizzato) solo con `g2=1` | bound 60 (`validation.ts`, come `genreName`); letto dal ramo query (`resolve-sources`): `titleMeta.genreName2`. In allowlist cache + `DERIVED_HINT_PARAMS` (come `genreName`). Mai emesso negli URL Stremio (il server lo risolve dai details TMDB con `g2`) |
| `br` | `badgeRating === false ? "0" : null` | `qBr !== null ? qBr !== "0"` — nasconde il VOTO nel badge genere/rating |
| `bq` | `badgeQuality === false ? "0" : null` | `qBq` — spegne il **tech stack qualità** (tier + marchi A/V): `qBq !== null ? qBq !== "0"`, catena `query > mapping effettivo per formato > config token > server defaults > true` (`poster-config.ts`). `bq=0` azzera `effectiveQuality`/`effectiveFormats` (`poster-service.ts`), quindi niente 4K né DV/Atmos; **non** tocca la pill età (governata da `age` + master `badges`) né genere/ranking |
| `be` | `blurEnabled ? "1" : "0"` (sempre esplicito in preview, `poster-url.ts`); solo-OFF in pattern/Stremio | `q.get("be")` — master della sfocatura di scena: `be !== "0"` (`poster-config.ts`); `be=0` non produce l'overlay blur/tinta (`applyBlur` esce subito), non compone lo scrim d'angolo Cinematic Left (landscape + logo a sinistra, `poster-service.ts`) e lascia l'artwork nitido. Catena `query > mapping > config > defaults > true` |
| `cr` | sempre esplicito in preview (`cr=0/1`, WYSIWYG); solo-OFF in pattern/Stremio | `qCr` — display riga rating custom: `query > mapping.customRatings > config > defaults > true`, AND con env `PICTORIUM_CUSTOM_RATING_ENABLED` |
| `rsrc` | `ratingSources` per-titolo (preview); per-titolo salvato o default globale (Stremio) | fonti voto medio ★: `query > mapping.ratingSources > config token > server defaults (RATING_SOURCES) > imdb+tmdb` — parser unico `resolveRatingSources` (whitelist `SUPPORTED_RATING_SOURCES`). La selezione guida anche il routing provider (`requestedSources` in `ratings.ts`): imdb-only/imdb+tmdb = Cinemeta primario + fallback MDBList; tmdb-only con voto diretto genuino = zero upstream; simkl/anilist/kitsu/tvmaze da soli = solo direct provider (mai MDBList, MAL resta MDBList; TVmaze è opt-in solo serie/anime, lookup IMDb e miss pulito sui film); il voto TMDB diretto genuino vince su MDBList anche sulle cache hit |
| `sep` | `separateRatings` per-titolo (preview, sempre esplicito `sep=0/1`); solo-ON in pattern/Stremio | colonna separati: `query > mapping.separateRatings > config token > server defaults (PICTORIUM_SEPARATE_RATINGS) > false`, AND con portrait + `badgeRating` + ≥1 valore (altrimenti fallback media) |
| `sepscale` | scala colonna separati per-titolo (preview sempre esplicita, default 130); solo valore in pattern/Stremio non-compact (in compact coperta da `dv`) | scala `%` 10..200 (default unico 130 per tutti gli stili): `query > mapping(.landscape) > config token > server defaults(.landscape, `PICTORIUM_SEPARATE_BADGE_SCALE`) > 130` |
| `sepstyle` | layout separati per-titolo (preview sempre esplicita, default `column`); solo valore bottom in pattern/Stremio non-compact (mai in `dv`: enum a bassa cardinalità come `bs`/`rs`, resta esplicita anche in compact) | layout `column`/`bottom-bar`/`bottom-pills`/`bottom-mono`/`bottom-color`/`bottom-rings`/`ring-number|label|capsule`/`bottom-ring-number|label|capsule` (default `column` = resa storica): `query > mapping(.landscape) > config token > server defaults(.landscape) > column` (nessuna env dedicata); query presente ma invalida/vuota → `column` esplicito, mai eredita mapping (chiave cache distinta dall'assenza); `bottom-bar` + landscape → `bottom-pills` DOPO cascata (raw intatti); anche `rings`/`ring-*`, `notch-<materiale>` (gradino in basso) e `column-notch-<materiale>` (linguetta laterale, variante colonna — vedi sezione Pillola a notch) |
| `gradHeight` | `gradientHeight` | `qGradHeight` — alimenta l'altezza del gradiente/sfocatura (blurHeight): query > mapping > config token > server defaults > default di formato (30 portrait, 20 landscape; mapping non-clean senza valore congelato: 20). Post-selezione solo Stremio unmapped: se il poster finale ha testo incorporato, i default globali non vincono sul profilo non-clean (20/80, come il client) |
| `bf` | `blurFade` (slider editor 0..100 + double-click reset 50, 70 in landscape) | punto di attacco transizione 0..100 (default 50 portrait, 70 landscape, 80 profilo non-clean senza valori congelati): query > mapping > config token > server defaults > 50 (70 landscape, 80 non-clean). Emessa sempre esplicita in preview e Stremio. Curva ease-out continua `u = 1-(1-t)^γ` (γ = 1 + (1-bf/100)·2.5; default 50 → γ=2.25): tocca 1 solo all'ultima riga, NESSUN plateau (il vecchio `min(t/fadeStop,1)` appiattiva il fondo e piega lo shade) |
| `tint` | `tintStrength` (slider editor 0..100 + default globale, double-click reset 20) | `qTint` — intensità tinta di scena 0..100 (default 20): query > mapping (`tintStrength`) > config token > server defaults (`PICTORIUM_TINT_STRENGTH`) > 20. Emessa sempre esplicita in preview e Stremio. Nessun profilo landscape dedicato (vale per entrambi i canvas) |
| `ts` | `topShade` (slider editor 0..100 + default globale `defaultTopShade`, double-click reset 50) | `qTs` — ombra lineare superiore 0..100 (default 50): query > mapping (`topShade`) > config token > server defaults (`PICTORIUM_TOP_SHADE`) > 50. Solo flat (vale per entrambi i canvas, come la tinta). `ts=0` = nessuna ombra (toggle "Ombra superiore" in Badge → Aspetto, riaccende a 50). Preview sempre esplicita (`ts=0/..`); Stremio solo quando ≠ 50 (URL esistenti invariati). Sotto compactTuning la risolve il server dal mapping |
| `tsh` | `topShadeHeight` (slider editor 0..100 + default globale `defaultTopShadeHeight`, double-click reset 25) | `qTsh` — altezza ombra superiore in % del canvas 0..100 (default 25 = look storico): query > mapping (`topShadeHeight`, profilo `landscape` sopra il flat per la forma orizzontale, assente = segue il flat) > config token > server defaults (`PICTORIUM_TOP_SHADE_HEIGHT`, profilo `landscape` sopra per la forma orizzontale) > 25. 0 = ombra disattivata qualunque sia `ts` (il renderer salta il composite come con forza 0). Preview sempre esplicita (`tsh=0/..`); Stremio solo quando ≠ 25 (URL esistenti invariati, stessa regola di `ts`). Sotto compactTuning entra in `dv` e la risolve il server dal mapping |
| `lsh` | `defaultLogoShadow` (toggle "Ombra logo", Impostazioni → Titolo; salvato come `logoShadow`) | `logoShadow` — ombra portata sotto al logo titolo (Standard/landscape; Fresh/Card hanno il proprio trattamento e la ignorano). Query `lsh` (`1`/`0`) > default salvato (solo `live=1`; assente = ACCESO) > spenta (URL senza `lsh` e non live = spenta, storici invariati). Il default editor/Stremio è ACCESO: gli URL generati emettono `lsh=1`, chi lo spegne non lo emette. Spenta = nessun composite, output byte-identico. Resa: sagoma alpha del logo, blur σ=5% lato corto (1.5..8px), nero 0.65, spostata in basso 0.8σ (`buildLogoShadow`, memo WeakMap per buffer logo); sopra la velatura adattiva, sotto il logo, segue il lift del logo, ritagliata alla tela. Emissione URL solo quando acceso; non in `dv`/compactTuning |
| `dv` | mai dallo stato (firmata dal builder) | hash FNV-1a (8 hex) del tuning omesso negli URL compatti — emessa solo con `compactTuning`, mai letta dal render: invalida browser/edge/Stremio a ogni cambio default senza cambiare un pixel. Il proxy addon emette la stessa chiave ma con copertura totale dei defaults (`proxyDefaultsSignature` in `addon-proxy.ts`: stili/toggle inclusi — i param espliciti clobberebbero i mapping, vedi catena query > mapping) |
| `tl` | `topLight ? "1" : "0"` (sempre, anche per genre badges) | `qTopLight` — override se presente. Polarità badge in alto/genere segue la finestra del badge (`badgeSampleWindow`), il resto la striscia intera |
| `bl` | `bottomEdgeColor` via `useRootColors` (solo a calcolo completato, come `tl`) | `qBottomLight` — override se presente, altrimenti calcolo server sulla striscia inferiore corretto per la banda blur (`computeBottomLight`) |
| `qmin` | — (solo default globale, nessun per-titolo in Fase 1) | `q.get("qmin")` > server defaults (`PICTORIUM_QUALITY_MIN`) > `"SD"` — tier sotto soglia = niente badge; emesso negli URL Stremio solo quando ≠ `SD` |
| `qbs` | `qualityBadgeStyle` (default globale + profilo Orizzontale; selettore per-titolo nella pagina Qualità dell'editor, indipendente per formato); preview sempre esplicita (`qbs=` con lo stile risolto, WYSIWYG) | stile del badge qualità — enum UNICA `QUALITY_BADGE_STYLES` in `badge-styles.ts` per schemi Zod, config token, URL, cache e UI (nessuna lista duplicata): `standard`/`mono`/`color`/`knockout`/`premium`/`nova`/`gradient`/`outline`/`strip`/`naked`/`notch-crema`/`notch-vetro`/`notch-inchiostro`/`notch-sfumato`. Catena: query > mapping effettivo per formato > config token > server defaults effettivi per forma > `standard` (presente ma invalida/vuota = `standard` esplicito fail-closed, come `agebs`). `naked` = gruppo senza placca (tier ed età di DEFAULT nudi: inchiostro dinamico per polarità + ombra chiara dedicata, nessun alone; marchi A/V sul percorso icona nudo con la loro ombra baked; un `agebs` esplicito non-standard vince — vedi sezione stili additivi). In allowlist cache key; lo stile entra nella chiave del bitmap qualità. Emesso negli URL Stremio solo quando ≠ `standard` (URL legacy invariati) |
| `sash` | — (solo default globale: ordine in Impostazioni, `upcoming`/`new` si spengono dalla pagina Etichette) | `q.get("sash")` > server defaults (`PICTORIUM_SASH_ORDER`) > ordine standard (`upcoming,rank,new,award,extra`) — sottoinsieme ordinato, non listati = spenti, `sash=` vuoto = tutto spento, garbage = default; emesso negli URL Stremio solo quando ≠ default |
| `dct` | default globale `defaultDisabledContentTags` (Impostazioni → Etichette, nessun per-titolo, nessun profilo landscape, nessuna recipe preset); preview/default-preview SEMPRE esplicite (`dct=` vuoto a staged vuoto, WYSIWYG) | tag badge automatici disabilitati space-wide (ID canonici, vedi `content-tags.ts`): filtrano PRIMA della selezione priorità (il disabilitato cede al successivo abilitato nel bucket, poi ai bucket successivi; con più match sottogenere canonici il primo disabilitato cede al successivo ABILITATO prima di trueStory/libro; manuali `queryExtra`/custom restano autoritativi e il dropdown resta non filtrato). Catena: query `dct` (csv allowlist, presente-ma-vuoto/garbage = `[]` esplicito che vince su config/defaults) > config token > server defaults (flat condivisi) > `[]` (storico). Emesso negli URL Stremio solo quando non-vuoto (URL legacy invariati); esplicito anche in compact (bassa cardinalità, mai in `dv`); in chiave cache canonical sorted con distinzione presente/assente (`dct=` esplicito ≠ assenza che può ereditare, come `sepstyle`/`layout`; `normalizePosterCacheParams`) |
| `dnet` | default globale `defaultDisabledNetworks` (stesso tab/contratto di `dct`: 24 mark featured con righe individuali (`FEATURED_NETWORK_IDS`) + gruppo condiviso `Altri loghi` (ogni altro mark locale + sentinel `__tmdb_fallback`, toggle con logo TMDB ufficiale, default ON = storico; nessuna icona per le righe tag, thumbnail SVG locali contain/lazy/alt-vuota solo righe featured) | mark network disabilitati space-wide (ID canonici, vedi `network-keys.ts`, stesso matcher `getNetworkKey` del renderer): skippati prima dei path locale E fallback TMDB (mai resurrect), su tutti i layout (Standard/Fresh/Card). Il sentinel `__tmdb_fallback` (mai chiave SVG canonica, mai in `NETWORK_IDS`/display, bound 77 = 76 + sentinel) con gruppo OFF disabilita TUTTI i mark locali non-featured prima del load E l'intero secondo passaggio TMDB PRIMA di qualsiasi fetch; i featured restano governati solo dal proprio toggle (enable/disable-all muove solo `FEATURED_NETWORK_IDS`, l'Altri resta indipendente). Accensione esplicita del gruppo = bulk intent: azzera sentinel + ID nascosti stored; ID nascosti stored altrimenti preservati verbatim e onorati (gruppo misto dichiarato onesto in UI). Catena/emissione/chiave come `dct` sopra (presente-ma-vuoto/garbage = `[]` esplicito, `dnet=` ≠ assenza) |
| `lang` | lingua UI (`preferred_lang`), salvata nello spazio come `lang` | `request-context.ts`: query > config token > server defaults (`lang`) > lingua del paese classifiche. `mapping.language` è la lingua dell'ARTWORK salvato: mai usata per etichette, metadati o paese |
| `tlang` | default globale `defaultTitleLang` (Impostazioni → Lingua, default `auto`, nessun per-titolo); preview sempre esplicita (`tlang=auto`/codice, WYSIWYG); negli URL Stremio solo con una lingua scelta | lingua dell'artwork del titolo (loghi del titolo e locandine con titolo stampato; generi, badge e metadati restano su `lang`): `resolveTitleLang` (`title-language.ts`), catena query > config token > server defaults (`titleLang`) > `lang`; `auto` = segue `lang` |
| `df` | default globale `defaultDateFormat` (tendina Impostazioni: `locale`/`dmy`/`mdy`/`iso`); preview sempre esplicita (`df=locale/…`, WYSIWYG) | formato data badge "in uscita": query > server defaults (`dateFormat`) > `locale` (fail-closed: ignoti = `locale`); emesso negli URL Stremio solo quando ≠ `locale` (URL esistenti invariati) |
| `gtop` | (anche `bar`/`bar-colored`: a filo del bordo alto, network/qualità scendono sotto) default globale `defaultGenreTopWhenFree` (toggle Impostazioni → badge genere/voto, solo target Verticale); preview sempre esplicita (`gtop=0/1`, WYSIWYG) | genere/voto nello slot alto quando è libero: query (`gtop` presente ≠ `0` = on, booleano canonicalizzato in chiave) > server defaults (`genreTopWhenFree`) > off. Effetto solo portrait Standard, stile ≠ `bar`, nessun badge rank/extra e nessun nastro Coming Soon (`genreAtTop` in `poster-service.ts`): corpo sulla griglia superiore (`18*CH/570` + `goy`), polarità `topLight`; network/qualità trattano il genere come occupante centrale (network sopra il logo titolo, shrink laterali). Landscape/Fresh/Card: ignorato. Emesso negli URL Stremio solo quando ON |
| `bov` | `badgeOverflow` (per formato, Impostazioni · Posizione, toggle "Se non c'è spazio": Sposta/Nascondi; `query > profilo landscape > config token > defaults > move`; il profilo `landscape.badgeOverflow` assente segue il flat; mai per titolo). Preview sempre esplicita (`bov=move\|hide`); Stremio solo `bov=hide` | `move` (default, byte-identico) = i badge in Auto evitano le collisioni spostandosi o rimpicciolendosi. `hide` = un badge in Auto che il layout sposterebbe o rimpicciolirebbe per una collisione NON si disegna: le famiglie segnate `displaced` (network/quality+colonna separati/genere/rating/separati) vengono tolte da composite e report geometria prima del report (drag coerente). Badge manuali (above/below e fissi), rank ed extra non sono mai nascosti. Cache: `move` collassa su assente (`POSTER_BOOLEAN_CACHE_PARAMS` non lo contiene: è enum). |
| `age` | default globale `defaultAgeBadge` (toggle Impostazioni → Etichette, default OFF) + per-titolo editor (pagina Qualità ed età, indipendente per formato); preview sempre esplicita (`age=0/1`, WYSIWYG) | badge testuale di classificazione per età: pill neutra tra tier qualità e formati A/V top-right (sotto il 4K, sopra DV/Atmos, stessi offset/scale/cap; rende anche senza 4K). Catena con per-titolo: query > mapping effettivo per formato > config token > server defaults effettivi per forma (`PICTORIUM_AGE_BADGE`) > false. Spento = zero fetch TMDB extra e resa storica invariata; richiede il master `badgesEnabled` (lo spegne tutto). Emesso negli URL Stremio solo quando ON (+ `age=0` esplicito con `config`) |
| `agecountry` | default globale `defaultAgeCountry` (tendina Impostazioni · Badge, default `IT`, mai auto-cambiata con lingua/regione) + per-titolo editor (stessa tendina, indipendente per formato); preview sempre esplicita (`agecountry=IT/…`, WYSIWYG) | paese della classificazione età (ISO-2 maiuscolo, `GLOBAL` escluso): query > mapping effettivo per formato > config token > server defaults effettivi per forma (`PICTORIUM_AGE_COUNTRY`) > `IT` (fail-closed per livello: garbage/`GLOBAL`/non ISO-2 cade sul livello successivo; etichetta originale del paese senza conversioni né fallback cross-country, dati assenti = badge nascosto). Emesso negli URL Stremio solo col badge attivo |
| `agebs` | default globale stile pill età (selettore Impostazioni · Badge, default `standard` = resa storica) + per-titolo editor (stesso selettore, indipendente per formato); preview sempre esplicita (`agebs=` con lo stile risolto, WYSIWYG). Vocabolario UNICO condiviso con la qualità (`AGE_BADGE_STYLES` in `badge-styles.ts`, enum unica per schemi Zod, config token, URL, cache e UI — nessuna lista duplicata): `standard` (SEGUE lo stile qualità attivo: `mono`/`color`/`knockout`/`premium`/`nova`/`gradient`/`outline`/`editoriale`/`artwork`/`cinema`, risolto una volta sola in `renderQualityBadgeGroup`; `strip`/`naked` hanno il proprio ramo; con `qbs=standard` resta la pill neutra satinata storica. Un `agebs` non-standard vince sempre), `mono` (cornice rettangolare + glifi monocromatici ad alto contrasto: bianco su top scuro / nero su top chiaro, NESSUN riempimento satinato né placca — è la STESSA ricetta del tier qualità `mono`, che ora usa questo frame dinamico al posto dell'asset icona: un solo materiale per qualità ed età), `color` (glifo bianco su placca scura `#17181C` con cornice gialla sottile `#FFCB00`: palette `COLOR_MARK_*` già esistente, campionata dall'asset tier `color`, nessun colore nuovo né colore ufficiale d'età inventato), `knockout` (stessa ricetta del tag qualità knockout: bianco caldo, glifi inchiostrati al 55%, `buildAgeKnockoutSvg`), `premium` (glifo oro `#F2C14E` = accento di design `premiumAccentHex("gold")` su placca premium scura compatta `PREMIUM_PLATE_BG` `rgba(16,17,21,0.88)` + stroke `PREMIUM_PLATE_STROKE` `rgba(255,203,0,0.38)`), `nova` (lastra quasi nera bluastra `AGE_NOVA_BODY_*` con gradiente di bordo metallico `AGE_NOVA_BORDER_*`, sheen interno `AGE_NOVA_HIGHLIGHT_*` e glifi bianchi grassetto corsivo `AGE_NOVA_SKEW_X`, indipendente dalla polarità: STESSO materiale dinamico condiviso con tier qualità e marchi A/V — stessa ricetta di famiglia, nessun asset), `gradient` (glifi bianchi extra-bold `GRADIENT_TIER_INK` su placca scura traslucida `GRADIENT_PLATE_BG` `rgba(0,0,0,0.50)`, un solo rect di fondo senza stroke col raggio condiviso `AV_PLATE_RADIUS_FACTOR` `0.30 × boxH`, ombra 3D sull'intero lockup, indipendente dalla polarità: STESSO builder del tier qualità `gradient` e dei marchi A/V — `buildGradientMarkSvg`/`renderGradientMarkBadge`, nessun asset; sui marchi A/V il fill dei glifi diventa il gradiente orizzontale per formato, e la placca porta il bordo hairline `GRADIENT_PLATE_STROKE` `rgba(255,255,255,0.14)` 1.5px DENTRO il box — footprint invariato), `cinema` (SOLO età: lastra nera `AGE_CINEMA_BODY_*` con bordo metallico `AGE_CINEMA_RIM_STOPS`, glifi bianchi alzati di `0.14 × fs` e barra di severità con glow sotto l'etichetta dentro il box; colore da `ageCinemaAccent(label)`: etichette note prima — G/U/L/AL/T/E/TV-Y/TV-G verde, PG/TV-PG ciano, R/NC-17/X/TV-MA rosso — poi il primo numero: 0 verde, 1–11 ciano, 12–13 giallo, 14–15 ambra, 16–17 arancio, ≥18 rosso; altrimenti grigio, mai una "A" nuda; stesso footprint della famiglia età, ramo di `buildAgeEmphasisSvg`), `outline` (wireframe: rect tracciato ad alto contrasto — `AGE_OUTLINE_STROKE_LIGHT` `rgba(0,0,0,0.62)` su fondo chiaro / `AGE_OUTLINE_STROKE_DARK` `rgba(255,255,255,0.72)` su fondo scuro, spessore `max(1.5, AGE_OUTLINE_STROKE_FACTOR(0.09) × fs)` — sopra uno scrim interno di contrasto `AGE_OUTLINE_SCRIM_LIGHT` 0.22 / `AGE_OUTLINE_SCRIM_DARK` 0.55, glifi in pill satinata: STESSO materiale dinamico del tier qualità `outline` e dei suoi marchi A/V, 100% SVG dinamico, nessun asset). Gli stili `mono`/`color`/`premium`/`nova` usano un'unica ricetta di famiglia (`buildAgeEmphasisSvg` in `badge-svg-shared.ts`, wrapper `renderAgeEmphasisBadge` in `svg-badge.ts`): `mono` è CONDIVISO col tier qualità `mono` (stesso frame, etichetta reale), `color`/`premium` restano SOLO età (ramo `renderAgePill` in `poster-service.ts`): stessa scatola della famiglia età (padding X `1.0 × fs`, raggio `0.30 × boxH`, altezza `badgeBoxHeight(fs)`, glifi alla base `fs` senza oversize — nel gruppo reale il font scende solo per stare nella colonna comune, mai glifi stirati — tracking `0.06em` con `textLength` pinnato sulla stima, font `bfont`, `escSvg`, ombra 3D condivisa `TOP_SHADOW_FILTER`, bordo tenuto DENTRO il box come le placche AV), quindi stack/offset/scale/cap e correzioni per-item (`quality:age`) restano identici in tutti gli stili. Con più elementi nel gruppo la larghezza VISIBILE di tier e pill età è pinnata allo stesso `targetW` del marchio 4K dello stile attivo (colonna comune: tier/età/formati davvero larghi uguale, non solo tela trasparente), mentre l'elemento singolo (es. solo età) mantiene il box naturale storico; l'etichetta è sempre dinamica (12/PG-13/TV-MA: nessun asset numerico statico) e le placche `color`/`premium`/`nova` sono indipendenti dalla polarità del fondo, mentre `mono` segue `topLight`. `standard` mantiene il proprio renderer byte-identico (nessuna modifica di geometria/stile: le nuove ricette sono additive). Controlli età e qualità restano indipendenti: cambiare lo stile qualità non copia nulla sull'età e viceversa. Le anteprime del selettore per la famiglia età (`family="age"` di `BadgeStyleSelector`) usano lo STESSO builder condiviso via data URI con etichetta neutra `Aa` (mai l'asset statico `4K` della qualità: singola fonte col renderer); anche lo swatch `mono` della famiglia qualità usa lo stesso builder con l'etichetta reale `4K` (l'asset statico mono non è più usato né dal renderer né dal selettore). Catena con per-titolo: query > mapping effettivo per formato > config token > server defaults effettivi per forma > `standard` (query presente-ma-invalida = `standard` esplicito, fail-closed come `bfont`). In allowlist cache key (`agebs` invalido → `standard`, mai delete: l'assenza può ereditare knockout; lo stile entra nella chiave del gruppo qualità/età). I valori `notch-*` rendono la pill età come linguetta laterale, anche dentro un gruppo qualità con stile diverso (vedi sezione Pillola a notch) |
| `awardstyle` | default globale `defaultAwardBadgeStyle` (toggle Impostazioni · Badge "Premi: Badge / Logo / Alloro"; con Logo attivo compaiono le varianti con/senza targhetta, default `badge` = resa testuale storica) + per-titolo editor (stesso toggle, indipendente per formato); preview sempre esplicita (`awardstyle=badge|logo|logo-bare|laurel`, WYSIWYG), Stremio solo quando diverso da `badge` (URL esistenti byte-identici). Valori: `laurel` = nome del premio in Oswald tra due rami d'alloro, senza placca (`badge-svg/award-laurel.ts`), qualifica localizzata ("Vincitore"/"Candidato") piccola sopra il nome, polarità da `topLight`, posizionato come `editoriale` ignorando lo stile extra; `badge` = badge extra testuale storico (byte-identico all'assenza), `logo` = icona canonica (`public/awards/<file>`, mappa `AWARD_LOGO_FILES`) a sinistra su targhetta scura `rgba(20,21,25,0.90)` alta 60px @500, a destra qualifica localizzata in oro (`awardQualifier`, assente se il testo è il solo nome) sopra il nome del premio in bianco, font badge utente; colori mai polarizzati; `logo-bare` = icona grande (64px @500) senza targhetta con il testo intero in Oswald maiuscolo sotto, oro/bianco con `bareInkShadow` su banda scura, bronzo/nero su banda chiara. Entrambe (`renderAwardLogoBadge`): larghezza massima `AWARD_LOGO_MAX_W_FACTOR` 0.58, pad ombra su ogni lato, posizionate come `pill` (gli stili extra ancorati all'angolo restano all'angolo); modo+chiave+nome nella chiave del bitmap. SOLO quando il top-badge effettivo è un award/nomination canonico (chiave derivata da `AWARD_BADGE_KEYS`, MAI dalla label tradotta); extra non-award (true story, book, miniserie, …) restano testuali in ogni modo; asset mancante → fallback testuale (mai 500). Catena: query > mapping effettivo per formato > config token > server defaults effettivi per forma (`land ?? flat`) > `badge`; assente/garbage = `badge` (fail-closed). In allowlist cache key (`awardstyle` invalido → `badge`, mai delete) e il modo/la chiave premio entrano nella chiave del bitmap extra. |
| `pre` | `preRelease` editor live per-titolo (preview titolo) + default globale `defaultPreRelease` (toggle Impostazioni → Etichette, default OFF, per-shape `land ?? flat` in landscape); preview titolo/defaults SEMPRE esplicita (`pre=0/1`, WYSIWYG — come `ribbon`/`cr`/`sep`: senza, un default salvato ON scavalcerebbe lo staged OFF e la preview mostrerebbe il nastro a effetto spento) | `qPre` — effetto pre-digitale sui film senza disponibilità digitale/streaming (snapshot giornaliero `pictorium-theatrical-database` se disponibile, `src/lib/theatrical-remote.ts`; altrimenti TMDB type 4 + watch providers e JW offerte non-CINEMA solo nei casi dubbi, `detectPreDigital`). Due fasi (`resolveTheatricalPhase` in `pre-release.ts`): **non ancora uscito** (data teatrale futura) = velo scuro + sfocatura + nastro angolare rosso "coming soon!" in alto (a sinistra; a destra con side="right"); **già uscito in sala** (data teatrale passata entro la finestra di 120 giorni, nessuna data digitale futura) = stesso trattamento, nastro "Al cinema" (`badge.inTheaters`). In entrambe le fasi, a nastro attivo, tutto il resto (artwork, logo, badge, network) è in scala di grigio (`composeFinalPoster`, secondo passo `greyscale`) e solo il nastro resta a colori. **Il rilevamento gira SEMPRE per i film** (saltato solo se la data teatrale è più vecchia di 365 giorni, `isWithinDetectionWindow`); il flag `pre` decide solo la presentazione. **Serie**: nessun rilevamento upstream, contano come "non ancora uscite" se `first_air_date` è futura (`seriesUpcoming` in `route.ts`): con `pre` ON stesso nastro ed effetti, testo = data della prima; con `pre` OFF nessun `preBeige`, resta il bucket `upcoming` con priorità e tag dell'utente. **Tag "In theaters"** (`inTheaters`, tab Tag e Network, gruppo In uscita; stessa lista `disabledContentTags` degli altri extra): se spento, la fase "già uscito in sala" non applica né nastro/effetti né badge beige e resta il badge di classifica (`preShown` in `route.ts`); "Prossimamente"/data restano governati da `pre`. `pre` ON: il nastro rosso ospita una delle tre etichette (data "In uscita DD.MM.AA" se è il badge in cima, "Prossimamente", "Al cinema"); `pre` OFF (`preBeige`): le stesse etichette come badge extra beige normale (soggetto a classifiche + master "Badge extra"), senza nastro né velo. ETag: `P` (nastro) / `B` (beige) / `x`. Una data digitale futura resta "Prossimamente" anche con uscita recente: sappiamo che la release digitale è programmata. Catena: query > config token > server defaults (`PICTORIUM_PRE_RELEASE`, effettivi per forma) > false. Emesso negli URL Stremio solo quando ON (+ `pre=0/1` esplicito con `config`, come `badges`/`ranking`/`age`) |
| `hideLogo` | mai dal client (solo banner Stremio) | solo query `hideLogo=1`: salta il composite logo film (fetch tenuto per i colori accent). Vale per entrambi i canvas: il landscape cuoce il logo come il portrait (vincoli 16:9), solo il banner pulito lo nasconde. Col banner (landscape) il badge genere va in basso a DESTRA (ancoraggio destro, niente shift landscape) e il network segue i rami "senza logo" (top-left / a fianco del nastro) |
| `awardsample` | — (solo preview default Impostazioni, famiglia `award`: tocco sulla scheda Premi) | `awardsample=1` mostra un premio dimostrativo (`DEMO_SAMPLE_AWARD`, Oscar) SOLO con `demosamples` accettato: fail-closed, altrimenti rimosso dalla chiave. Il builder emette insieme `ranking=1`, `sash=award`, `dct=` vuoto e layout `standard`, senza toccare staged/salvato |
| `demosamples` | — (solo `buildDefaultsPreviewUrl`, preview default Impostazioni) | `demosamples=1` abilita il dataset sintetico fisso (rank/tier/network/voti/genere) SOLO con preview effettiva: fail-closed (solo `"1"`), declassata la preview il flag viene rimosso dalla chiave (`poster-runtime-cache.ts`, `demo-samples.ts`). Zero fetch/chiavi; dettagli nel blocco "Demo samples" sotto |
| `rd`/`fad` | date complete `release_date`/`first_air_date` (solo se valide `YYYY-MM-DD`) | ramo query: date a piena precisione per rilevamento pre-digitale (fallback `year` → `${y}-01-01`) |
| `title` | `selected.title \|\| selected.name` (preview) / `mapping?.title` (Stremio) | titolo per il match JustWatch (`preTitle`: mapping > query > session > `genreName`) — senza, la ricerca usa `genreName` e il match per tmdbId fallisce (rilevamento pre-digitale + qualità degradati) |

> `gradColor`, `gradOpacity`, `gradFade`, `gradDir` sono **parametri morti**: non vengono più letti dal server (il gradiente usa il colore accent + `gradHeight`). `bottomGradientSVG` in `badges.ts` non è più chiamato dal compositore poster. Non reintrodurli.
| `rank` | `badge.rank` (se rankingBadges attivi) | `qRank` — override del ranking |
| `animerank` | rank anime del titolo selezionato (da `mdblistAnimeList`, solo preview WYSIWYG) | `qAnimeRank` — override del rank anime (`media_type=tv`); senza, il server lo calcola da `fetchMDBList` con la chiave della richiesta o il fallback d'istanza (`PICTORIUM_MDBLIST_KEY`). Con `rk=` valido omesso in preview (vince `rk=`, come Stremio che non lo emette mai per queste liste) |
| `rk` | parametro diagnostico/manuale (nessuna emissione automatica da cataloghi/card: i badge automatici risolvono live) | intero 0..100 (`0` = unranked esplicito, invalido/assente = legacy). Precedenza finale: `rank=` esplicito > `rk=` > rank live da fonte selezionata. `rk=` valido salta entrambi i fetch trend/anime e sopprime l'anime win; entra nella chiave cache/ETag (stesso titolo rank N vs M = byte distinti); con `ranking=0` mai emesso/mai numero automatico |
| `label` | `badge.rankLabel \|\| badge.label` | `qLabel` — override label ranking |
| `extra` | `badge.label` (se extra) o `customBadge` | `queryExtra` — forza badge extra |
| `bs` | `badgeStyle` | `qBs` — "shadow"/"pill"/"bar"/"bar-colored"/"colored"/"bordo"/"vetro"/"minimal"/"ink"/"soft" (catena query > mapping effettivo per formato > config > defaults effettivi per forma; il default landscape sceglie lo stile orizzontale) |
| `bfont` | `badgeFont` | `q.get("bfont")` — "inter"/"barlow-condensed"/"oswald" (default "inter" = resa storica; assente o non valido → Inter). Catena query > mapping effettivo per formato > config > defaults effettivi per forma. |
| `gsep` | `genreSeparator` (default globale `defaultGenreSeparator`) | `resolveGenreSeparator` (`poster-config.ts`) — `auto`\|`dot`\|`bar`\|`slash`\|`none`; valore non valido = assente. Catena query > config token (`genreSeparator`) > server defaults (`genreSeparator`) > `auto`. Solo globale. Viaggia in `GenreParts.separator` (`genre-basic.ts`: `genreSeparatorGlyph` è l'unica fonte di glifo+larghezza per `genreBadgeSvgDims` e `buildGenreTextFlow`; `notch.ts` split lo copia in `rightParts`). `auto` = resa storica per stile, byte-identica (barra `\|` per `minimal`, `•` per gli altri, `·` per `editoriale`, `/` accent per `credits`); un valore esplicito sostituisce solo il glifo (colore/opacità dello stile restano). `none` = nessun glifo, spazio `gap+0+gap` invariato. **Solo** badge genere/voto/anno in basso: restano fuori `card-layout.ts` (layout provider), `separate-rating-renderer.ts` (gradino notch) e `strip.ts` (strip qualità). Non confondere con `sep*` (rating separati). URL preview: sempre `gsep=<valore>` (anche `auto`); URL Stremio: emesso solo se ≠ `auto`. Cache key: valori validi inclusi `auto` esplicito restano, invalidi cancellati (`poster-runtime-cache.ts`); nella key del badge card (`renderCardMainBadge`) |
| `gstar` | `genreStarTone` (default globale `defaultGenreStarTone`) | `resolveGenreStarTone` (`poster-config.ts`) — `auto`\|`mono`\|`gold`; non valido = assente. Catena query > config token > server defaults > `auto`. Solo globale. Viaggia in `GenreParts.starTone` (`genre-basic.ts`, stessa logica/perimetro di `gsep`; `notch.ts` split lo copia in `leftParts`/`rightParts`). `auto` = colore per stile (byte-identico). `mono` = la stella eredita il fill del testo (`fill="inherit"`). `gold` = gradiente oro `#starg`; `starToneDefs` aggiunge la def solo con `gold` ai builder che non l'avevano (tint, ink, split, editoriale, credits). Editoriale/credits: stella già monocromatica con `auto`/`mono`. URL preview sempre `gstar=<valore>`; Stremio solo se ≠ `auto`. Cache key badge genere e `normalizePosterCacheParams` includono `gstar` |
| `ucaseb` | `uppercaseBottom` (default globale `defaultUppercaseBottom`) | `resolveUppercaseFlag` (`poster-config.ts`) — "1"/"0" espliciti; ogni altro valore = assente. Catena query > config token (`uppercaseBottom`) > server defaults (`uppercaseBottom`) > false (default OFF = resa storica, URL e cache esistenti byte-identici). **Solo globale**: nessun override per-titolo/per-forma/preset. Badge SOTTO: genere (`genreLabel`, non `genreName`: accent/tinta restano sul nome intero) e nomi rating custom. Maiuscolo applicato alle stringhe SORGENTE in `poster-service.ts` (`text-case.ts`, `toLocaleUpperCase(lingua poster)`) prima dei builder, così larghezze/`textLength` e chiavi cache vedono il testo rasterizzato. Stili già maiuscoli (Fresh/Card, editoriale, notch) invariati. Preview: sempre esplicito `1|0` (un OFF non salvato spegne un default salvato ON); URL Stremio: `=1` solo se ON. Cache runtime: solo "1"/"0" restano in chiave, il resto collassa su assente. |
| `ucaset` | `uppercaseTop` (default globale `defaultUppercaseTop`) | Stessa catena/contratto di `ucaseb` (flag indipendente). Badge SOPRA: label extra e ranking (incl. `ribbonLabel` del nastro) e caption del logo premi. Il **logo testuale** (digitato o wordmark) NON è coperto da nessun toggle: è testo scelto dall'utente (il wordmark automatico è già maiuscolo per costruzione). |
| `sepnat` | `separateNativeScale` (default globale `defaultSeparateNativeScale`); globale, nessun per-titolo/landscape; preview sempre esplicita `sepnat=0/1` | scala nativa dei rating separati: `query > config token > server defaults > false`; Stremio emette `sepnat=1` solo se attivo (URL esistenti invariati); entra nella cache key dei badge separati (`separateItemsKey`) |
| `sepmax` | `separateRatingsMax` (default globale `defaultSeparateRatingsMax`); per-titolo `mapping.separateRatingsMax` (null = default), nessun landscape; preview sempre esplicita `sepmax=1..5` | quanti rating separati mostrare: `query > mapping > config token > server defaults > 5`; conta solo le fonti con un voto (le successive fanno da riserva, ordine = `ratingSources`); Stremio emette `sepmax` solo se < 5; la media ★ non è toccata |
| `votes` | `showVoteCounts` (default globale `defaultShowVoteCounts`, spento); globale, preview sempre esplicita `votes=0/1` | numero di votanti: catena `query > config token > server defaults > false`; Stremio emette `votes=1` solo se attivo. Disegnato da tutti i badge voto (stili genere, voti separati in ogni variante, Fresh, Card, layout a scena). Poster veri: solo numeri veri; voti separati per fonte, ★ solo con una fonte (le medie non hanno conteggio). Con una sola fonte richiesta il voto attuale sostituisce quello fissato (titolo salvato, `voteAverage` in query). Anteprime con campioni demo/neutri: sempre il numero di esempio. Senza dato: solo voto. Fuori: miniature episodio, rating custom |
| `rs` | `rankingBadgeStyle` | `qRs` — "default"/"colored"/"pill"/"bordo"/"vetro"/"netflix"/"corner"/"number"/"split" ("bar" rimosso: degrada a "default"; "corner" = pill piatta tinta accent ancorata alto-sx; "number" = solo cifre Inter Bold con gradiente bianco→argento e ombra morbida, senza piastra/nastro/`#`/label, ancorato alto-sx come `corner` ma specchiato a dx con `side=right`; "split" = chip piatto a due celle, vedi sezione stili additivi; collisioni network/qualità/Coming Soon condivise col `corner`; i rank `number` rendono su una baseline X di stile `NUMBER_BADGE_BASE_OFFSET_X=-20` canvas px — vedi `tox`) |
| `xbs` | `extraBadgeStyle` (per-titolo o default; assente = legacy `rs`) | `qXbs` — "default"/"pill"/"colored"/"bordo"/"vetro"/"corner" (solo extra; assente ovunque = legacy `rs`; invalido = assente; rank usa sempre `rs`). Sentinel esplicito `follow-rank` (query/mapping/token/profilo, entrambi i formati) = own-rank del formato effettivo (renderer: `null` via fallback `rs`, nastri/numeri inclusi; query vince su mapping/token/profilo). Legacy `null`/assente/invalido = eredita il livello successivo (mai shadow, URL legacy byte-identici; il per-titolo segue il profilo `landscape` con fallback al flat) |
| `tscale`/`tox`/`toy` | `topBadgeScale`/`topBadgeOffsetX`/`topBadgeOffsetY` (badge CLASSIFICA superiore) | scala `%` 10..200 (default 100, tutti gli stili) + offset px (default 0, solo centrati). Semantica `tox` = baseline di stile + aggiustamento utente: per un rank `number` (`topBadge.type=rank`, stile effettivo `number`) la X effettiva è `tox + NUMBER_BADGE_BASE_OFFSET_X(-20)` (stesso su sx/dx e portrait/landscape; gli slider UI mostrano l'effettivo e convertono l'edit in aggiustamento, i raw salvati non migrano mai); extra in fallback legacy `rs=number` e tutti gli altri stili restano sulla baseline storica (X effettiva = `tox`). URL preview/Stremio emettono sempre il `tox` raw (mai doppio conteggio: la baseline si applica una sola volta al render) |
| `exscale`/`exox`/`exoy` | `extraBadgeScale`/`extraBadgeOffsetX`/`extraBadgeOffsetY` (badge EXTRA superiore) | opt-in, stessi bound classifica; assente (o query invalida) = fallback legacy sul tuning classifica (URL invariati). Catena: query > mapping per-shape > config token > defaults per-shape > legacy. Il render seleziona il tuning per kind del topBadge effettivo (rank → classifica, extra → extra-dopo-fallback): nastro sempre classifica, `number` mai -20 su extra. Emissione esplicita solo se definito; in compact entra in `dv` solo in quel caso (altrimenti firma storica invariata). Regola indipendenza (implementata in `extra-materialize.ts`, applicata da setter classifica + `applyVisualPreset`): il primo edit classifica materializza l'extra precedente indipendente (tutti gli assi ancora in follow) PRIMA di cambiare il rank; l'edit extra non tocca mai la classifica. Reset extra = torna a null (segui) |
| `gscale` | `genreBadgeScale` (badge genere/rating in basso) | scala `%` 10..200 (default 100 su base 28.6px nativa; la **barra** scala nativa via font per restare full-width) |
| `gox`/`goy` | `genreBadgeOffsetX`/`genreBadgeOffsetY` | offset px (default 0, solo stili non-bar) |
| `qscale` | `qualityBadgeScale` (badge qualità streaming) | scala `%` 10..200 (default 100 su base 17px nativa) |
| `qox`/`qoy` | `qualityBadgeOffsetX`/`qualityBadgeOffsetY` | offset px (default portrait -4/+6 — il box visibile finisce sulla linea d'inchiostro del network: stessa top line, angoli non sfalsati; landscape 0/0 — il profilo orizzontale non eredita il default verticale; espliciti incl. 0 vincono) |
| `sepox`/`sepoy` | `separateBadgeOffsetX`/`separateBadgeOffsetY` (gruppo separati) | offset px (default 0; colonna/pills entrambi gli assi, `bottom-bar` portrait solo Y — X ignorata, mai nuovo renderer) |
| `bit` | `badgeItemTransforms` (correzioni dei SINGOLI badge: un rating, un marchio qualità/AV, una CASA di contenuto dello stack qualità) | opt-in (`bit` assente = layout automatico, URL legacy byte-identici). Forma wire canonica `id=scala,offsetX,offsetY` ordinata per id, separatore `;` — vedi `badge-item-transforms.ts`. Identità STABILI, mai indici d'array: `rating:<source>` (stessa fonte del valore/logo, es. `rating:imdb`), `quality:tier` (tier del badge qualità), `quality:age` (pill età), `quality:format:<dv|hdr|hdr10plus|atmos|imax>`, `quality:combo:dv-atmos` (marchio fuso DV+Atmos) e `quality:home:<tier|age|dolby|hdr|imax>` (CASA fissa di un gruppo di contenuto: qualunque badge del gruppo sia dipinto va lì, vedi il paragrafo dedicato). Scala `%` 10..200, offset px `±2000`; neutrali (100/0/0) e id sconosciuti scartati (fail-closed). Catena `query > mapping effettivo per formato > config token > defaults effettivi > nessuna`; entra in cache chiave canonicalizzata (garbage = assenza, nessun poisoning) e in `RENDER_FILES`. UI: maniglie dedicate sulla preview ingrandita (default: HOME; per-titolo: identità) + input numerici per item e per casa nel pannello Trasforma; recupero esplicito `Riunisci`/`Riunisci al gruppo` (rimuove solo le correzioni del target, mai lo snapshot del preset applicato: vedi il paragrafo dedicato su Reset vs Riunisci) |
| `netscale` | `networkLogoScale` (logo network) | scala `%` 10..200 (default 100) |
| `netLogo` | `networkLogo !== false ? "1" : "0"` (sempre esplicito in preview, `poster-url.ts`); solo-OFF in Stremio | `qNetLogo` — master del logo network: `netLogo !== "0"` (`poster-config.ts`), catena `query > mapping effettivo per formato > config token > server defaults > true`. Spento = nessun fetch/composite network (incluso lo stacking che ne dipende) |
| `netFollow` | `networkLogoFollowTitle ? "1" : "0"` (sempre esplicito in preview, `poster-url.ts`); solo-OFF in Stremio | il logo network segue il titolo invece di restare ancorato all'angolo: `netFollow !== "0"` (`network-follow.ts`), catena `query > mapping (profilo landscape sopra il flat) > config token > defaults (.landscape) > true`. Emesso solo OFF (default ON) |
| `wp` | `defaultWatchProviders`/`watchProviders` (`poster-url.ts`: `wp=0|1` esplicito quando definito, così lo staged OFF vince sul default salvato); solo `wp=1` in Stremio (`stremio-poster-params.ts`) | "Dove guardare": `watchProviders` (`poster-config.ts`) — `wp !== "0"`, catena `query > server defaults > false`; sul landscape il default è `watchProvidersLandscape` (fallback al flat `watchProviders`, preview: `defaultWatchProvidersLandscape` per la forma mostrata). Con provider disponibili la fila di icone (`watch-providers-render.ts`, max `wpm`, nessun chip "+N"; provider doppioni — stesso logo o stessa famiglia "X"/"X Plus"/"X Amazon Channel" — scartati in `parseWatchProviders`) sostituisce il logo network nello stesso slot; senza dati/chiave/regione il poster è identico a oggi. Fetch `/watch/providers` flatrate con cap 1500 ms (`route.ts`). Booleano canonicalizzato nella cache key (`poster-runtime-cache.ts`) |
| `ti` | `defaultTypeIcon` (verticale) / `defaultTypeIconLandscape` (landscape), Impostazioni · Badge · Informazioni; la preview risolve il flag per la forma mostrata ed emette `ti=0/1` esplicito (WYSIWYG) | icona tipo film/serie: SOLO glifo (nessuno sfondo), path in `type-icon-glyphs.ts`. Col badge genere standard (non Fresh/Card) è inline come primo segmento della riga, seguito dal puntino separatore come gli altri (icona • genere • ★ • anno; `GenreParts.typeIcon` → `genreBadgeSvgDims` aggiunge `iconW + iconGap`, `buildGenreTextFlow` lo disegna col colore del testo; tutti gli stili). Card usa lo stesso builder (`renderCardMainBadge` passa `typeIcon`); Fresh lo disegna nella riga genere della colonna meta (`fresh-layout.ts`: glifo + puntino + GENERE, riga solo-glifo se manca il genere; `glyphGeo`). Senza nessuna di queste righe (genere/anno/rating spenti, badge disattivati) fallback standalone `type-icon-render.ts`: glifo bianco con ombra morbida in basso a sinistra. Catena: query `ti` > server defaults per forma (`typeIcon` / `typeIconLandscape`) > OFF; verticale e landscape indipendenti. Emesso negli URL Stremio solo quando ON (`ti=1`, forma effettiva). Render fallito = poster storico |
| `wpr` | `defaultWatchRegion`/`watchRegion` (solo se ON e codice valido) | paese provider: `sanitizeWatchRegion` (`regions.ts`, solo codici `REGIONS`), catena `query > profilo landscape (solo orizzontale; `""` = paese del poster, batte config token e flat) > config token > server defaults > paese del poster (posterRegion)`. Valore non valido ignorato e rimosso dalla cache key |
| `pr2` | `preRegion2`/`defaultPreRegion2` (solo se codice `REGIONS` valido, emesso da Stremio solo se impostato) | secondo paese del rilevamento pre-digitale (`detectPreDigital`, `extraRegionCode`): film già digitale se lo è in **almeno uno** dei due paesi (data digitale TMDB più vicina, watch providers); data teatrale e fase restano del paese primario. Catena `query (anche vuota = nessuno) > config token > server defaults` (`resolvePreRegion2`, `poster-config.ts`). Indipendente da `pre`/`wp`/`wpr`; anche il filtro cataloghi (`hideUnreleasedMovies`) lo usa. La preview non lo emette (eredita dai default salvati) |
| `wpm` | `defaultWatchProvidersMax`/`watchProvidersMax` (solo se `wp` ON e diverso da 3) | max icone provider 1..6: `sanitizeWatchMax` (`regions.ts`), catena `query > profilo landscape (`landscape.watchProvidersMax`, via `effectiveDefaultsForShape`) > server defaults > 3`, applicato come `slice` in `route.ts`. Valore 3/non valido collassa su assente nella cache key |
| `netStyle` | `networkLogoStyle` (`logo`/`icon`; esplicito in preview quando definito; Stremio solo se `icon`) | resa del logo network, catena `query > mapping effettivo per formato > config token > server defaults > logo`. `icon` = marchio in un riquadro arrotondato di lato 60px a 500 (stessa area dei loghi classici), disegnato da `network-icon.ts`: colore da `NETWORK_ICON_COLORS`, poi tinta dominante del logo, poi quasi nero; i marchi in `ORIGINAL_ART` e i loghi TMDB con fondo pieno tengono i colori originali. "Dove guardare" (icone provider) non cambia; resa icona fallita = logo classico; un file in `public/networks/icons/<chiave>` vince su tutto. `logo` = colori del file, tranne i marchi in `WHITE_WHEN_BARE` (`network-svgs.ts`), forzati in bianco |
| `netPos` | `networkLogoPosition` (sempre esplicito in preview: `auto`/`top`/`tl tc tr ml mc mr bl bc br`; Stremio solo se diverso da `auto`) | `auto` = specchio dinamico; `top` = sempre all'angolo superiore, lato del nastro effettivo (destra solo con nastro rank/preset o Coming Soon a destra, sinistra con tutti gli altri badge o senza — anche in vista Stremio; stacking Coming Soon del lato + shift nastro stesso lato + shrink vs centrale; qualità trasloca a sinistra quando il network finisce a destra). Catena: query > mapping (`networkLogoPosition`) > config token > server defaults > `auto` **`tl`/`tr` (solo Standard): angolo alto sinistro/destro FORZATO a prescindere dal nastro; stesso comportamento di `top` per stacking sotto Coming Soon/badge d'angolo e shrink vs badge centrale (**`top` è legacy, NON manuale**); la posizione fissa (follow OFF) resta prioritaria. Con `tr` la qualità auto trasloca a sinistra (come con network a destra). **Ancora manuale** (`tl`/`tr`) = posizione fissa: angolo + `networkLogoOffsetX/Y`, nessuno scalino/shrink/cambio lato vs nastro, Coming Soon, rank o logo (niente drop-below né stacking); la qualità in auto si impila comunque sul fondo finale del network manuale. Ancora manuale = posizione fissa: nessuno scalino/shrink/cambio lato per evitare altri elementi; i badge in auto continuano a evitarla; sovrapposizioni tra manuali accettate.** Le 7 posizioni estese (`tc ml mc mr bl bc br`) sono sempre manuali: il bitmap network (= box visibile) va a `anchorRect` (margine laterale `18*CW/380`, margine alto e basso = `netBaseTop + NETWORK_LOGO_SHIFT_Y`, specchiato). Sorgente: `src/lib/poster-service.ts` (`networkManual`, blocco "Posizione fissa estesa"). **Relativa (`above`/`below`, solo Standard)**: manuale senza `anchorRect`; il network va sopra/sotto il logo finale, centrato sul suo centro, gap `round(8×CH/570)`, poi offset X/Y; stacking per lato: fascia, qualità (+ colonna separati), network, rank/extra. Se dal lato chiesto non c'è spazio (finirebbe sul logo) passa all'altro lato del logo; se non sta in nessuno dei due resta sul lato chiesto, clampato nel canvas. Senza logo reso = `auto`. Blocco "sopra/sotto il logo" in `poster-service.ts`, prima del pass. |
| `lanc` | `logoAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Ancora d'angolo del logo titolo, **solo layout Standard** (Fresh/Card la ignorano). `auto` (default) = posizione storica byte-identica. `bl`/`bc`/`br` = stessa quota verticale storica, cambia solo X (margine `logoAlignPadX`); `tl`/`tr` = angolo alto con margine `logoAlignPadX` su entrambi gli assi. `lox`/`loy` diventano relativi all'angolo ancorato (niente calibrazione landscape X; la Y landscape resta solo sulle ancore basse); i bound degli slider (`computeLogoOffsetBounds`) vanno dall'angolo ai bordi opposti. Con ancora alta, network e qualità **in auto** che coprono il logo scendono SOTTO il logo; in ancora manuale (`netPos`/`qanc` ≠ `auto`) restano fissi e possono coprirlo (il logo non si muove mai; network fisso escluso; il ramo "network sopra il logo" è saltato). Nastro/badge d'angolo non cedono: scegliere l'angolo opposto o `ribbonSide`. Auto-fit e relativa cache seguono l'ancora (sceglie solo l'arte: non sposta il logo; le varianti Y ±20 valutano solo il punteggio). Ancora manuale del logo = posizione fissa: il logo non cambia mai posizione per gli altri elementi (la scala resta quella automatica); i badge in auto continuano a evitarlo; sovrapposizioni tra manuali accettate. Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Centro-alto `tc` e posizioni estese `ml mc mr` disponibili (fisse, sempre manuali; `anchorRect`): `tc`/`ml`/`mc`/`mr` non usano la calibrazione Y landscape (`LANDSCAPE_LOGO_SHIFT_Y` solo auto e riga `b`). La casa del badge rank centrale resta `auto`. `bottom-right` in landscape collide per costruzione con genere/rating (restano solo gli shrink 0.7 esistenti). Sorgente: `src/lib/logo-layout.ts` (`computeLogoLayout`/`computeLogoOffsetBounds`) |
| `qanc` | `qualityAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Lato del badge qualità, **solo layout Standard** (Fresh/Card la ignorano: byte-identici). `auto` (default) = lato storico (destra; sinistra quando nastro destro/Coming Soon destro/numerale destro/network a destra occupano l'angolo). `tl`/`tr` forzano l'angolo alto sinistro/destro: stessa geometria base dell'auto (stessa quota e margine, quindi gli offset `qox`/`qoy` restano validi e NON si azzerano al cambio). Posizioni estese `tc ml mc mr bl bc br`: box visibile (bitmap meno pad ombra) a `anchorRect` con margine laterale `netPadX` e margine alto/basso = quota storica del box qualità (`netBaseTop - 10 + 5 + pad`, o la riga condivisa landscape), sempre manuali. Ancora manuale (`tl`/`tr`) = posizione fissa: angolo + `qox`/`qoy`, nessuno stacking sotto il network, nessun drop sotto logo/rank, nessuno shrink vs badge centrale (il network può coprirla); il bordo della linguetta notch segue il lato forzato. Ancora manuale = posizione fissa: nessuno scalino/shrink/cambio lato per evitare altri elementi; i badge in auto continuano a evitarla; sovrapposizioni tra manuali accettate. La colonna dei rating separati segue la qualità **solo con `sepanc=auto`** (default): sotto il box qualità (gap 6), sopra se la qualità è in riga `b*`; è un'unica entry con la qualità nel pass (stesso dy quando la qualità auto si sposta) e non si sposta mai da sola sotto una qualità manuale. Con `sepanc` manuale la colonna non segue più la qualità (vedi riga `sepanc`). Nessun anti-collisione con nastro/badge d'angolo sullo stesso lato (scegliere l'altro lato). Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Sorgente: `src/lib/badge-anchor.ts` (`resolveQualityAnchor`) **Relativa (`above`/`below`)**: stessa regola (manuale, ordine fisso: qualità a ridosso del logo, network/rank oltre). Senza logo = `auto`. |
| `tanc` | `topBadgeAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Ancora del badge superiore **centrato** **solo se di tipo rank** (il badge extra usa `xanc`), **solo layout Standard** (Fresh/Card la ignorano: byte-identici). `auto` (default) = posizione centrata storica, byte-identica. `tl`/`tr` portano il corpo all'angolo alto sinistro/destro con margine `netPadX`; gli offset `topBadgeOffsetX/Y` e `extraBadgeOffsetX/Y` sono relativi all'angolo e si azzerano al cambio (come il logo). Si applica a tutti gli stili rank tranne il nastro Netflix (sempre ancorato, `tanc` non ha effetto): corner e numerale con `tanc≠auto` si spostano (`tl` angolo sinistro, `tr` destro, `bc` basso centro). Posizioni estese `tc ml mc mr bl bc br`: corpo via `anchorRect` (margine laterale `netPadX`, margine alto e basso = `pillTopGap` specchiato), offset `topBadgeOffsetX/Y` relativi alla posizione. Il rank è manuale e non cede mai (sul rank non si applica il pass di evitamento). Con Coming Soon attivo `tanc` non ha effetto: il nastro occupa lo slot alto e il corpo rank non viene disegnato (`rankBadgeKey` nullo). `tr` rende l'angolo destro occupato: la qualità `auto` trasloca a sinistra e il network `auto` resta a sinistra, come con un numerale a destra; la qualità e il network **in auto** che coprono il corpo scendono sotto di lui (drop-below, mai in modalità fissa); in ancora manuale (`qanc`/`netPos` ≠ `auto`) restano fissi e possono coprirlo. Ancora manuale = posizione fissa: nessuno scalino/shrink/cambio lato per evitare altri elementi; i badge in auto continuano a evitarla; sovrapposizioni tra manuali accettate. Il corpo rank non si muove mai e un logo ancorato in alto non scende mai: la sovrapposizione rank/logo è accettata. Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Sorgente: `src/lib/badge-anchor.ts` (`resolveTopBadgeAnchor`), placement in `src/lib/poster-service.ts` (`topAnchorActive`) **Relativa (`above`/`below`)**: corpo rank centrato sul logo sopra/sotto (manuale); nastro Netflix e Coming Soon ignorano. Senza logo = `auto`. |

| `xanc` | `extraBadgeAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Ancora d'angolo del **badge extra** (es. Candidato Oscar) centrato, indipendente da `tanc`. Stesse regole e gate di `tanc` (Standard, niente Fresh/Card, niente Coming Soon, nastro Netflix escluso; corner/numerale come `tanc`), stessi offset `extraBadgeOffsetX/Y` relativi all'angolo, azzerati al cambio solo per il badge extra. `tanc` non influisce sul badge extra e `xanc` non influisce sul rank. Vale solo quando il badge superiore è di tipo extra: `auto` = posizione storica, byte-identica. Ancora manuale (`tl`/`tr` e posizioni estese) = posizione fissa: nessuno shrink/drop; i badge in auto la evitano; sovrapposizioni tra manuali accettate. Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Sorgente: `src/lib/badge-anchor.ts` (`resolveExtraBadgeAnchor`), selezione dello slot in `src/lib/poster-service.ts` (`slotAnchor`) **Relativa (`above`/`below`)**: come `tanc` per il badge extra. Senza logo = `auto`. |
| `banc` | (`bar`/`bar-colored`: la riga t porta la barra a filo del bordo alto anche con un badge superiore, che le si sovrappone; le altre righe la lasciano in basso) `bottomAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Ancora della **fascia inferiore**, solo layout Standard (Fresh/Card ignorano): badge genere, riga rating personalizzata e riga rating separati in modalità bottom (mutuamente esclusivi o impilati sullo stesso asse, quindi un solo parametro). `auto` (default) = storico (centro in portrait, destra in landscape), byte-identico. `bl`/`bc`/`br` cambiano SOLO l'asse X: la quota verticale resta quella storica (sopra il bordo basso, sotto il logo), quindi nessuna collisione verticale nuova. Righe `t*`/`m*` (`tl tc tr ml mc mr`): il genere va alla riga scelta (`anchorRect`: `t` sulla griglia superiore `18*CH/570`, `m` centrato), offset `gox/goy` additivi. Pass "auto evita manuali" (`poster-service.ts`, prima del report geometria): il genere in fascia auto che tocca un ostacolo manuale (rank/extra, logo, network, qualità) scende sotto / sale sopra di lui. Righe t/m: rating personalizzato e pills separati in fascia bottom vanno alla riga `anchorRect` su entrambi gli assi (stessa ancora del genere: sotto il genere per `t`, sopra per `m`, gap 10). La barra portrait full-width resta in basso (X non libera). Il rating personalizzato e le pills sono registrati nel pass (auto) o come ostacoli (banc manuale). gli offset `gox`/`sepox` restano validi (additivi) e NON si azzerano. `bl`/`br` allineano l'**inchiostro visibile** al margine `18*CW/380` (non il corpo: negli stili senza riquadro, es. `shadow`, il corpo è una scatola più larga del testo; rapporti d'inchiostro lineari = validi dopo lo shrink anti-logo); `bc` centra il corpo (= auto portrait, byte-identico finché non collide il logo: in ancora manuale il genere non si riduce né si alza). Ancora manuale = posizione fissa: nessuno scalino/shrink/cambio lato per evitare altri elementi; i badge in auto continuano a evitarla; sovrapposizioni tra manuali accettate. Ancora manuale: `genreTopWhenFree` è ignorato (il genere resta nella fascia nell'angolo scelto), nessuno shrink/alzamento del genere né riduzione della riga separata landscape vs logo. Non si applica a: barra portrait full-width (X non libera), genere spostato in alto (`genreTopWhenFree`), gradino/linguetta oltre l'allineamento del corpo (usano il corpo, non l'inchiostro). Con logo ancorato in basso a destra in landscape resta la collisione per costruzione (solo shrink 0.7 esistenti). Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Sorgente: `src/lib/badge-anchor.ts` (`resolveBottomAnchor`, `bottomAnchoredBodyLeft`) **Relativa (`above`/`below`)**: fascia genere + riga rating + pillole bottom (ordine fisso: genere a ridosso del logo), centrata sul logo; manuale, mai spostata per collisioni. Senza logo = `auto`. **Poco spazio dal lato chiesto (`above`/`below`)**: il badge si riduce (shrink-only, floor 0.4, `BELOW_LOGO_MIN_SCALE`; scala comune a tutti i badge che chiedono lo stesso lato) finché entrano tra il logo e il margine (ordine d'impilamento: fascia, qualità, network, rank/extra); per la fascia genere + riga rating custom si riducono insieme (pillole bottom e colonna separati collegata alla qualità non sono incluse nella misura). Distanze dal logo misurate sull'inchiostro del logo (non sulla tela trasparente); la fascia usa il margine inferiore dell'Auto (`targetCenter`), gli altri 18*CH/570. Sotto il floor resta il ribaltamento sull'altro lato. **Logo Auto che sale**: con ancora logo `auto`, badge richiesti `below` e nessuno `above`, il logo sale quanto serve (max 15% di CH, `LOGO_LIFT_MAX_FRAC`) per tenere i badge almeno a scala 0.8 (`LOGO_LIFT_TARGET_SCALE`); con ancora logo manuale non si muove mai. |
| `sepanc` | `separateAnchor` (sempre esplicito in preview; Stremio solo se diverso da `auto`) | Ancora della **colonna dei rating separati** (modalità colonna, solo layout Standard; Fresh/Card e fascia bottom la ignorano, byte-identici). `auto` (default, assente o non valido) = segue la qualità (`qanc`), byte-identico. `tl tc tr ml mc mr bl bc br` = posizione fissa: box colonna a `anchorRect` (box visibile: bitmap meno pad ombra; per la linguetta il corpo della lastra) con margine laterale `netPadX` e margine alto/basso `netBaseTop` (quota della qualità estesa), `sepox`/`sepoy` additivi. Manuale = posizione fissa: ignora ancora qualità, lato nastro, Coming Soon, numerale, `PORTRAIT_SEPARATE_SHIFT_Y` e lo shrink sopra il genere (overlap accettato, nessun drop né cambio lato). Linguetta `column-notch-*`: il lato segue l'ancora `l`/`r` (`c` = lato della qualità). Pass "auto evita manuali" (`poster-service.ts`, `poster-badge-geometry.ts`): la colonna manuale è un ostacolo fisso, come la qualità manuale, e non si sposta con la qualità. Nessun `above`/`below`. Precedenza: query > mapping (shape) > token > defaults (land ?? flat) > `auto`. Sorgente: `src/lib/badge-anchor.ts` (`resolveSeparateAnchor`, `SEPARATE_ANCHORS`). |
| `nox`/`noy` | `networkLogoOffsetX`/`networkLogoOffsetY` | offset px (default 0) |
| `scale`/`ox`/`oy` | `scale=${logoScaleIsAuto ? 0 : logoScale}` + `ox`/`oy` (sempre col logo selezionato/testo-logo; `scale=0` = sentinel auto-fit; emessi da `poster-url.ts`, anche nel ramo default globali); Stremio solo valori non-null | scala `%` 10..200 (`scale=0` o non numerico = auto-fit `null`; clamp anti-DoS in `poster-config.ts`) e offset px `±2000` (`ox`/`oy` espliciti, incluso `0`, vincono sul mapping). Catena `query > mapping effettivo per formato > default globali (Orizzontale in landscape) > auto-fit per aspect`. In compact coperti da `dv`. Nota: nella route **thumbnail** le stesse chiavi `ox`/`oy` sono offset del badge episodio (contratto separato, `bscale` incluso) |
| `logoFit` | — (mai dall'editor; il server lo risolve da config/defaults) | best-fit del logo titolo: `logoFit !== "0"` (`resolveLogoFitEnabled` in `best-fit-config.ts`), con precedenza assoluta dell'env d'istanza `PICTORIUM_BEST_FIT_ENABLED` (`off`/`on` vincono su query/config/defaults), poi `query > config token > defaults per-forma > false`. Alcuni consumer/URL demo lo forzano a `0`; canonicalizzato `0`/`1` in chiave cache (`poster-runtime-cache.ts`) |
| `bscale`/`box`/`boy` | — (solo URL con `backdrop=`) | scala `%` e offset px dell'**artwork backdrop** quando `backdrop=` è presente: `backdropScale` (default 100, valido 5..500, fuori bound → 100), `backdropOffsetX/Y` (default 0, non finiti → 0) — `route.ts`. Stesse chiavi anche per la scala badge delle thumbnail episodio (contratto separato, `bstyle`/`anchor`/`blur` inclusi); in allowlist e quantizzati |
| `side` | `ribbonSide === "right" ? "right" : null` (modalità Stremio; default Nuvio = sinistra) | `qSide` — "right" sposta nastro Netflix (specchiato) + logo network + nastro Coming Soon a destra |
| `ribbon` | `ribbonEnabled === false ? "0" : "1"` (sempre esplicito in preview, `poster-url.ts`); solo-OFF in Stremio | `qRibbon` — nastro di classifica stile Netflix: `ribbon !== "0"` (`poster-config.ts`), catena `query > mapping effettivo per formato > config token > server defaults > true`. A `0` gli stili nastro degradano all'equivalente centrato (mai nascosti, WYSIWYG). Non governa il nastro Coming Soon/"Al cinema": quello segue solo `pre` (`pre` OFF → nessun nastro, al più badge beige) |
| `shape` | `posterShape` (sempre esplicito in preview: `poster`/`landscape`; default globale `defaultPosterShape`, per-titolo dal mapping) | catena `shape` > mapping (`posterShape`) > config token > server defaults (`PICTORIUM_POSTER_SHAPE`) > `"poster"` — solo `landscape` attiva il canvas 16:9 (`LAND_W=768/LAND_H=432`, base = backdrop TMDB via `posterUrlOriginal`, oppure base custom da `customBackdropUrl` — indipendente dal portrait `customPosterUrl` — via query `backdrop=` allowlisted come `poster=` (bound 2048, stesso flusso validato, fallback TMDB in parallelo, mai 500) o salvato; Stremio usa sempre il mapping, mai `backdrop=`); emesso negli URL Stremio solo quando landscape (il portrait resta omesso per non invalidare la cache) |
| `align` | `logoAlign` per-shape (sempre esplicito in preview landscape; mai in portrait) | `left`/`center` esplicito > override profilo Orizzontale (concreto vince, `null`/assente = segue il flat) > flat `sd.logoAlign` > default di formato (landscape `left`, poster `center`) — i portrait sono sempre centrati, nessun globale li sposta mai; in portrait l'opzione Sinistra è un no-op dimostrato (disabilitata in UI) |
| `ac` | `accentColor` SOLO se manuale (`isManualAccent`: diverso da `autoAccentColor` auto-rilevato via `useRootColors`, come il server) — mai l'auto, mai nel mapping salvato | `qAc` — override colore accent (vince su tutto: badge colored, blur tint, scrim) |
| `act` | `accentColorTop` (colore del solo badge superiore): emesso solo se valorizzato, hex o `auto` | `act=` > `accentColorTop` salvato (flat/landscape). Hex = override del badge in alto; `auto` o assente = segue il colore inferiore effettivo (`ac` manuale o automatico). `auto` neutralizza un hex salvato. In allowlist e cache key |
| `accentmeta` | — (solo diagnostica read-only) | `accentmeta=1` serve il JSON dell'accent effettivo (sidecar display-sync del picker). La route lo rimuove PRIMA della chiave canonica (stessa key dell'immagine, nessun render aggiuntivo) e il branch è no-store (`route.ts`, `effective-accent.ts`). Mai emesso dall'editor nella preview normale |
| `badgePreset`/`prv`/`pt`/`bp`/`bpf`/`bpt` | — (rimossi: custom Badge Lab ritirato) | Parametri ritirati, inerti: non entrano in allowlist/cache key (`POSTER_CACHE_ALLOWLIST`), l'hardening li cancella e la route li ignora — vecchi URL e binding salvati (`mapping.badgePresetId`/`badgePresetRev`/`badgePresets`/`badgePresetFollows`, `ServerDefaults.badgePresets`, token `config`) collassano sul render nativo senza cambiare un pixel né bustare la cache. I campi persistiti restano validati e archiviati verbatim (mai cancellati dallo storage), ma non influenzano più chiavi o byte. |
| `rw` | — (ritirato/inerte) | Nessun consumer lo legge: l'hardening lo cancella esplicitamente (`params.delete("rw")`, `poster-params-hardening.ts`), quindi non entra in allowlist, cache key né render. Presente solo per compatibilità con vecchie URL |
| `live` | mai dallo stato editor (solo template "Segui il mio spazio": `followSpace` in `buildUrlPattern`, o `live: true` esplicito nel builder) | `live=1` — politica di rivalidazione (non forza il render): header `public, no-cache, max-age=0, must-revalidate` senza SWR su 200 e 304 + mai immutable; i parametri assenti seguono lo spazio (`badges`/`ranking`/`be` compresi, vedi sotto) |
| `tvdb_key` | mai dal client (solo gallery/ordinamenti manuali; Stremio usa il fallback d'istanza) | chiave TVDB per gallery artwork, episodi e ordinamenti. Il poster automatico **non** fa più rescue TVDB: senza clean TMDB usa il fallback in lingua e non sovrappone il logo in portrait. La selezione TVDB resta manuale (`poster=`/mapping) e viene renderizzata come qualsiasi artwork esplicito. La chiave non entra mai nella cache key (segreto); nessun flag `tvdb=1` |
| `theme` | contesto effimero lista di origine (`seasonalTheme` in `PosterState`, da `navigateToPoster(item, src, listName, seasonalKeywords)` — le keyword custom utente estendono lo stesso match nomi-lista; Stremio dal nome catalogo effettivo via `resolveCatalogSeasonalTheme` in `catalog-handler.ts`) sotto la scelta per-titolo editor (`seasonalThemeChoice` in `PosterState`, selettore nella pagina Layout dell'editor (`edit-view/LayoutTool.tsx`) → `mapping.seasonalTheme`, vince sul contesto via `resolveEffectiveSeasonalTheme`) | SOLO query `theme=<tema canonico>` (`halloween`/`christmas`, nient'altro è valido; Natale riconosciuto in tutte le lingue UI + keyword custom bounded per spazio — vedi leaf `seasonal-theme.ts`; nomi misti → `halloween`) su entrambi i canvas (`resolveSeasonalTheme` in `poster-config.ts` + override mapping via `resolveEffectiveSeasonalTheme` (non-preview: scelta esplicita vince, `none` sopprime, assente = Automatica segue la lista; preview effettiva autorizzata: vince il `theme=` staged e il mapping salvato è ignorato — mai resurrect); con valori invalidi/assenti = unframed, stessa chiave dell'assenza). Catena mapping SOLO per-titolo (`mapping.seasonalTheme` flat condiviso, mai config/defaults; nessun profilo landscape). In allowlist cache key + `stremio-poster-params.ts` (esplicito anche in compact, mai in `dv`); il catalogo aggiunge `:th<tema>` alla chiave. Nel service il tema prende il posto di `posterLayout`/`posterLayoutOthers`: `composeScenePoster` dipinge la scena `halloween` (Dolcetti) o `christmas` (Pacco) di `scene-layout.ts` (arte fissa in `seasonal-scene-art.ts`), quindi stili, posizioni e blur non si applicano e gli interruttori dei contenuti sì, come per i layout scena. Solo il banner pulito (shape=landscape + hideLogo) resta senza tema; il `/meta` generico senza `theme=` resta byte-identico (il `theme=` esplicito vale solo come contesto effimero lista/test Stremio, su entrambi i canvas, con `:th<tema>` in chiave cache meta) |

> Retired: custom Badge Lab (libreria preset per family, editor `/lab/badges`,
> pagina `/presets`, API `/api/presets/*`, binding `badgePreset`/`prv`/`bp`/`bpf`/`bpt`
> e campi persistiti `badgePresetId`/`badgePresetRev`/`badgePresets`/`badgePresetFollows`).
> Rimosso su approvazione esplicita: i preset custom/house non rendono piu' e non
> alterano chiavi/cache; i badge nativi delle 9 famiglie restano invariati e i preset
> visivi generali (ready/personali, `PresetsPanel`) non sono toccati. I campi persistiti
> restano validati e archiviati verbatim (mai cancellati dallo storage) ma sono inerti
> al render. Dettagli e file coinvolti nel report di rimozione; la cronologia resta in git.
>
> Fonte ranking Top 20 (nessun parametro URL dedicato): la selezione
> (`rankingSourceMovie`/`rankingSourceSeries`, `""` = JustWatch) vive nei
> server defaults / config token e si risolve server-side da `u=`/`config=`
> come gli altri default — mai nelle query dei poster (le chiavi restano
> server-side). Con fonte custom il rank alimenta il canale `trendRank`
> (label Film/Serie, niente label JustWatch/anime); fuori Top 20 o in errore
> nessun badge. La preview ricarica via nonce post-save (`rankSourceNonce` in
> `usePosterPreview`, risposte preview no-store), mai con URL diverse: client
> e Stremio vedono lo stesso render.

> URL Stremio (cataloghi/meta): `buildStremioPosterUrl()` emette gli stessi parametri ma dal **mapping salvato con fallback ai default** (`mapping?.X ?? defaults.X`) per `badges`/`ranking`/`bs`/`rs`/`be`/`extra`/toggle/enum — emissione sempre esplicita. Il tuning numerico ad alta cardinalità omesso senza `config` (`compactTuning`) sono **25 numerici** in `tuningSignature` (`stremio-poster-params.ts`): `gradHeight`/`blur`/`tint`/`bf`/`bd`, `ts`/`tsh`, i 15 scale/offset di gruppo `tscale`/`tox`/`toy`/`gscale`/`gox`/`goy`/`qscale`/`qox`/`qoy`/`sepscale`/`sepox`/`sepoy`/`netscale`/`nox`/`noy` e i 3 logo `scale`/`ox`/`oy` — **28** quando il tuning extra `exscale`/`exox`/`exoy` è esplicito (i tre valori sono appesi in coda solo in quel caso, così la firma storica resta byte-identica). Il server li risolve da mapping > defaults dello spazio (stesso render, chiave convergente). `extra` è emesso solo per customBadge **non** rank-key (`isRankKey`): le rank-key viaggiano via rank live + fallback `mapping.badgeRank`/`trendRank`/`animeRank` su fetch fallito (mai su miss genuina: un titolo uscito dalla chart non resuscita il rank stantio), altrimenti `queryExtra` duplicherebbe il badge (vince sul calcolato).
>
> Template AIO/Custom (sempre "segue il mio spazio": `followSpace: true` in `pictorium-context/url-patterns.ts`; il ramo senza `followSpace` di `buildUrlPattern` resta per i link fissi già installati e i test): omette TUTTI i visuali (toggle, stili, tuning, lingua, shape fisso) ed emette solo `u` + `live=1` + `rv` (+ chiavi per policy, + `shape={shape}` nella variante Nuvio). Il server risolve gli assenti da query > mapping > config > spazio > default; con `live=1` anche `badges`/`ranking`/`be` assenti seguono lo spazio (fuori dal live, l'assenza resta default ON come prima). Header live su 200 e 304, ETag + 304 conservati, cache interna riusata.
>
> Validatori e policy HTTP (audit freschezza): l'ETag è l'hash SHA-256 del buffer finale effettivo (rank live, rating, qualità, premi e ogni dipendenza dinamica cambiano i byte → cambia l'ETag; suffisso `:cr` per i custom rating). Il confronto condizionale usa sempre l'ETag della rappresentazione richiesta (canonico/variante/AVIF, mai incrociati). Copia fresca + ETag uguale → 304 senza rendering; copia scaduta + condizionale (o `live=1`) → rivalidazione completa e 304 solo a contenuto invariato, mai 304 sulla copia scaduta; solo le non-condizionali fuori dal live conservano lo SWR. Niente immutable annuale nemmeno con mapping+rv+mv (i dati live non sono coperti dal versionamento): header finiti (24h mappati con SWR, ~6h dinamici, 120s effimeri anche mappati, no-cache sul live). Un TTL esplicito memorizzato (effimero) restringe sempre la policy, mai allargarla.

> Hardening anti cache-busting (v1.23.0, `poster-params-hardening.ts`, `PICTORIUM_POSTER_PARAMS=presets`, auto-on su `HOSTED_BY=elfhosted`/`MULTI_USER=1`; la vecchia `PUBLIC_INSTANCE` è stata rimossa e non è più letta — se presente viene ignorata): cache key con allowlist rigida (`POSTER_CACHE_ALLOWLIST`, junk `?x=` collassa, repeat deduplicati al primo valore); non-preview con presets → numerici quantizzati (step 5/10/5px), `ac` solo palette `GENRE_FALLBACK`, `extra`/`label` solo da mapping curato (canonicalizzati, mai free-text), override `poster`/`logo`/`backdrop` ignorati su hosting condiviso anonimo. Preview (`preview=1`) live per spazi utente e sessioni sbloccate; sull'hosting condiviso le preview anonime sono declassate a normale (auto-on, override `PICTORIUM_PREVIEW_AUTH=1/0`). Valori salvati mai toccati.

> Formato Stremio: se il default globale è `landscape`, cataloghi e meta Pictorium emettono `posterShape: landscape` e un URL `shape=landscape` anche per i mapping salvati `poster`. Con default `poster`, il formato per-titolo continua a prevalere. Il mapping salvato non viene modificato.
>
> Demo samples (solo preview default Impostazioni, `demo-samples.ts`): `buildDefaultsPreviewUrl` emette sempre `demosamples=1`; la route lo accetta solo con preview effettiva post-downgrade (`preview=1` + flag `1`, fail-closed; declassata → flag rimosso dalla chiave). Dataset sintetico fisso, zero fetch/chiavi: rank 11, tier `4K` (passa sempre `qmin`), network Netflix (SVG già bundlato, fallback nel service DOPO i candidati reali in ordine invariato), voti per le sole fonti `rsrc` richieste con merge gap-only (reali intatti, media regola imdb+tmdb), genere/anno fallback solo se assenti (date passate fisse), etichetta età fallback solo quando il titolo non ne ha una reale (nessuna certification per il paese), formati A/V: la SELEZIONE ABILITATA (`formats` della preview, `none` = nessun marchio; lista ristretta = esattamente quella; nessuna restrizione = `KNOWN_VIDEO_FORMATS`) unita alle spec reali del titolo, così anche una spec parziale (es. solo DV) mostra gli altri marchi abilitati. Il gate è la selezione: un marchio disabilitato non viene mai resuscitato, nemmeno se la spec reale lo contiene, e il renderer unico continua a fare la sua precedenza (HDR10+ sostituisce HDR, DV+Atmos fusi in un solo lockup), quindi il campione non forza mai doppioni esclusivi. La certification reale non viene mai sostituita. I toggle/stili restano l'unico gate di rendering (`ranking=0` → niente rank, `formats=none` invariato, `age=0` → niente pill età, niente premi/upcoming/Top250/Coming Soon campionati, salvo `presample=1`); `queryExtra` segue l'API reale. **`presample=1`** (famiglia preview `pre`: wizard "Crea il tuo preset" sulla domanda pre-digitale e scheda Effetto pre-digitale in Impostazioni · Badge, solo con `pre=1`): con `demosamples=1` + preview effettiva (film o serie: è solo un campione), la route forza `preReleaseDetected` (fase "Prossimamente", `preInTheaters=false`) così velo, grigio e nastro si vedono sul titolo di esempio; altrimenti rimosso dalla chiave, mai nelle richieste reali. In chiave cache via allowlist (campione/genuino separati); le preview non si scrivono mai. Mai in `buildPreviewUrl` editor né negli URL Stremio. UI: avviso `ui.defaultsPreviewSamplesNotice`.
>
> Eccezione (miniature dei preset, `sample=neutral`): il campione neutro e `demosamples` restano anche su preview declassata o senza credenziali, con chiave cache propria e hardening normale, così una miniatura non diventa mai il poster vero del titolo demo. `sample=title` resta legato alla preview effettiva.

## Trascinamento diretto dei badge (solo editor)

Nessun parametro nuovo, nessun secondo renderer. Nelle Impostazioni globali la
preview è il palco (`PosterBadgeDragLayer`, modalità `stage`): si tocca una parte
per aprire la sua pagina (`POSTER_PAGES[].family`) e si sposta/ridimensiona solo
la parte della pagina aperta; sotto i 5 px è un tocco. Un pulsante apre l'editor
ingrandito (badge singoli, griglia, cornici). Le maniglie sono
i box FINALI riportati dal renderer via `debug=1&netgeo=1` (blocco `badges`, gli
stessi numeri del poster mostrato). Il blocco riporta il layout del POSTER INTERO
(`layout`: `ranked` = classifica effettivamente dipinta, `fallback` = senza
classifica) e i box di OGNI elemento realmente composto in Standard, Fresh e
Card (badge top rank/extra, numerale Fresh/Card, blocco meta/genere, qualità,
separati, logo network, logo titolo). Dentro l'editor ingrandito il click sul poster non chiude mai il dialogo (nessun
gesto perso): chiudono il controllo esplicito, Escape e il backdrop del Modal
condiviso (focus trap e ripristino invariati). Il toggle `previewBadgeDrag` vive
SOLO qui e governa esclusivamente il trascinamento col puntatore: è **opt-out**
(assente = spostamento ATTIVO, `"0"` = spento), perché un puntatore inerte al
primo avvio è indistinguibile da una funzione rotta; spento, la selezione e il
resize agli angoli restano disponibili, mentre il corpo non si muove.

**Editor per-titolo (stesso overlay, adattatore diverso).** Anche il titolo
APERTO nell'editor si modifica toccando il poster (`edit-view/PosterTouch.tsx`)
o col pulsante "Modifica poster" accanto all'anteprima: lo STESSO
`PosterBadgeDragLayer` lavora sull'anteprima dell'editor, non a schermo intero, con l'adattatore per-titolo
(`usePerTitleBadgeGeometry`) iniettato al posto di
`useShapeBadgeGeometryDefaults`. Nessuna seconda implementazione del drag,
nessun secondo renderer: cambia solo CHI riceve le scritture. Semantica
stretta:

- ogni gesto (move/resize/multi-select/guide/snap/contenimento/reset/rejoin)
  scrive SOLO lo stato live del titolo e della forma in editing, cioè gli
  stessi valori degli slider dell'editor e del payload di salvataggio: i
  controlli numerici non possono desincronizzarsi e la preview WYSIWYG emette
  `qox`/`bit`/… aggiornati;
- nessun default globale, nessun profilo dell'altra forma, nessuna baseline di
  preset e nessuna scrittura su mapping vengono toccati: la persistenza resta
  il SOLO pulsante Salva esistente (con i suoi guard e il suo payload,
  flat o profilo `landscape`, `bit` incluso). Chiudere la superficie non
  salva e non scarta: la bozza è lo stato live dell'editor, e uscire dal
  titolo segue le regole di uscita esistenti;
- "Testa URL Stremio" continua a risolvere `/meta` dal mapping SALVATO: finché
  non si salva mostra il poster salvato, non la bozza;
- riferimento di reset = gli stessi valori dei Reset per-titolo delle
  pagine dell'editor (default globale effettivo della forma corrente, `land ?? flat`
  — inclusi fallback stile separati e proiezione follow del network). Mai lo
  snapshot del preset applicato, che è un concetto della sessione Impostazioni;
  stessa gerarchia del resto: il reset di gruppo scarta anche le correzioni
  per-item possedute dalla famiglia, il rejoin elimina solo quelle;
- nessun travaso tra titoli: la superficie è chiave `titolo:forma`, si chiude
  al cambio titolo, l'adattatore rifiuta ogni scrittura dopo
  l'unmount/cambio identità, e riaprire un titolo senza aver salvato riparte
  dai valori salvati (le bozze non sono persistite).

**Livello del target (GROUP vs ITEM).** La toolbar dell'editor espone due
pulsanti etichettati (Gruppi / Badge singoli) e UNA sola delle due famiglie di
maniglie è disegnata e hit-testabile per volta: le maniglie di gruppo e quelle
per-item non si sovrappongono mai, quindi un gruppo il cui box è quasi tutto
coperto dai singoli badge resta sempre raggiungibile. Il cambio livello svuota
la selezione (spazi di target diversi).

**Selezione multipla (stile Windows).** Click semplice = seleziona un target;
Ctrl/Cmd-click = aggiunge o toglie; trascinamento sul fondo vuoto del poster =
marquee che seleziona tutti i target del livello attivo toccati (Ctrl/Cmd
estende la selezione corrente); click sul fondo vuoto senza trascinamento =
svuota. Trascinare uno qualsiasi dei target selezionati muove TUTTA la
selezione con un unico delta condiviso, clampato a TUTTI i box selezionati
(intersezione dei limiti di ciascuno: nessun membro esce dalla cornice) e
snappato dal box UNIONE; il doppio click ripristina la selezione corrente. La
selezione è normalizzata: un item il cui gruppo è selezionato viene scartato,
quindi padre+figli non possono mai traslare due volte (e i due livelli sono
comunque esclusivi). Le scritture multiple sono ATOMICHE: una sola scrittura di
stato per gesto (`applyFamilyMoves` / `applyItemMoves`), così il batching di
React non può tenere solo l'ultimo membro.

Il trascinamento scrive gli offset X/Y esistenti
(`tox`/`toy`, `exox`/`exoy`, `gox`/`goy`, `qox`/`qoy`, `sepox`/`sepoy`,
`nox`/`noy`, logo titolo `ox`/`oy`): resta sincronizzato in entrambe le
direzioni con gli slider Trasforma. Il compositor Card applica gli stessi
offset e scale (geometria fissa solo a valori neutri), quindi badge e logo
sono spostabili anche su Fresh e Card senza cambiare la resa di default.
**Resize** (solo editor): selezionato un elemento, i quattro angoli sono
maniglie di ridimensionamento che preservano l'aspetto (rapporto della distanza
del puntatore dal centro del box, in px canvas: stessa richiesta a ogni zoom).
Scrivono la STESSA scala dei rispettivi slider Trasforma (`tbs`/`exs`/`gbs`/
`qbs`/`sepscale`/`nls`/logo `scale`), nello stesso layer della forma (flat
portrait, profilo landscape), quindi slider e maniglie restano allineati. La
scala proposta è clampata al contratto server 10..200 (logo: cap UI del layout
attivo, Standard 100 / Fresh 200). In CRESCITA è limitata anche dal riquadro che
i box riportati mostrano: un elemento che già sborda può solo rimpicciolire, uno
a larghezza piena (barra genere) non ha spazio di crescita, un elemento che ci
sta si ferma quando il box previsto tocca il bordo. Il contenimento di
POSIZIONE non è promesso dal resize (il renderer scala attorno al proprio
anchor, gli offset restano margini). `pointercancel` non scrive nulla; le
frecce sulla maniglia d'angolo cambiano la scala di 1 (Shift: 10) con lo stesso
clamp. Per il logo in auto (scala `null`) la baseline del primo resize è
derivata dal box riportato (larghezza resa), mai un 100 inventato; i cap del
renderer restano validi.
Lo slot superiore segue il layout effettivamente dipinto: il profilo fallback
(`extra`) è completo (scala + X + Y) e il primo drag lo materializza; con
`exscale`/`exox`/`exoy` assenti resta il fallback legacy per-asse sul tuning
classifica. Doppio click su una maniglia = reset del SOLO elemento (posizione
E scala) ai default canonici del profilo attivo: in portrait i costanti
esistenti (rank/genere 100/0/0, qualità 100 + offset di forma, separati
scala di stile + 0/0, network 100/0/0, logo auto + 0/0, extra null = follow),
in landscape la cancellazione delle chiavi di profilo (eredita i flat, stesso
contratto dei Reset esistenti). Il top slot si resetta solo nel layout che lo
mostra; le altre famiglie non vengono toccate. Il doppio click non committa il
drag concorrente. Le guide di allineamento (centro poster, bordi/centri degli
altri badge, snap a ~6px schermo) e la preview ingrandita sono solo overlay
dell'editor: mai renderizzate nel poster.

**Riunisci al gruppo (recupero esplicito, NON un reset).** Accanto ai Reset
(preset-aware: con un preset applicato ripristinano lo snapshot immutabile,
anche le correzioni per-item che conteneva al momento dell'apply) esistono due
affordance distinte: `Riunisci` sulla riga numerica di un singolo badge e
`Riunisci al gruppo` sulla card Qualità del tab Trasforma, più il pulsante
della toolbar di selezione dell'editor ingrandito. Rimuovono SOLO le correzioni
`quality:*`/`rating:*` possedute dal target, sempre: mai lo snapshot applicato,
mai la posizione/scala del gruppo (`qscale`/`qox`/`qoy`) né le altre famiglie.
Il rejoin di gruppo lavora sulla mappa STORATA, quindi elimina anche le identità
non dipinte (formato soppresso da hdr10plus, combo fuso, pill età assente) e non
dipende da una geometria fresca o dalle righe elencate. Scrive solo la bozza
(singolo Save per persistere: flat `null` / profilo landscape `null` ESPLICITO,
non una chiave cancellata, altrimenti erediterebbe le correzioni portrait); una
mappa già pulita non scrive nulla (nessun dirty/conflict fittizio) e lo stato
`pending` dell'overlay viene azzerato, così la maniglia non continua a disegnare
il delta rimosso.

**Contenimento nel riquadro (solo drag).** Il delta proposto viene limitato
contro il box riportato dal renderer e il canvas, su entrambi gli assi e in ogni
layout/zoom (Standard, Fresh, Card, portrait e landscape; badge e logo titolo),
PRIMA di disegnare la maniglia e PRIMA di scrivere gli offset: overlay e valori
salvati sono lo stesso movimento (`resolveBadgeDragDelta` →
`containBadgeDragDelta`). Lo snap gira prima del contenimento: un aggancio che
spingerebbe oltre il bordo non viene onorato e la guida dell'asse accorciato non
viene mostrata. Gli assi bloccati (`fixedX`: X ignorata dal renderer) restano
non toccati. Delta interi, arrotondati verso l'interno quando accorciati, così
l'offset intero salvato non può cadere mezzo pixel fuori.

Garanzia effettiva e limiti dichiarati:

- bounds = i box riportati in `badges`: corpo visibile per le famiglie ancorate
  per corpo (`genre`, `rank`, `extra`), intera bitmap composta per i layer
  bitmap (`quality`, `separate`, `network`) e per il logo titolo. Per le
  famiglie "corpo" il bleed d'ombra trasparente può quindi restare tagliato dal
  bordo mentre il corpo visibile è dentro; per le altre il box include già il
  padding della bitmap (contenimento conservativo).
- box fuori riquadro all'inizio (offset salvati o badge più grande del
  canvas): il drag non peggiora la situazione e non fa salti — nessun
  riallineamento coatto al bordo. Il contenimento pieno si raggiunge muovendo
  verso l'interno; non viene inventato un contenimento impossibile.
- elemento più largo/alto del canvas: contenimento pieno impossibile; il clamp
  lo tiene comunque a copertura del riquadro (nessun vuoto sull'asse).
- gli slider Trasforma NON condividono questo limite: restano sul contratto
  esistente (escursione piena per asse, nessun contenimento promesso, vedi
  `badge-offset-ranges.ts`), condivisi con l'editor per-titolo e gli edit
  numerici. Il limite è del solo trascinamento diretto.
- geometria non ancora disponibile (`badges` assente): nessun bound applicato e
  nessuna maniglia, come prima.
- asse bloccato (`fixedX`, es. barra genere full-width): il delta finale è **0**
  su quell'asse (`resolveBadgeDragDelta`), overlay e commit compresi. Prima il
  drag orizzontale scriveva comunque `gox` (offset mai applicato dal renderer,
  invisibile ora ma riapplicato se lo stile smettesse di essere ancorato):
  niente stato fantasma, nessun nuovo parametro.

### Regola di ancoraggio: gli offset sono margini, non geometria assoluta

Nessun nuovo modello di posizionamento: ogni famiglia è composta dal renderer
unico a partire dal PROPRIO anchor automatico (margine/griglia di formato), e
gli offset esistenti (`tox`/`toy`, `exox`/`exoy`, `gox`/`goy`, `qox`/`qoy`,
`sepox`/`sepoy`, `nox`/`noy`, logo `ox`/`oy`) sono **delta di margine**
applicati DOPO quell'anchor. Il drag globale scrive gli stessi valori dei
controlli Trasforma, quindi il margine resta relativo: a parità di offset il
badge mantiene la stessa distanza dall'anchor anche quando la sua dimensione
cambia (es. qualità ancorata a destra: `left = CW − pad − w + qox`, il bordo
destro non si muove scalando). Precedenza invariata (query > mapping per-titolo
> token > default): una correzione per-titolo resta per-titolo, il drag della
preview default non scrive mai geometria per-titolo (`poster-config.ts`).
Anchors di riferimento: rank/extra centrati in alto (o angolo per
`corner`/`number`, nastro ancorato e NON trascinabile — nessun box riportato),
qualità in alto a destra, network secondo `networkLogoPosition` (e
`networkLogoFollowTitle` resta invariato: il network segue il titolo, mai il
contrario), genere/metadati al centro o a destra in landscape, separati
ancorati al fondo del box qualità, logo titolo in basso-centro (o
`logoAlign=left`).

### Logo titolo: area massima, aspetto e anchor

`computeLogoBox` (`logo-layout.ts`) fa un contain-fit dentro l'area massima del
formato (portrait: altezza 25% + larghezza canvas; landscape: 40% × 24%) con
rapporto d'aspetto della sorgente preservato (+/−1px di arrotondamento) e mai
un box più piccolo del fit massimo; `computeLogoLayout` lo ancora in
basso-centro, quindi **il bordo inferiore e il centro sono identici per ogni
logo** (wordmark largo, quadrato, verticale) a parità di scala: la scala cambia
solo la dimensione, `ox`/`oy` sono margini dall'anchor e non spostano il fit.
Coperto da test dedicati in `src/__tests__/rendering/logo-layout.test.ts`
(wide/square/tall/extreme, 25/50/100%, entrambi i formati). Fresh e Card hanno
gli slot propri già documentati (stessa regola, costanti diverse).

Padding trasparente: il layout Standard/Fresh misura la **bitmap** (nessun trim
inchiostro), il compositor Card fa trim dell'inchiostro (P14). La differenza è
nota e volutamente invariata: un trim anche in Standard/Fresh cambierebbe la
resa di ogni logo con padding ed è una modifica visiva esplicita (snapshot +
`RENDER_VERSION`), non un effetto collaterale di questa regola.

### Geometria per layout whole-poster (`fbg`)

I due layout whole-poster — `ranked` (numero classifica in alto) e `fallback`
(badge extra / nessuna classifica) — hanno geometria SEPARATA: spostare o
ridimensionare un badge in un layout non muove mai l'altro.

- Slot superiore: già separato (`tbs/tox/toy` vs `exscale/exox/exoy`).
- Famiglie condivise (genere, qualità, separati, network, logo titolo): il
  layout `ranked` usa i flat esistenti; il layout `fallback` può avere un
  profilo COMPLETO (scala + X + Y) per famiglia nel parametro unico `fbg`
  (`fallbackGeometry` nei defaults/config token/landscape), forma canonica
  `g:s,x,y;q:...;s:...;n:...;l:...` (`s` = intero oppure `a` = scala
  automatica). Parser/serializer/`applyLayoutGeometry` in
  `src/lib/fallback-geometry.ts`.
- Regola di eredità: famiglia assente in `fbg` = il fallback eredita l'INTERA
  terna del ranked (nessuna eredità per asse); presente = terna completa, il
  primo drag/resize la materializza congelando i valori effettivi (nessun
  salto). Senza `fbg` ogni URL/render/cache key è byte-identico a prima.
- Punto unico server: `poster-service.ts` decide il layout dipinto
  (`resolvePosterGeometryLayout`) subito dopo `isFresh`/`isCard` e rimappa le
  geometrie prima di logo layout, placement e report; il report geometria
  riusa lo stesso layout (render e report non possono divergere).
- Il profilo salvato salta le famiglie personalizzate dal titolo (un valore flat diverso dal globale): la geometria per-titolo vince. Un `fbg=` in query e' verbatim (lo filtrano gli URL builder, preview e Stremio). `a` (scala auto) vale solo per il logo; le altre scale restano 10..200.
- Precedenza: query `fbg` > config token > defaults effettivi della forma.
  Solo globale: la geometria per-titolo resta condivisa dai due layout.
  Landscape ha il proprio profilo e non eredita mai quello portrait.
- Anonimo keyless: `fbg` viene scartato (come `bit`); con titolo senza
  mapping i numerici sono quantizzati (scala 10, offset 5).
- Editor: drag, resize e doppio click scrivono nel layout DIPINTO
  (`useShapeBadgeGeometryDefaults(shape, layout)`); il reset in fallback
  scrive i valori canonici esplicitamente in `fbg` (cancellare la voce
  farebbe ereditare gli offset del ranked).

**Limiti dichiarati (ancora condivisi tra i due layout):** correzioni per-item
(`bit`), ancoraggi, cornici, geometria per-titolo, preset (non salvano `fbg`)
e gli slider dei valori precisi, che scrivono solo il layout ranked.

## Bordo poster

| Parametro | Client (`EditView.tsx`) | Server (`route.ts`) |
|---|---|---|
| Bordo | `3px solid rgba(255,255,255,0.80)` | Rimosso (solo client) |
| Overlay | `absolute inset-0 pointer-events-none` (sopra ogni contenuto) | — |

## Logo clean poster

| Parametro | Client | Server |
|---|---|---|
| Dimensione logo | `computeLogoOffsetBounds()` usa `computeLogoBox()` | `computeLogoLayout()` usa `computeLogoBox()` |
| Scala | `logoScale` come percentuale della larghezza poster, max larghezza poster. Limiti UI (c1): per-titolo Fresh 10..200 (`FRESH_TITLE_LOGO_MAX_SCALE`), per-titolo Standard 10..200 (`STANDARD_TITLE_LOGO_MAX_SCALE`; oltre 100 il box a scala 100 con i cap di formato cresce di `s/100` fino al canvas, in `computeLogoBox`; l'auto Standard non supera 75, quindi >100 solo su scelta esplicita), default globali/di formato 10..200; server clamp 10..200 ovunque (`poster-config.ts`), validazione mapping 10..200 (`validation.ts`), query hardening invariato (step 10 in presets, preview sempre esente) | Stessa logica |
| Scala auto | `logoDefaultScale` (logo-selection.ts) | `defScale` in poster-service.ts + `defaultLogoScale` in poster-auto-fit.ts (stessa formula, Golden Rule) — curva `round(37.5 × aspect^(2/3))` cap 75 (2:1 → 60, 2.5:1 → 69, 3:1+ al cap; quadrati invariati a 38). ECCEZIONE Fresh EFFETTIVO (task8a+c1): scala auto/null con Fresh effettivo (layout fresh E (scope `all` O numerale valido 1..100 mostrato, già `rankingEnabled`-gated) — mai layout selezionato da solo, mai appartenenza catalogo) = 100 (`FRESH_TITLE_LOGO_DEFAULT_SCALE`, via `logoEffectiveAutoScale` + sentinel auto `scale=0`/null, mai 100 baked) — espliciti (anche 75/100/150/200) e fallback Standard (fresh+ranked senza rank valido, rank ignoto/pending, ranking spento) restano sulla curva |
| Cap altezza | Solo canvas poster (`posterH`) | Solo canvas poster (`STD_H`) |
| Cap portrait | `maxHeightPct: PORTRAIT_LOGO_MAX_HEIGHT_PCT (25)` — solo altezza, larghezza libera | Stesso cap (via `computeLogoLayout` in portrait; `poster-fit-score` usa gli stessi override) |
| Sorgente logo | — | `fetchLogoImg`: raster a `w500` al primo tentativo (single fetch, niente `original`/`w780` — `w780` non è una taglia logo documentata); SVG vettoriali a `original` (semantica vettoriale), URL assoluti invariati. Cap anti-OOM 10MB, abort/timeout/404 rilanciano senza retry. Poster/backdrop restano `w500` |
| Margine inferiore | `bottomMarginPct: 12` con badge genere, `10` storico senza (mirror in `context.tsx` per i bound slider) | `bottomMarginPct: hasGenreBadge ? 12 : undefined` (default 10) — solleva il logo sopra il badge basso |
| Calibrazione Y portrait | `topOffset: PORTRAIT_LOGO_TOP_OFFSET (10)` — logo 10px più in basso (mirror in `context.tsx` per i bound slider, `poster-fit-score.ts` per l'auto-fit; landscape escluso: non baked-in) | Stesso offset (ramo portrait, già solo-portrait) |
| Calibrazione invisibile landscape | slider sempre a 0 (nessun default visibile) | `LANDSCAPE_LOGO_SHIFT_X/Y (+10/-10)` sommati in `poster-service.ts` agli offset risolti (`ox`/`oy` > mapping > default globali), come `PORTRAIT_LOGO_TOP_OFFSET` in portrait |
| Logo manuale su portrait non-clean | ammesso: tiles sempre abilitate, preview emette `logo` anche non-clean, mapping/route lo persistono e rendono | default nessun auto (auto solo da clean o landscape); `logoDisabled` sempre onorato; `?logo=` esplicita vince |

## Base portrait senza poster clean

Solo portrait, ramo automatico (nessun `poster=` di query e nessun mapping): se
TMDB non espone poster clean (`iso_639_1 === null`) ma ha almeno un backdrop e un
logo, la base del canvas 2:3 è il cover-crop del **primo backdrop clean** (in
mancanza, il primo backdrop in qualsiasi lingua) via `cropBackdropToPortrait`
(`cropBackdropToPortrait(..., "center")` → crop cover geometricamente
centrato, `sharp` `position: "centre"`: deterministico, nessuna euristica di
salienza/densità che sposti o tagli il soggetto — `entropy` tagliava il bacio
su un backdrop reale, `attention` tagliava i volti su un altro. `attention`
resta il default dell'helper per la rescue B2 — nessun secondo renderer; il
focus è solo un parametro). La base
non ha titolo cotto, quindi vale come clean: il logo resta
composto sopra (`autoPosterClean = true`) e la sfumatura segue il profilo clean.
Senza backdrops la catena in lingua resta intatta (preferita → originale → primo
poster) con logo tolto. Con `disableCleanPosters` ON (scelta esplicita per la
catena in lingua) il ramo nuovo resta spento. Il ramo AUTOMATICO richiede anche
il default globale `portraitBackdropFallback` (default ON, flat/condiviso,
override via config token; nessun per-titolo né profilo di forma): OFF = il ramo
automatico viene saltato del tutto e vale la catena in lingua. Le basi ESPLICITE
— `portraitBackdropPath` salvato nel mapping e il `pbase` live — restano onorate
anche con il toggle OFF (scelta manuale, stesso contratto di
`disableCleanPosters`). Landscape invariato (base =
backdrop 16:9). La chiave dell'analisi pixel è `portrait:backdropcrop:<path>`: i
byte sono un crop, non il poster nominale.

Preview WYSIWYG: quando il client riconosce lo scenario (`previewBaseAuto` in
`context.tsx`: portrait, pool/eligibilità del ramo automatico, base non custom)
non emette `poster=` né gli hint derivati — la base la sceglie il server con lo
stesso ramo automatico che serve Stremio, quindi la preview rende gli stessi
byte del poster finale. Provenienza della scelta: un tile cliccato in griglia
(`posterPickedKey`, l'unico percorso `selectPoster`) vince sempre sulla base
auto, anche ri-selezionando il poster in lingua che l'auto aveva scelto.

Persistenza: al save in base auto il mapping congela `portraitBackdropPath`
(il backdrop usato per il crop: quello già salvato o, per un titolo nuovo, la
stessa scelta del server) e, se l'editor non ha un logo scelto e non l'ha
disattivato, il logo che il renderer compone (stessa selezione condivisa
`selectBestLogo`) — senza, il crop salvato sarebbe un'immagine senza titolo.
Il ramo mapping della route usa quel backdrop con lo stesso
`cropBackdropToPortrait` (fallback al `posterPath` del mapping su ogni errore
di fetch/crop), lo mette in `analysisKey` (`portrait:backdropcrop:`) e nella
cache key; un tile scelto in griglia azzera il campo (base = poster salvato),
landscape e basi custom restano invariati. Riaprendo un mapping con base
congelata la preview torna in base auto (senza `poster=`), quindi preview e
Stremio restano allineati; i mapping salvati prima di questo campo restano sul
poster in lingua (nessuna migrazione in lettura).

Scelta del backdrop (picker in griglia): quando la base viene da un backdrop e
il titolo ne ha almeno uno clean, il pannello Poster mostra i tile 16:9 dei
soli backdrop clean non esclusi (`PortraitBaseBackdropPicker`, stesso
`PosterBtn` di `BackdropOptions`). La scelta è live in preview come `pbase`
(path TMDB, validato: `/abc123.jpg`) e vince sulla base salvata
(`portraitBackdropPath`), così il renderer unico croppa subito il backdrop
scelto; al save è quel path a essere congelato. Ricliccare il tile attivo torna
alla base automatica/salvata. Guardie: nessun picker senza backdrop clean, i
backdrop in lingua e le basi custom non sono offribili né accettati dal setter,
quindi la catena storica (poster in lingua, provenance `posterPickedKey`) resta
intatta; `pbase` è nell'allowlist della chiave, canonicalizzato in
`sanitizePortraitBaseBackdropPath` (valore non-TMDB = assente) e, come gli
altri override immagine, ignorato per gli anonimi sulle pubbliche in presets
mode (la preview WYSIWYG resta esente).

## Layout copertina Fresh (`layout`)

Opt-in grafico (`standard` = resa storica, default; `fresh` = numerale classifica in vetro + colonna meta a posizioni fisse, stesso renderer unico). Parametro `layout` in query; per-titolo nel mapping (flat + profilo `landscape`); nei default globali (flat + profilo Orizzontale) e nel config token. Nessun nuovo campo oltre `posterLayout`/`landscape.posterLayout`.

> **Preset pronto Fresh (galleria Preset, solo ranked):** settimo tile (`FRESH_VISUAL_DEFAULTS` in `default-visual-presets.ts`, fedele all'export readonly `C:\Users\lucaf\Desktop\fresh.json` + `fresh`/`ranked` espliciti su entrambi i formati, età OFF/IT/standard canonica) — portrait `netflix`+nastro/minimal/knockout/grade 35, landscape `number`/`color`/`follow-rank`/grade 50. La galleria `PresetsPanel` lo applica con `withReadyPresetLayoutFresh` (stesso freeze dell'altro formato dello Standard, mai reset d'ingresso Fresh che distruggerebbe le posizioni 0/null esplicite); i 6 esistenti restano Standard, i personali applicano verbatim.

| Aspetto | Regola |
|---|---|
| Precedenza server (`resolvePosterLayout` in `poster-config.ts`) | query `layout` > mapping effettivo per formato (`mapping.landscape` vince sul flat) > config token > default effettivi per formato (`effectiveDefaultsForShape`) > `standard`. Query presente ma invalida/vuota = `standard` esplicito, mai eredita (chiave cache distinta dall'assenza) |
| Editor | selettore per-titolo (`edit-view/LayoutTool.tsx`, mai tocca badge/logo/transform) + default per formato (`LayoutPage`: Verticale = flat, Orizzontale = solo profilo). All'apertura: mapping effettivo > default effettivo di formato (`poster-layout-resolve.ts`, stessa regola del server). Propagazione live dei default solo senza mapping salvato; in landscape il flat non clobbera mai il profilo esplicito (`land ?? flat`). Stash per-titolo al cambio formato (`EditView`): ogni formato ricorda la propria scelta |
| Template senza titolo | layout effettivo del formato di consegna (`land ?? flat` su `defaultPosterShape`). Limite noto Nuvio: `shape={shape}` cuoce un solo valore (quello del formato di consegna) — una coppia divergente (verticale standard / orizzontale fresh) non congela entrambi in un unico parametro; per consegne divergenti servono template fissi per formato o Segui-spazio (live) |
| Cosa non si applica in Fresh | stili badge di numerale/righe meta/provider (le pill/nastri/placche Standard non esistono in Fresh; i valori restano conservati e si riapplicano tornando a Standard). Le DIMENSIONI/POSIZIONI invece si applicano (vedi riga sotto). Restano attivi: pill qualità, nastro Coming Soon, badge extra superiore, sfocatura/ombre/tinta, controlli logo (scala sempre, offset una sola volta sull'anchor Fresh) |
| Scala titolo Fresh (task8a+c1) | default EFFETTIVO 100 (`FRESH_TITLE_LOGO_DEFAULT_SCALE`): auto/null con Fresh EFFETTIVO rende come esplicito 100 (stesso percorso senza cap Standard + title cap fresh ingrandito della stessa %, byte-identici — nessuna doppia scala; il render cap lascia crescere davvero 100→150→200, solo la sicurezza canvas vincola). Espliciti 20/50/75/100/150/200 onorati ovunque (mai sovrascritti); Standard selezionato o fallback Standard (fresh+ranked senza rank valido/ignoto/pending, ranking spento) = curva aspect storica. Limiti UI (correzione utente "margine fino 150/200"): per-titolo Fresh 10..200 (slider + digitato, entrambi i formati), per-titolo Standard 10..100 invariato, default globali/di formato 10..200 (espliciti, servono al default Fresh). Editor: auto con sentinel (preview `scale=0`, save null) — mai 100 baked; rank-arrival/change, ranking on/off, scope ranked↔all e reset/switch layout riallineano i SOLI auto (100 vs aspect) senza toccare gli espliciti; un 100 automatico non diventa mai un 100 esplicito Standard (provenance `logoScaleExplicit`); con Fresh selezionato ma fallback Standard il controllo 200 resta disponibile come preferenza ma non muove lo Standard finché resta auto (solo un adjust esplicito lo cambia). I salvati espliciti (anche 75) non vengono mai clobberati; tornando a Standard gli altri visuali restano intatti |
| Titolo centrato portrait classificato (task8a2) | SOLO portrait Fresh CON rank valido mostrato: titolo centrato (`x = round((CW − w) / 2)`, stessa baseline di fondo `CH − h − titleBottom`, margine basso invariato) con slot proprio (`rankedTitleMaxW = CW − 2 × round(CW × 0.055)`, margini ~5.5%/lato ≈ 28px @500w come la reference; cap altezza 25% CH — i wordmark larghi legano in larghezza, i marchi alti/quadrati restano nella fascia bassa senza mangiare la colonna meta). Cap separato dal `titleMaxW` comune: portrait senza rank, landscape Fresh e Standard restano byte-identici. 100 = base del controllo scala (mai 100% del canvas); 150/200 ingrandiscono i cap della stessa % fino al SOLO limite genuino del canvas (a 150 il titolo tocca già il bordo, il 200 non cresce oltre — ammesso esplicitamente). `ox`/`oy` UNA sola volta sull'anchor centrato; logo mancante/nascosto invariato; nessun nuovo parametro, nessun renderer client separato (la preview usa lo stesso endpoint) |
| Titolo landscape Fresh ridimensionato (task9) | Landscape Fresh CON o SENZA rank (stesso slot, composizione invariata): titolo in basso a DESTRA (`x = CW − w − titleRight`, baseline `CH − h − titleBottom`, `ox`/`oy` UNA sola volta) con slot base = bound storici logo landscape (`landscapeTitleMaxW = round(CW × 0.40)`, `landscapeTitleMaxH = round(CH × 0.24)` — come `LANDSCAPE_LOGO_MAX_*_PCT` in `logo-layout.ts`; prima il 100 cadeva nello slot intero a destra colonna ~0.63 CW senza cap altezza: wordmark 487×162, marchio quadrato 400×400 raw). 100 = base del controllo scala (mai 100% del canvas); 150/200 ingrandiscono TUTTI E DUE i cap della stessa % fino al SOLO limite genuino del canvas (mai cap statico che cancella la scala). Portrait classificato centrato (task8a2), portrait senza rank e Standard byte-identici (slot loro intoccati) |
| Numerale portrait Fresh alzato di 90px (task10) | SOLO portrait Fresh CON rank valido mostrato: l'anchor numerale scende di calibrazione default `FRESH_PORTRAIT_RANK_Y_SHIFT = -90`px canvas logici PRIMA dello `toy` utente (`numeralTop` 120 → 30 @500×750, share CH 0.16 → 0.04; landscape 0, invariato). La colonna meta classificata segue il numerale per catena esistente (`metaTop` dal box trasformato → sale di 90 anch'essa, più i propri `goy` indipendenti); il provider sotto-meta e la banda blur sinistra seguono la nuova inchiostro reale (stessi pixel di banda, solo campionamento spostato). `toy` salvato mai resettato (termine baseline separato: neutro `toy=0` = nuovo default, offset utente invariati relativi). Font/scala invariati (stesso `fontSize`/`capH`, niente refactor tipografico — quello è task11). Senza rank (`all` non classificato, fallback Standard) e Standard = byte-identici (fallback `metaTop` = `numeralTop` storico, mai shiftato) |
| Numerale Fresh alto/stretto (task12 + correzione c2 rank-aware dal 10 in poi) | SOLO Fresh CON rank valido mostrato (entrambi i formati): i glifi del numerale sono condensati anisotropicamente PER FORMA+RANK — SOLO il portrait dal 10 in poi si restringe ancora (`FRESH_NUMERAL_CONDENSE_X_PORTRAIT = 0.42` per rank portrait 10..100 = 70% della larghezza corrente 0.6 per richiesta utente "schiacciamoli ancora, troppo grandi 2 cifre" / "ok proviamo" / "solo verticale landscape va bene", con vincolo finale "si schiacciano solo dal 10 in poi": le cifre singole portrait 1..9 restano al baseline task12 `FRESH_NUMERAL_CONDENSE_X_PORTRAIT_SINGLE = 0.6`, NON si assottigliano; `FRESH_NUMERAL_CONDENSE_X_LANDSCAPE = 0.6` landscape invariato byte-identico per OGNI rank; globale `FRESH_NUMERAL_CONDENSE_X = 0.6` resta default di fallback) DIRETTAMENTE sulla sorgente SVG condivisa (`freshNumeralSvg`, `transform="scale(<cx> 1)"` con origine x pre-compensata `rim/<cx>`, fattore portato dal box `condenseX` scelto da `freshGeometry` per forma+rank DOPO la validazione del rank — mai per rank assente/non-valido, che non disegna nulla) — mask di riempimento, anello del bordo (silhouette unita, nessun seam) e reference condividono gli stessi glifi, mai post-scale del bitmap glassato (la ROI artwork campiona l'inchiostro finale trasformato; `tscale` 10..200 moltiplica una sola volta la geometria stilizzata, `tox`/`toy` una sola volta). `estW` = stima raw × fattore di forma (contratto di misura normalizzato: inchiostro e stima scalano insieme, il tetto reale/stima resta ~1.14 < 1.2). Contratto altezze (da task11, qui portato a regime e BLOCCATO in c2: il fattore restringe solo la larghezza): UNA sola altezza per TUTTI gli rank 1..100 su entrambi i formati — il reference condensato a singola cifra non lega più contro la colonna meta (fit solo guardia che non ingrandisce mai), quindi portrait = share 0.33 CH (@500×750: font 340, capH 248, inchiostro ~0.33 CH come la reference rank-10; baseline top 30 task10 invariata, `metaTop` 300 per catena esistente), landscape = altezza storica invariata (font 296, capH 216 ≈ 0.50 CH, solo più stretto); anche il 100 ci sta condensato (eccezione 3 cifre solo sicurezza canvas). Tracking proporzionale (`-0.03em` × condensazione, nessun seam), inchiostro reale: due cifre portrait W/capH < 0.8 (prima ~1.5 a 0.6, ~1.04 a 0.6 per il 20). Banda blur sinistra segue l'inchiostro CONDENSATO (stessa origine `box.left − rim`, misura reale — si restringe da sola). Senza rank e Standard = byte-identici; in c2 si muovono SOLO i golden portrait classificati dal 10 in poi (i singoli 1..9 tornano byte-identici al pre-c1; re-pinned con contact sheet portrait 1..20 + full 9/10/20 e confronto 10 landscape in temp `task12-c2/`), landscape classificato byte-identico verificato |
| Banda blur sinistra classificata (task8b) | SOLO Fresh CON rank valido mostrato (entrambi i formati): fascia verticale full-height da `x = 0` a `inkRight + 32px` (`FRESH_LEFT_BLUR_FEATHER = 32` in `fresh-layout.ts`), dove `inkRight` è il VERO bordo inchiostro del numerale trasformato (scan alfa `measureNumeralInk`, stessa origine `box.left − rim` del vetro — mai `estW`/`zoneW`; segue X/scala del numerale via `tscale`/`tox`/`toy`). Singolo blur sigma 9 (`FRESH_LEFT_BLUR_SIGMA`, stesso del vetro per coerenza tinta) + loop raw RGBA con alfa smoothstep (opaco a sinistra, esattamente 0 all'ultima colonna, dither Bayer deterministico come `blur.ts` — un solo encode PNG, nessun roundtrip). Composita SOTTO lo shade (lo shade scurisce la banda come l'artwork nitido: luminanza invariata, solo dettaglio ammorbidito), prima del numerale/meta/titolo e del chrome conservato (qualità/nastri/extra intoccati). Numerale fuori canvas = nessuna banda (skip, mai throw/ROI invalide/intero canvas a sorpresa); senza numerale (unranked `all`, fallback Standard) e Standard = byte-identici. Il vetro continua a campionare il `posterBuf` originale (nessun re-campionamento/costo extra). Y full-height per decisione minima esplicita (la reference utente vincola solo la fine orizzontale) |
| Transform effettivi in Fresh (nessun nuovo parametro/URL) | numerale classifica = `tscale`/`tox`/`toy` (tuning classifica effettivo per formato, già risolto a monte): scala+offset plasmano la GEOMETRIA (`freshGeometry`) PRIMA del campionamento artwork del vetro — il layer nasce già trasformato, mai post-resize; nessuna baseline `NUMBER_BADGE_BASE_OFFSET_X` Standard (anchor Fresh proprio: `padX`/`numeralTop`). Colonna meta = `gscale`/`gox`/`goy`: la scala dimensiona i font di colonna, gli offset spostano il blocco; posizionamento indipendente dal numerale ma catena di default automatica (il `metaTop` classificato deriva dal numerale trasformato). Provider = `netscale` NEL bitmap (già scalato dal renderer unico, mai riapplicato: niente doppia scala) + `nox`/`noy` relativi alla baseline sopra/sotto-meta + contratto `follow=false` + coordinate fisse (verbatim, come lo Standard). Logo titolo = `logoScale` NEL bitmap (già dimensionato dal renderer unico) + `ox`/`oy` UNA sola volta sull'anchor Fresh (in basso CENTRATO nel portrait classificato — task8a2 —, in basso a destra nel landscape classificato e in ogni composizione senza rank; l'anchor Standard è scartato coi suoi offset: niente doppio offset). Neutrali (100/0/follow) = baseline storica byte-identica (golden classificati invariati) ECCETTO il titolo portrait classificato task8a2 e la banda blur sinistra classificata task8b (cambi intenzionali); ogni layer è clampato dentro il canvas anche agli estremi (10..200%, ±2000px; oltre-canvas si clippa come i badge Standard, mai throw/ROI invalide) |
| Senza rank in Fresh | assente/disabilitato/non-valido (mai numerale valido 1..100) = niente colonna sinistra: il blocco meta va in basso a destra vicino al logo titolo (a fianco, bordo destro = sinistra logo − 16px, stessa baseline di fondo; senza logo allineato al margine canvas), network SOPRA IL BLOCCO META (centrato sul blocco meta, gap di colonna `round(metaGap*0.8)` — reversione esplicita utente, NON sopra il titolo). Senza righe meta il network ripiega sopra il logo titolo (gap standard `round(6*CH/570)`, centrato sul box titolo); senza logo né meta è ancorato in basso al bordo blocco. Logo titolo invariato (stesso anchor/dimensioni + i suoi offset). Con rank la colonna sinistra resta byte-identica |
| Cache/URL | `layout` in allowlist; assente ≠ `standard` esplicito (l'assenza può ereditare fresh, lo standard esplicito lo sovrascrive — anche in `compactTuning`, mai dentro `dv`). Stremio: `standard` esplicito viaggia sempre quando impostato, l'assenza resta senza parametro (URL legacy invariati) |
| Scope Fresh (`freshScope`: `all`/`ranked`) | `ranked` = default condiviso (correzione utente "metti di default solo rank"): Fresh solo per i titoli con rank VALIDO MOSTRATO (intero 1..100, già `rankingEnabled`-gated — non l'appartenenza al catalogo, non il testo custom, non i flag catalogo; la sola disponibilità dati non scavalca mai `rankingEnabled`); `all` = override esplicito (Fresh per tutti i titoli, anche senza rank). I mapping salvati espliciti restano intatti (`all` salvato = `all`, `ranked` salvato = `ranked`); solo l'assenza legacy segue il nuovo default `ranked` (scelta deliberata utente). Precedenza server (`resolvePosterFreshScope` in `poster-config.ts`): query `freshScope` > mapping effettivo per formato > config token > default effettivi per formato > `ranked` (query presente ma invalida/vuota = `ranked` esplicito fail-closed, mai eredita). Layout EFFETTIVO (`isEffectiveFreshLayout` in `fresh-layout.ts`, stesso helper `isFreshRank` del numerale — nessuna doppia derivazione): Fresh solo se layout fresh E (scope `all` esplicito O rank valido mostrato) — assente/invalido = `ranked`; deciso nel service DOPO la selezione del `topBadge` (rank da queryExtra > computato > Coming Soon; la soppressione network tocca solo l'extra, mai il rank) e PRIMA di ogni ramo soppresso — senza rank valido il percorso è Standard byte-identico (stesse impostazioni), con rank valido è Fresh identico alla modalità all. Né secondo fetch del rank (riusa `finalRank`/`animeRankResult` già risolti), né nuove cache/timeout. Campi: `posterFreshScope` in mapping (flat + `landscape`), default globali (flat + profilo Orizzontale), config token; query `all` esplicita scavalca sempre un ranked ereditato (stesso contratto di `layout=standard`), l'assenza resta assente (nessun campo nuovo negli URL legacy). Editor: tendina visibile SOLO con Fresh selezionato (`PosterFreshScopeSelector`, per-titolo in `BadgeControls` + default per formato in `BadgeDefaultsSection` via `useShapeDefaults`, stash per formato in `EditView`); la preferenza resta anche con Standard (tornando a Fresh si ritrova, mai mutati i rendering control salvati). Template: scope effettivo del formato di consegna (`land ?? flat`), stessa regola del layout — incluso il limite noto Nuvio (`shape={shape}` cuoce un solo scope: consegne divergenti per formato richiedono template fissi o Segui-spazio) |

## Layout "scena" e layout dei titoli fuori classifica (`layoutOthers`)

- `layout` vale per i titoli con rank mostrabile (1..100, Card 1..20); `layoutOthers`
  (`posterLayoutOthers`, default `standard`) per tutti gli altri. Le Card non sono
  ammesse in `layoutOthers`. Scope storico `freshScope=all`: `layout` su ogni titolo.
  Regola unica client/server: `effectivePosterLayout` in `src/lib/poster-layout-resolve.ts`.
- Valori comuni ai due parametri: `standard`, `fresh`, `player`, `museo`, `trittico`,
  `arco`, `manifesto`, `manifesto-light`, `pellicola`, `francobollo`, `strappo`, `vinile`, `albo`. Catena: query > mapping > default del formato > `standard`.
- `museo` disegna la "Prima pagina" di giornale: ha tenuto l'id del layout Museo della 2.0.7
  che ha sostituito, così impostazioni salvate e URL installati passano da soli. Non rinominarlo.
- `albo` è la copertina di un fumetto: a sinistra in alto "PICTORIUM COMICS" con `#N` come
  numero dell'albo (senza classifica: primo voto o anno), il primo voto esplode sull'immagine,
  premio/novità fanno da didascalia e i loghi qualità da fascia in fondo all'immagine. Il logo
  titolo sta su giallo (`inkForPaper`); l'accento manuale non cambia i colori.
- Le dieci "scene" (`src/lib/scene-layout.ts`, adattatore `poster-scene-compose.ts`)
  sono composizioni fisse: valgono solo gli interruttori di contenuto (genere, anno,
  voti, qualità, età, network, logo, badge superiore) e l'accento manuale. Stili,
  posizioni, scale, cornici e sfumature sono ignorati e la UI lo dichiara.
- Fino a 5 voti: quando su una riga diventerebbero troppo piccoli vanno a capo. In Manifesto, Prima pagina, Francobollo, Strappo e Vinile il numero grande è rank > primo voto nella sua scala > anno (`headline`).
  In Manifesto il rank è `#N` su fascia nera, il voto su fascia scura nel colore del poster, con stella (media) o logo della fonte.
  In Arco e Manifesto il numero grande è bianco; il colore del poster resta su anno e cornici (Manifesto: solo sulla fascia).
- Tutte le scene disegnano risoluzione, tutti i formati selezionati ed età come loghi affiancati
  (`SceneInput.logos`): nell'angolo in alto a destra dell'immagine, in Arco su una riga in fondo alla finestra, in Vinile su una riga sotto il logo.
- Prima pagina, Francobollo, Strappo e Albo mettono il logo titolo su carta chiara: `inkForPaper` scurisce le forme
  chiare neutre a contatto col fondo trasparente, poi i colori chiari (oro, giallo) se nell'insieme il loro bordo
  è più sul fondo che su un contorno: decide il logo intero, così una parola non ha mai due inchiostri.
  Restano com'erano i colori scuri o saturi e le lettere dentro un riquadro.
- UI: `PosterLayoutPicker` (Impostazioni > Badge > Layout: due bottoni "con classifica" /
  "di fallback", ognuno scrive il proprio campo; Badge > Aspetto nell'editor del titolo).
- Fuori da Standard il report geometria porta `locked: true`: l'editor non offre maniglie
  né cornici. `prefx` con `g`+`l` ingrigisce tutta la scena.
- `prefx` = effetti (`bgl` o `0`) + lettera di stile facoltativa: `v` nastro di vetro, `f` filo rosso,
  `a` "si accende" (blur e grigio sfumano verso il basso); nessuna lettera = nastro rosso pieno.
  Nelle scene lo stile veste l'etichetta nel punto in cui il layout la mette già (`preLabel`),
  sempre a colori sopra la scena; `a` sfuma l'immagine e non ingrigisce il resto.

## Layout copertina Card (`provider-glass`/`nuvio`/`stremio`, UI P6)

Stessa catena di persistenza del Fresh (query `layout` > mapping effettivo per formato > config token > default effettivi per formato > `standard`; scope `posterFreshScope` condiviso sullo stesso valore salvato), ma gate di eleggibilità separato (`isEffectiveCardLayout`: rank mostrato 1..20, MAI esteso a 100 — il gate Fresh resta intoccato) e geometria fissa nel compositor condiviso (`card-layout.ts`).

| Aspetto | Regola |
|---|---|
| Selettore UI (`LayoutPage.tsx` nelle Impostazioni, miniature `LayoutThumb`) | una scelta sola per griglia, con miniature CSS illustrative (nessun secondo renderer, mai la logica poster reale), separata per titoli in classifica e fuori classifica. Valori `standard` fail-closed, selezioni salvate preservate |
| Scope condiviso (`PosterFreshScopeSelector`) | visibile con Fresh E con Card (nascosto con Standard, valore conservato). Stesso valore `posterFreshScope` salvato per-formato; testi Fresh invariati, per Card wording generico (`ui.posterLayoutScope` + `ui.posterLayoutScopeHint`, rank 1..20 vs 1..100 Fresh — MAI etichettato come Fresh). Per-titolo in `edit-view/LayoutTool.tsx` + default per formato in `LayoutPage` (flat Verticale / profilo Orizzontale, come Fresh) |
| Posizione e misura per-titolo (pagine dell'editor) | attive anche su Card (nessun comando disabilitato; solo i layout con scena propria le nascondono): scala titolo/network (P14: ridimensionano gli SLOT Card con UN solo fit del buffer originale — titolo bottom-center su inchiostro reale, mai whitespace-as-logo), scala genere (P15: dimensiona il badge standard principale nella banda sotto-card), extra, qualità, separati, blur/tinta/ombre. La matematica auto aspect Standard NON decide la misura Card: lo slot base è già grande e l'auto titolo vale 100 neutro (come Fresh, byte-identico a esplicito 100) |
| Titolo/provider Card grandi (P14) | slot titolo bottom-CENTER dentro la card: 75% larghezza card (70-80% richiesti, aspect intatta), altezza legata alla fascia bassa (portrait 20% altezza card, landscape 40% — stessa resa assoluta sulla card 16:9 bassa); scala titolo (`scale`, null = 100 neutro) ridimensiona lo slot, UN solo fit shrink-only del buffer ORIGINALE (mai il bitmap Standard pre-ridotto), trim del padding trasparente + centratura sull'inchiostro misurato con padding basso reale. Slot provider allargato alla griglia sinistra (portrait 196×120, landscape 260×100, `pRight <= card.x` a livello slot; dal P17 il piazzamento può superarlo SOLO nella fascia sotto-card, mai dentro l'arte); `netscale` (valori salvati preservati) ingrandisce lo slot, UN solo fit con upscale limitato allo slot; la banda meta parte a destra del mark reale (mai overlap). NESSUN nuovo parametro: `scale`/`netscale` esistenti in preview/Stremio invariati |
| Persistenza | NESSUN nuovo campo: `posterLayout`/`posterFreshScope` esistenti (flat + `landscape`) coprono già le Card per-titolo, default, token e stash cambio-formato (`EditView` generico). Preview/default-preview/Stremio emettono gli ID correnti intatti (contratto P1, testato) |
| Chiavi i18n | `ui.posterLayoutProviderGlass`/`ui.posterLayoutNuvio`/`ui.posterLayoutStremio` (nomi propri identici in tutte le lingue) + `ui.posterLayoutScope`/`ui.posterLayoutScopeHint`/`ui.posterLayoutCardHint` (localizzate, 18 dizionari) |
| Voto Card aggregato (P8) + badge standard (P15) | Media aritmetica pari dei provider selezionati disponibili normalizzati a /10 (`aggregateCardRating` in `card-layout.ts`: separati e media ordinaria già /10 dal fetch MDBList, custom `percent` 0-100 → /10, scale ignote fail-closed, duplicati contati una volta, cap 5 condiviso, zero/non-finiti esclusi, nessun arrotondamento intermedio — solo il display a 1 decimale). P15: l'aggregato alimenta il renderer standard esistente (`renderGenreBadge` via `renderCardMainBadge` nel service — MAI un secondo renderer genere/stelle/anno Card) con toggle genere/anno raw pre-soppressione (badge combinato + separati, esplicito utente; deviazione dalla soppressione bottom standard giustificata: banda sotto-card e riga a filo non collidono) e stile/font/colori/scala standard; arriva al compositore come bitmap già resa nello slot overlay condiviso (contain centrato nella banda, mai clip/collisioni, colonna brand P14 e titolo intatti). Gli helper custom restano come fallback + superficie unit, il service non li alimenta più. Separati opzionali con renderer esistenti (colonna laterale / riga bottom / riga custom, max 5, icone/fonti/ordine invariati, priorità custom storica, mai due stack) |
| Numerale Card alto/stretto (P9) | OGNI rank 1..20 tiene misura/anchor/baseline verbatim del reference (`sizeSingle`/`sizeDouble`, `xSingle`/`xDouble`, `centerY + size*0.34 + drop` — overlap parziale dietro la card è il design `cover.js`, vedi rank 2/4/1 negli esempi). Le doppie cifre (10..20) condensano SOLO in larghezza (`CARD_NUMERAL_CONDENSE_X = 0.6`, stesso pattern `scale(<cx> 1)` del numerale Fresh, senza toccare Fresh): mai shrink uniforme (il vecchio gutter-fit rimpiccioliva le doppie portrait 168px → ~91px). Outline uniforme via anello morfologico (dilatazione post-trasformata — `vector-effect="non-scaling-stroke"` è ignorato da resvg, misurato byte-identico); glow/ombre verbatim per-skin. Misura su inchiostro reale: shift misurato (mai shrink), prima cifra interamente prima della card, seconda a maggioranza visibile, struttura a due masse sulla mask senza ombre (il glow fonde le giunzioni strette). Nessun nuovo parametro/campo/rank oltre 20 |
| Numerale Card LARGE + fix 4 (P16, correzione ciclo 1) | GRANDEZZA: rank 2..20 scalano ×`CARD_NUMERAL_ENLARGE` = 1.18 (punto medio della fascia utente 15-20%, misurato su inchiostro reale entrambi i formati) con stroke proporzionale; rank 1 RESTA verbatim pre-P16 (size/stroke/anchor originali, baseline con la sua misura — "1 andava bene come prima", utente). Anchor/tracking/baseline/condensazione base invariati, occlusione SOLO naturale per ordine layer (numerale prima della card, mai crop del viewport, MAI shift forzato per indurre tuck — "NON obbligatoriamente sotto il poster"). OUTLINE UNICO singoli+doppie: le singole non sono più `<text>` stroked — resvg strokeggia ogni sottopercorso del font separatamente e i contorni del "4" Inter si sovrappongono dentro il glifo, dipingendo segmenti interni spuri (causa misurata: rogue px su old senza filtri, zero sul ring; i counter legittimi restano vuoti). L'anello deriva dalla silhouette UNITA (stessa pipeline delle doppie, hue/gradienti/glow per-skin invariati, counter 6/8/9/0 mai riempiti). CONDENSA ADATTIVA: se a 0.6 la seconda cifra resta <50% visibile (portrait "20" ingrandito, già marginale in P9), retry a 0.55/0.5/0.45 STESSA altezza finché le due masse + prima-prima-card + seconda-maggioranza passano (primo step valido vince, oltre = omesso). Fit misurato su singole (core dentro il canvas) come sulle doppie. Nessun nuovo parametro/campo/rank oltre 20 |
| Provider dentro la cornice (P17, contour BLOCCATO) | PROVIDER (consegnato): il mark scivola leggermente verso il centro (`placeCardProviderMark`: origine a `cardProviderMinLeft` = rima interna cornice + margine proporzionale `max(6, CW/125)`, taglia P14/`netscale` intatte, sotto il rank) e può superare `card.x` SOLO nella fascia strettamente sotto-card (mai dentro l'arte; se i due vincoli sono incompatibili a taglia piena — landscape 150%+ — vince l'arte senza shrink). Banda meta sempre dopo il mark reale + gap; posizione mai dipendente dal badge (niente salti). CONTOUR (non consegnato, bloccato con evidenze): il ripristino del pieno `stroke-width` via anello simmetrico (`dilate`±`erode`) è stato prototipato e MISURATO (spessore steli piatti = vecchio totale su 1/4/7/11/20 entrambi i formati) ma rompe 5 garanzie esistenti — rogue interni sul diagonale del 4 per inflazione del kernel quadrato (~×1.4), fori piccoli parzialmente riempiti dal `dilate`, ombra più forte che riempie la valle tra cifre e il counter dello 0 (PNG diagnostici + log in temp `p17/`); l'unione a due bande risolve i fori ma non diagonale/valle/ombra. Nessun test indebolito: l'anello P16 resta, il task contour va rideciso (tolleranza diagonale o peso ridotto esplicito). Nessun nuovo parametro/campo |
| Tinta fissa provider-glass (palette brand, mai pixel) | SOLO cornice/sfondo vetro `provider-glass` (atmosfera + body + sheen/rim via `brandTintPalette`): tinta da palette FISSA 8 provider per identità brand già risolta (`provider-brand-palette.ts`, chiave canonica `networkKey` del resolver esistente — stessi alias/priorità del logo disegnato: NOW/Sky → `sky`, HBO/Max → `hbo`, Prime/Amazon → `prime`; NESSUN nuovo matcher, NESSUN campionamento pixel da logo/artwork, NESSUN fetch in più). Palette approvata: Netflix `#E50914`, Prime Video `#00A8E1`, Disney+ `#176BCA`, HBO/Max `#7138E8`, Apple TV `#A8ADB5`, Paramount+ `#0064FF`, Crunchyroll `#F47521`, NOW `#00D98B`; provider non listati/assenti (inclusi i fallback TMDB per network ignoti, a prescindere dai loro pixel) = neutro `#707780` dal ramo dedicato (`resolveProviderGlassSkinAccent`, MAI il generico `#555555` che resta per Nuvio/gli altri percorsi). Precedenza: `ac=`/mapping manuale valido vince sempre (contratto pubblico invariato); manuale invalido = ignorato (lookup brand, poi neutro). Il numerale resta cristallo neutro (`cardNumeralMaterial` ignora l'accent per `provider-glass` — la palette non ricolora mai i numeri). Nuvio (nero pieno) e Stremio (viola fisso) byte-identici; Fresh/Standard invariati. Nessun nuovo parametro query/config/store |

## Preset personali: indipendenza del look salvato

Ogni preset personale possiede l'intera ricetta visiva del formato in editing (mai il look precedente): badge/classifica/gradienti/trasformazioni + presentazione ranking (`posterLayout`/`posterFreshScope`) + stile extra standalone (`extraBadgeStyle`) + classificazione (`ageBadge`/`ageCountry`/`ageBadgeStyle`). Chiavi opzionali con nomi/enum del backend (validazione only): gli snapshot legacy senza chiavi restano validi e risolvono i canonici di fabbrica (standard/ranked/extra-null-segui-own-rank/off/IT/standard — stessa fonte di `useDefaults`), mai il live precedente né euristiche sul nome; i valori espliciti (inclusi i `null` canonici) sono onorati verbatim. Snapshot mai riscritti su render/apertura: normalizzazione pura ai bordi capture/apply/thumb/import (`normalizePersonalPreset` + `PERSONAL_FLAT_TO_LANDSCAPE` in `visual-presets.ts`; il contratto ready/per-titolo con la mappa `PRESET_FLAT_TO_LANDSCAPE` congelata resta byte-identico). Possedute anche (apply personale/community, mai ready/per-titolo): stile badge premi (`awardBadgeStyle`, chiave profilo), `badgeGenreShort`/`badgeSkipAnimationGenre`/`badgeSecondGenre`/`badgeOverflow`/`watchProvidersMax`/`preEffects` (per-forma: flat portrait, profilo landscape, come il server `land ?? flat`) e i flat globali `ratingSources` (filtrati contro la whitelist, vuoto → default), `genreTopWhenFree`, `sepColor`, `genreSeparator`/`genreStarTone` (aspetto del badge genere) e `rankTrend` (portrait = flat, landscape = `defaultRankTrendLandscape`, come l'icona tipo); chiavi opzionali, i legacy risolvono i canonici di fabbrica (`PERSONAL_GLOBAL_FACTORY`/`PERSONAL_SHAPE_FACTORY`). Fuori dal perimetro (preservati verbatim): l'intera scheda Poster (`posterShape`, `uppercaseTop`/`uppercaseBottom`, `autoWordmark`, `logoShadow`, fit flag, `disableCleanPosters`, `portraitBackdropFallback`: personali dello spazio, non catturati né applicati; restano nello schema solo come opzionali per i preset salvati prima), `logoAlign` (toggle con auto per-forma), `posterShape` (delivery), credenziali/endpoint e header rating custom/cataloghi/regione/tag/network/userid/miniature/rotazioni (mai contenuto preset). Contratto sessione invariato: lo staged normalizza `freshScope "all"` → `"ranked"` per ogni seed (ranked-only), quindi i personali salvati portano `ranked` come qualsiasi altro edit.

### Baseline di reset del preset applicato

Applicare un preset (ready o personale) registra, per il formato in editing, uno snapshot IMMUTABILE della sessione più l'identità (`id`/nome/kind) in `activePresetBaseline:<namespace>:<shape>` (`active-preset-baseline.ts`, localStorage namespaced come i defaults, una voce per formato). I Reset di gruppo, il doppio click fullscreen (gruppo e singolo item) e i reset del pannello Trasforma ripristinano QUELLO snapshot, non i default globali eventualmente salvati dopo: posizione/scala di gruppo, correzioni per-item possedute (`quality:*`/`rating:*`) e gradienti tornano al preset; le altre famiglie restano intatte. Senza preset applicato vale il reset canonico storico (portrait costanti di fabbrica, landscape clear-to-inherit). Un global Save non tocca lo snapshot; l'update esplicito del preset (con conferma) lo rinfresca intenzionalmente. Il riferimento sopravvive al reload; un preset cancellato lascia lo snapshot di reset ma non offre più l'update.

Provenienza e recupero dei riferimenti built-in (`rev` in `active-preset-baseline.ts`): gli snapshot scritti prima che le ricette possedessero le correzioni per-item (campo aggiunto DOPO le ricette) potevano catturare le correzioni LIVE, e ogni reset successivo le resuscitava. Alla lettura un riferimento `kind: "ready"` senza `rev` corrente viene recuperato dalla RICETTA FIDATA (`READY_PRESET_ENTRIES`: valore posseduto della sola chiave item del formato in editing, tutto il resto dello snapshot resta byte-identico) e marcato `rev` — una volta sola. I riferimenti già marcati non vengono mai riscritti (l'immutabilità vince su un cambio di ricetta successivo), un `id` ready sconosciuto resta invariato, e i riferimenti PERSONALI non vengono mai ricostruiti: non esiste una ricetta esterna e senza un backup/export lo snapshot personale è l'unica verità disponibile.

La cancellazione di chiavi di profilo (`undefined` nei reset esistenti) viaggia nel PUT come lista additiva `landscapeReset: string[]` (allowlist `landscape-reset.ts`, fail-closed sul server): il server la applica DOPO merge/backfill, così un edit dei flat non ricongela la chiave cancellata, e non la persiste. `null` non viene mai sovraccaricato come "cancella" (resta un valore esplicito sulle chiavi nullable).

## Controllo dei SINGOLI badge (per-item) — oltre ai gruppi

I trasform dei gruppi restano il default automatico e non cambiano semantica.
In aggiunta, ogni badge composto SEPARATAMENTE dal renderer ha una correzione
propria (scala + X + Y), persistita per **identità stabile** e mai per indice.

- **Identità** (`badge-item-transforms.ts`, unica fonte): `rating:<source>` per
  un provider della colonna/riga separati (la stessa fonte che produce valore e
  logo: `rating:imdb`, `rating:tomatoes`, `rating:metacriticuser`, …),
  `quality:tier` per lo slot qualità, `quality:age` per la pill età,
  `quality:format:<fmt>` per un singolo marchio A/V e `quality:combo:dv-atmos`
  per il marchio FUSO Dolby Vision+Atmos. Un rating assente o riordinato non
  eredita mai il tuning di un altro: l'id non esiste → nessuna correzione. Un
  marchio soppresso/fuso (`hdr` soppresso da `hdr10plus`, `dv`/`atmos` fusi nel
  combo) lascia la propria correzione INERTE, non la trasferisce.
- **Box reali per item**: il blocco `badges` del render diagnostico
  (`debug=1&netgeo=1`) riporta `items[]` con `id`, `family`
  (`quality`|`separate`), box finale e `custom` (correzione attiva). Le maniglie
  leggono SOLO quei box: nessuna geometria indovinata dal client, un solo
  renderer. I controlli numerici prendono dal report solo le IDENTITÀ
  (`id`+`family`); i numeri sono sempre i valori canonici della sessione/forma
  (vedi bullet successivo).
- **Righe numeriche stabili, hitbox fail-closed**: le righe dei controlli
  numerici conservano le identità riportate legandole all'identità SEMANTICA
  dell'URL di preview (`badgeGeometrySourceKey` in `useBadgeDragGeometry.ts`:
  titolo/forma/famiglia/layout/provider/stili; i soli parametri di
  trasformazione — `tscale`/`tox`/…/`bit` — e diagnostica sono esclusi, un
  parametro nuovo conta come semantico). Un edit di sola trasformazione cambia
  l'URL e invalida i BOX (le maniglie restano fail-closed, nessun box stantio)
  ma non ricrea le righe: il testo digitato resta in bozza locale fino a
  blur/Enter (frecce ±1, Shift ±10; Escape annulla; vuoto o non valido non viene
  mai persistito) e focus/caret sopravvivono al refresh. Un cambio semantico
  azzera le righe finché il renderer non riporta il nuovo set, così un badge non
  più composto non resta fantasma. `data-custom` viene dalla mappa canonica, non
  dal flag `custom` dello snapshot; 100/0/0 è la correzione RELATIVA sopra il
  gruppo (mai la scala del gruppo).
- **Ordine di composizione** (documentato, uguale su client e server): il layout
  automatico posiziona l'item nel gruppo; si applica il transform di GRUPPO
  (anchor, offset, scala, fit/shrink di layout); poi la correzione di HOME del
  gruppo di contenuto (vedi bullet successivo); infine la scala dell'ITEM attorno al
  proprio centro e l'offset dell'ITEM in px canvas. Quindi spostare il gruppo
  muove tutti gli item, mentre una correzione dell'item è un delta relativo
  sopra il gruppo.
- **Correzioni di HOME (`quality:home:<kind>`, stack qualità)**: ogni gruppo di
  CONTENUTO dello stack ha UNA casa fissa (`badge-item-transforms.ts`,
  `homeIdForPainted`): `quality:home:tier` = tier (4K/FHD/HD/SD),
  `quality:home:age` = pill età, `quality:home:dolby` = Dolby (il lockup fuso
  `dv+atmos` o i singoli `dv`/`atmos`, decide la logica di merge esistente),
  `quality:home:hdr` = HDR (`hdr10plus`, che la priorità esistente preferisce, o
  `hdr` da solo), `quality:home:imax` = IMAX. Qualunque badge del gruppo sia
  DIPINTO su quel titolo va nella sua casa, quindi una sola correzione salvata
  segue il gruppo su ogni titolo e ogni insieme di formati; una casa vuota è
  semplicemente inerte (mai trasferita a un altro gruppo). Il valore riusa
  `BadgeItemTransform` (scala/offsetX/offsetY + clamp condivisi) e vive nella
  STESSA mappa (`bit`, mapping per-titolo, default globali, catena query
  invariate); `isQualityItemId` copre `quality:home:*` con il prefisso
  esistente, quindi entra nella chiave cache del gruppo e nel reset di famiglia.
- **Semantica della casa (determinismo assoluto)**: la correzione si applica al
  box di RIFERIMENTO ISOLATO dell'elemento — la colonna pinnata del gruppo
  (`markRefWidth`, la stessa che uno stack reale impone a ogni elemento) alla
  ancora del gruppo (top-left della cornice, cioè la posizione del PRIMO
  elemento automatico) con l'altezza della famiglia testuale
  (`badgeBoxHeight(markFs)`) — IGNORANDO i vicini dello stack. Risultato: lo
  stesso home salvato produce lo stesso box su titoli/insiemi diversi (verificato
  dai test: set con `dv` vs set con il lockup `dv+atmos`, `hdr` vs `hdr10plus`).
  Un elemento con la casa salvata viene pinnato alla colonna anche quando è
  l'UNICO dipinto, così un titolo con un badge solo non ha un box diverso. Senza
  casa salvata resta il box AUTOMATICO (percorso odierno, **byte-identico**,
  anche per l'elemento singolo). Ordine per elemento: box automatico → HOME
  (sostituisce il box automatico) → correzione di IDENTITÀ (invariata), entrambe
  via `applyBadgeItemTransform` (la scala di casa ridimensiona esattamente come
  quella di identità). Composizione: un elemento trasformato da casa RESTA nel
  gruppo (la tela dello stack è ricalcolata dai box finali, mai più piccola
  della colonna automatica, così un movimento oltre il bordo allarga la tela
  invece di tagliare); solo una correzione di IDENTITÀ non neutra mantiene il
  distacco/compositing separato esistente. Colonne pinnate (`markRefWidth` con
  2+ elementi), priorità HDR10+, logica combo e famiglia separati invariati: lo
  scope è la sola famiglia qualità.
- **Ghost delle case vuote (`?ghosts=1`)**: il renderer riporta in
  `QualityBadgeGroupResult.homeGhosts` il box (senza png) di ogni casa che quel
  render NON dipinge — il riferimento isolato più la correzione salvata (o
  neutro). Sono calcolati col gruppo (quindi anche da una entry di cache) e il
  REPORT li pubblica solo quando la geometria è richiesta con il flag additivo
  `debug=1&netgeo=1&ghosts=1` (diagnostica della preview: `useBadgeDragGeometry`
  lo aggiunge all'URL; `ghosts` non è in allowlist, quindi non entra in cache
  key). Il percorso Stremio non lo chiede mai → nessun ghost riportato.
  `hdr10plus`-vs-`hdr` e combo-vs-singoli: è ghost solo il gruppo con NIENTE
  dipinto.
- **UI delle case**: la superficie dei default globali (`BadgeItemTransformControls`
  `family="quality"`, via `SingleBadges`) sostituiscono
  le vecchie righe di posizione con le 5 righe delle case, sempre elencate e
  DIMMATE + `data-absent` quando il gruppo non è dipinto (stesso pattern delle
  righe di catalogo), stessi campi numerici/reset/rejoin. Etichette = letterale
  di codice `Slot <base>` riusando SOLO sorgenti esistenti (`ui.badgeQuality`,
  `ui.ageBadge`, il letterale "Dolby Vision + Atmos", `VIDEO_FORMAT_OPTIONS`
  fullName per HDR/IMAX): NESSUNA nuova chiave i18n. Split delle maniglie
  (`PosterBadgeDragLayer`, un solo overlay): sulla preview dei DEFAULT un drag
  di un singolo badge dipinto (o di un ghost tratteggiato) scrive la correzione
  di HOME; nell'editor per-titolo (adapter iniettato) resta la correzione di
  IDENTITÀ per-titolo e i ghost non vengono offerti. Per-shape: le case vivono
  nella mappa della forma attiva (portrait flat / profilo landscape) come ogni
  altra trasformazione.
- **Dettach senza reflow**: quando un item ha una correzione, il renderer NON
  ridisegna il gruppo in modo diverso: lo slot automatico resta (nessun altro
  badge si muove), l'item viene tolto dal bitmap composto e ricomposto
  separatamente alla posizione trasformata. Senza correzioni il bitmap è
  **byte-identico** al percorso storico (verificato dai test).
- **Reset (gerarchia naturale)**: la correzione di un item è un delta SOPRA il
  layout della sua famiglia. Doppio click su una maniglia di GRUPPO = reset
  canonico della famiglia (posizione + scala, solo nel layout ranked/fallback
  attivo) E rimozione delle correzioni per-item POSSEDUTE da quella famiglia
  (`quality:*` per qualità/età/formati, `rating:*` per la colonna separati):
  senza questo passaggio gli item resterebbero fuori dal layout ripristinato.
  Doppio click su una maniglia di ITEM (o il bottone Reset della riga numerica)
  = si rimuove SOLO la correzione di quell'item, che torna allo slot
  automatico. Nessun altro gruppo/item/layout viene toccato: le correzioni
  degli altri item sopravvivono.
- **Cache e persistenza**: `bit` è in allowlist e viene canonicalizzato (ordine
  per id, clamp, neutrali rimossi, garbage → vuoto esplicito): `bit` assente
  eredita mapping/config/default; `bit=` forza il layout automatico. Le preview
  inviano il vuoto esplicito quando si riunisce l'ultimo badge, senza riesumare
  le correzioni salvate; la cache distingue vuoto e assente. Persistenza:
  mapping per-titolo (`badgeItemTransforms`, flat + profilo
  `landscape`), default globali (flat + `landscape`), config token, preset
  personali (i preset ready/built-in NON portano correzioni: `default(null)` =
  layout automatico) e localStorage (`defaultBadgeItemTransforms` +
  `badgeItemTransforms`). Con niente configurato il payload/PUT resta
  byte-identico allo storico. Regola di proprietà per forma: chiave ASSENTE =
  eredita il flat (profili legacy invariati), valore concreto o `null`
  ESPLICITO del profilo `landscape` = vince (il `null` è il marcatore
  "automatico" scritto dal preset, stessa semantica di `logoScale: null`);
  tutti i consumer (builder URL di preview/Stremio, `resolvePosterRenderConfig`
  del render e la lettura di geometria dei controlli Trasforma) leggono la
  stessa regola, così il poster reso non resuscita le correzioni del flat
  portrait sopra un `null` posseduto. Anche lo stato LIVE del titolo in editing
  parte dallo stesso effettivo per forma (apertura, cambio formato, reset
  post-cover): `resolveShapeBadgeItemTransforms` in `badge-item-transforms.ts`
  è l'unica lettura, così la preview WYSIWYG emette lo stesso `bit=` che il
  server risolve dai default salvati (nessun desync con «Testa URL Stremio») e
  un titolo nuovo non eredita le correzioni del titolo aperto prima.
- **Reset canonico dei ready look**: il reset trasformazioni dei quick look
  (`quickTransformPatch`, unica fonte per Essential/Ratings/Full in entrambe le
  entry point) include `defaultBadgeItemTransforms: null`, quindi applicare un
  ready look riporta ANCHE le correzioni per-item al layout automatico del
  preset (portrait flat + profilo landscape derivato via
  `PRESET_FLAT_TO_LANDSCAPE`). I ready Apple/BetterPoster/Notch/Editorial/Glass/Cinema/Mono/Fresh lo portano
  già dallo schema (`default(null)`); la mappa legacy flat→profilo del tab Badge
  (`PRESET_TO_LAND`) proietta la stessa chiave. Senza questo il campo —
  aggiunto dopo le ricette — era semplicemente assente dai quick look, e i
  consumer di apply (che copiano solo le chiavi definite) tenevano le
  correzioni live: l'URL di preview continuava a portare `bit=…` e il poster
  restava spostato, e la baseline di reset (istantanea post-apply) catturava
  quelle correzioni stantie.
- **Limiti dichiarati**: i rating separati sono composti come singole pill solo
  dove il renderer lo fa davvero (colonna Standard portrait/landscape e riga
  bottom: `bottom-bar`/`bottom-pills`/`bottom-mono`/`bottom-color`/`bottom-rings`/`bottom-ring-*`). In Fresh e
  Card gli stessi valori vivono come RIGHE di testo dentro il blocco meta o la
  banda metadata (un solo SVG/layer): lì `items[]` non li riporta e non esistono
  maniglie per-item — onestà esplicita, i trasform del gruppo (`sepox`/`sepoy`/
  `sepscale`) restano gli unici disponibili. Lo stack qualità/età/formati è
  composto separatamente in TUTTI i layout (Standard, Fresh, Card), quindi le
  maniglie per-item di qualità e marchi A/V funzionano ovunque il marchio sia
  effettivamente disegnato.

## Logo testuale (titoli senza logo TMDB)

Un titolo senza logo TMDB non ha titolo composto. Con `ltext` (testo libero, cap
stretto di 60 caratteri, spazi collassati) + `lfont` (enum dei font badge:
`inter`/`barlow-condensed`/`oswald`) il server rende il testo con i font GIÀ nel
bundle e lo usa come **sorgente logo alternativa** — nessun upload di font,
nessuna dipendenza nuova, nessun font arbitrario. Il buffer PNG trasparente
entra nel path logo esistente: stessa posizione/scala auto per aspect, stessa
velatura adattiva di contrasto, stesso compositing. Preview e Stremio restano
lo stesso renderer.

- **Precedenze**: `ltext` query > `logoText` del mapping > logo TMDB. Il testo
vince sul logo immagine (una sola sorgente logo), `logoDisabled` azzera
entrambi. Testo vuoto/blank = nessun logo (comportamento storico invariato).
- **Resa**: una riga, canvas trasparente, inchiostro bianco con alone scuro e
  l'ombra condivisa `tds`; font via `fontFamilyFor` (fallback Rubik per
  ebraico/arabo) e testo sempre passato da `escSvg` (input utente, nessuna
  iniezione SVG).
- **Cache**: `ltext`/`lfont` sono nell'allowlist della chiave e canonicalizzati
  (spazi collassati, blank = assente, `lfont` ignoto → `inter`). In presets mode
  il testo libero è canonicalizzato sul valore del mapping (assente = nessun
  logo, come `extra`): un `?ltext=$RANDOM` non frammenta la cache. Un mapping
  con `logoDisabled` non viene resuscitato dalla canonicalizzazione.
- **Persistenza**: `logoText`/`logoFont` sul mapping (save completo e cover-only,
  dove il wordmark è identità logo e il logo immagine resta vuoto).

### Wordmark automatico (titolo senza alcun logo TMDB)

Se il titolo non ha nessun logo TMDB la sorgente logo viene generata dal
TITOLO stesso: niente da digitare. Stesso trasporto/pipeline del logo testuale
(un solo renderer), ma testo derivato e resa dedicata. Richiede il default
globale `autoWordmark` (default ON, flat/condiviso, override via config token):
OFF = nessun wordmark automatico su nessuna base, ramo mapping salvato con base
textless incluso (la base resta quella salvata, semplicemente senza titolo).

- **Gate (base senza titolo cotto)**: poster clean (ramo clean), landscape
  (base = backdrop textless) e base portrait dal crop 2:3 di un backdrop,
  incluso il mapping con base congelata (`portraitBackdropPath`/`pbase`).
  MAI su un poster in lingua (titolo già stampato): lì resta il fallback
  storico senza logo. Con clean disabilitati la catena in lingua resta
  intatta. Una base custom URL non è certificabile textless → nessun
  automatico.
- **Precedenze**: logo TMDB/`logo` > `ltext`/`logoText` digitato >
  `logoDisabled` > automatico. Basta una sorgente precedente attiva per
  spegnere l'automatico (una sola sorgente logo).
- **Testo**: titolo nella lingua della richiesta (mapping/selezionato/TMDB),
  MAIUSCOLO, troncato a confine di parola a 30 caratteri di contenuto +
  ellissi `…` (30 = oltre il quale il run di Barlow Condensed uppercase
  sfonderebbe la larghezza del canvas portrait: il logo non ha cap di
  larghezza, solo 25% di altezza; 30 resta leggibile anche nel layout
  landscape 40%). Nessun rimpicciolimento illimitato: una singola parola oltre
  il bound viene tagliata dura (unico caso senza confine).
- **Resa**: Barlow Condensed Black 900 uppercase (font del bundle), tracking
  0.05em, inchiostro bianco con alone scuro e ombra `tds` condivisa, canvas
  trasparente: la ricetta del logo manuale cambia solo per tracking/font.
  Buffer nel path logo esistente (posizione/scala/velatura invariati).
- **Trasporto preview**: solo `lauto=1`, mai il testo. La preview lo emette
  quando la base mostrata è textless e non c'è logo/testo; in base auto
  (senza `poster=`) il server decide già lui. `lauto` è in allowlist e in cache
  key, canonicalizzato a `1` e solo con `title`; in presets mode (non-preview)
  viene rimosso, così un URL Stremio non può mintare un wordmark via query.
- **Persistenza**: NESSUNA. Il wordmark automatico non viene mai scritto come
  `logoText` (né dal save completo né dal cover-only): si rigenera
  deterministicamente a ogni render. Firma della cache image-level:
  `text-logo-auto:<font>:<testo>`.

## Performance senza pixel (chiavi, cache, lavoro duplicato)

Questi interventi NON cambiano un pixel: riducono cache miss, chiavi quasi
identiche e lavoro ripetuto. Le etichette `P2`/`P6` sono quelle usate nei
commenti di codice; le altre voci sono descrittive (il piano di numerazione
originale non è nel repo, quindi qui vale il contenuto, non il numero).

- **Hash dei defaults solo-visivi (`pickVisualDefaults` in
  `server-defaults.ts` + `route.ts`)**: il `sdHash` della chiave poster/ETag
  copre SOLO i campi che arrivano al renderer. Una denylist esplicita
  (`CATALOG_ONLY_DEFAULTS`: custom catalogs, streaming selections, fonti Top
  20, ordine/rename/visibilità/shape dei cataloghi, `episodeMetadataSource`,
  keyword stagionali, `badgePresets` inerte) tiene fuori i campi catalog-only:
  cambiarli non deve invalidare ogni poster. Denylist (non allowlist) di
  proposito: un default visivo futuro resta incluso per costruzione, quindi
  il rischio è una invalidazione in più (perf), mai un poster stale. La
  classifica risolta resta comunque nella chiave (`r`/`lr`/`la`).
- **`tl`/`bl` canoniche a `1`/`0` (`poster-runtime-cache.ts`)**: `1`/`true` e
  `0`/`false` rendono lo stesso effetto, quindi convergono su un'unica
  grafia prima della cache key (niente L1/L2/inflight duplicati a pixel
  identici). Un valore presente ma non riconosciuto rende come l'assenza
  (luminanza calcolata) e resta scartato come prima.
- **`bit` quantizzato in presets mode (`P6`, `badge-item-transforms.ts` +
  `poster-params-hardening.ts`)**: la forma wire delle correzioni per-item
  porta numerici liberi; con i presets attivi viene ri-serializzata con gli
  stessi passi grossolani dei gruppi (scala step 10, offset step 5), così due
  payload dentro lo stesso passo condividono UNA chiave. La PRESENZA è
  preservata (un payload che quantizza a neutro resta un `bit=` esplicito che
  azzera, mai un'assenza che erediterebbe il mapping), il garbage collassa
  sullo stesso clear esplicito, e su una URL anonima keyless `bit` viene
  scartato (dato curato: mapping/token/defaults).
- **Misura testo memoizzata (`WIDTH_UNITS_CACHE`, `badge-svg-shared.ts`)**: la
  stima di larghezza per font/testo è cacheata (cap 500, eviction FIFO),
  quindi il fit dei badge non ricalcola le stesse unità a ogni render.
- **Velatura logo memoizzata (`logoScrimCache`, `logo-contrast.ts`)**: il
  raster della velatura ellittica è riusato a parità di geometria clampata +
  polarità + alpha quantizzate (cap 200 FIFO); un hit restituisce byte
  identici a una rasterizzazione fresca.
- **`P2`: maschera numerale Fresh condivisa (`fresh-layout.ts`,
  `prepareFreshNumeralMask`)**: un render Fresh classificato produce UNA sola
  maschera e UNA sola scansione dell'inchiostro, condivise da numerale in
  vetro e banda blur sinistra (prima erano due render + due scan della stessa
  maschera, con lo stesso input ma lavoro doppio).
- **Riga multi-rating proporzionale (`multi-rating-renderer.ts`)**: il font
  scala col canvas (`20` sul riferimento 500) e la riga entra nel budget
  riducendo il FONT (max 4 tentativi, floor 0.55 della base) invece di
  schiacciare il bitmap; materiale satinato condiviso (`satinPillStops` +
  bordo 1.5px) + ombra ridotta dedicata (`mrs`, dx/dy 2, blur 2, 0.55) e
  canvas con `TOP_SHADOW_PAD` — la riga non sborda e non viene mai tagliata.
- **Codice morto rimosso (`network-svgs.ts`)**: `findMatchingNetworkSvg`
  (nessun consumer) eliminato; nessun cambio di resa.

## Cornici chrome: network (`nfr`), quality (`qfr`) e rating separati (`sfr`), portrait + landscape

Editor: di default **modalità semplice** (handle sposta/scala, niente cornici); il toggle "Cornici" passa all'avanzata. Se esiste già una cornice si apre in avanzata; tornando a semplice, dopo conferma, si rimuovono le cornici del formato/layout corrente (per-titolo: `"0"`, niente ereditarietà dal default). Solo editor: il server non cambia.

- Wire: `nfr`/`qfr`/`sfr` = `x,y,w,h` in permille del canvas della shape (portrait 500x750, landscape 768x432); `"0"` = nessuna cornice esplicita; assente = eredita. Garbage = parametro eliminato (hardening + chiave cache, `canonicalizeFrameParams(params, landscape)` con la shape EFFETTIVA del render).
- Chiavi flat: portrait `networkFrame`/`qualityFrame`/`separateFrame` (+ `defaultNetworkFrame`/`defaultQualityFrame`/`defaultSeparateFrame`); landscape `networkFrameLandscape`/`qualityFrameLandscape`/`separateFrameLandscape` (+ `default*FrameLandscape`). Il landscape legge SOLO le chiavi landscape (mai le portrait), il portrait ignora le landscape.
- Precedenza per shape: query > mapping > config token > server defaults. Registry in `src/lib/badge-frame.ts`: famiglie `network`, `quality`, `separate`, `shapes.{poster,landscape}` con `defaultBox`/`maxUpscale` (network 3x, quality 1.1x, separate 1.6x); `frameShapeApplies` e' il gate condiviso server/client.
- Network: il logo (o la griglia "dove guardare") e' contain-fit e centrato nel box, ricampionato dalla sorgente originale (tetto 3x). Precedenza: cornice > coordinate fisse `nox/noy` (follow spento) > follow-title > angolo. Con cornice niente offset/shift/ancora/rel, niente stacking qualita' sotto il network.
- Watch providers con cornice network: la griglia (colonne/righe) e' scelta dalla forma della cornice in px (`{ w, h*CH/CW }`) per rendere le icone piu' grandi possibile; senza cornice fila singola storica.
- Quality: il gruppo (incluso il badge eta) e' contain-fit nel box (`maxUpscale` 1.1); anchor forzato `auto`, transform di gruppo/item neutralizzati; ignorata con stili notch (groupNotch).
- Rating separati: SOLO Standard (la colonna `column`; in Fresh/Card i valori sono righe di testo nella colonna meta, quindi `separate` non ha chiavi varianti). Il box vince su ancora/offset/posizione automatica; contain-fit del box visibile (bitmap meno pad ombra) centrato, tetto 1.6x; linguetta (`column-notch-*`) e righe bottom restano sul percorso storico.
- Linguetta qualità (`groupNotch`, solo Standard): `qfr` ora vale anche con la linguetta. La cornice sceglie il LATO (centro x < 500 = sinistra, altrimenti destra), l'altezza (Y) e la dimensione (contain); il bordo resta incollato al poster (X ignorato). Contain e centratura usano la LASTRA visibile (`body`, il box che l'editor incornicia), non la bitmap: cornice presa dal report = stessa misura. La colonna rating separati NON segue la cornice qualità: si impila sul posizionamento SENZA cornice (lato e altezza) o usa la propria `sfr`. Fresh/Card invariati (cornice ignorata con linguetta).
- Fresh/Card hanno una cornice PROPRIA per `network`/`quality` (una per le tre skin Card): wire `nfrf`/`qfrf` e `nfrc`/`qfrc`; chiavi flat `networkFrameFresh`/`qualityFrameFresh`/`networkFrameCard`/`qualityFrameCard` (+ `default*`). Solo portrait: in landscape Fresh/Card non emettono cornice. Il server usa il set del layout EFFETTIVAMENTE renderizzato: un titolo configurato Fresh che ricade su Standard (es. nessun rank con scope `ranked`) usa la cornice Standard, non quella Fresh. Il compositore del layout applica il contain-fit (Fresh: colonna meta; Card: sotto il rank), con i tetti del layout (`frameMaxUpscale`).
- Classifica (`rfr`), extra (`xfr`) e genere/rating (`gfr`): Standard portrait + landscape (Fresh/Card ignorano, niente varianti; box landscape propri in `BADGE_FRAME_REGISTRY`). `rfr` e `xfr` sono due cornici dello stesso slot alto: vale quella del badge mostrato; gate condiviso `topFrameApplies` (esclusi nastro Netflix/`colored`, stili `notch-*`, Coming Soon). `gfr`: gate `genreFrameApplies` (esclusi `bar` e `notch-*`). Il bitmap è scalato contain (tetto 1.5x sul corpo) e centrato nel box dopo il lookup cache (la cornice non entra nelle chiavi); vince su scala/offset/ancora/posizione relativa al logo. Il badge incorniciato è posizione manuale: network e qualità trattano rank/extra come con un offset (nessuno spostamento verso il basso: la cornice virtuale non cambia i vicini), il genere esce dalla fascia relativa e dall'anti-collisione col logo. Chiavi: `rankFrame`/`extraFrame`/`genreFrame` + default*; report `framed.rank|extra|genre` e `frameFamilies` (corpo reso = cornice virtuale).
- Logo titolo (`lfr`, solo Standard portrait + landscape, niente varianti Fresh/Card): `x,y,w,h[,a]` permille; il logo è scalato contain (tetto upscale 2x sulla sorgente) e allineato nel riquadro: orizzontalmente centrato, verticalmente in base a `a` (`a` ha significato assoluto: `0` = bordo alto, `1` = centro, `2` = bordo basso; assente = default della famiglia: basso per `lfr`, centro per `rfr`/`xfr`; il valore pari al default si normalizza ad assente; il 5° componente è accettato solo per `lfr`/`rfr`/`xfr` (rank/extra: allineamento verticale del corpo nella cornice, helper `frameAlignY`/`frameWithAlignY`), scartato dalle altre famiglie e dalle varianti; un server precedente tratta `lfr` a 5 parti come non valido e rende il logo senza cornice), vince su scala/offset/ancora/cap di formato. Senza `lfr` il render è identico (opt-in, il param non viene emesso). `logoResult` resta sempre il bitmap disegnato, mai il riquadro: gli altri badge si ancorano al logo reale. Con cornice: niente auto-lift, il logo è ostacolo fisso e conta come ancora alta se il centro del riquadro sta in metà alta. Chiavi: `logoFrame`/`defaultLogoFrame`/`logoFrameLandscape`/`defaultLogoFrameLandscape`; l'editor blocca scala/X/Y del logo mentre la cornice è attiva (il report `framed.logo` guida il drag).
- Miniature episodio (fuori dal registry poster; route `/api/thumbnail/...` + `/meta`): `vfr` = cornice della pila voto/custom, `ffr` = cornice del chip filler `corner` (strip/notch la ignorano; entra in chiave solo con chip corner disegnato). Formato `x,y,w,h` permille del canvas (indipendente dalla larghezza), `0`/vuoto = nessuna; valore esplicito non valido = 400 (contratto miniature), default salvati `thumbnailStackFrame`/`thumbnailFillerFrame` (route: query > default salvato; token e spazi solo-token via `/meta`, che emette `vfr`/`ffr` solo se impostate, URL storici invariati). Anonimi su istanza pubblica: valori da query quantizzati a 20 permille prima della chiave. Pila: un solo fattore contain (tetto 2x) su tutti i layer (anche il layer chiaro del vetro), gap scalato, centrata (non più allineata al lato dell'ancora); box clampato ai margini sicuri in px; con cornice scala/ancora/offset sono ignorati. Chip: contain (tetto 1.5x) centrato; la pila automatica (senza cornice) scende sotto un chip incorniciato solo se i box si toccano. Cornice virtuale = box riportato: byte-identica. Report geometria (`netgeo`): pila = famiglia `genre`, chip = `extra` (`kind: "extra"`), `framed.genre|extra`. Editor: stesso drag layer (`thumbnailSurface`), blocco di ancora/offset in `ThumbnailSettingsSection`.
- Anteprima: emette `nfr`/`qfr`/`sfr` (e le varianti Fresh/Card) esplicite (`0` per nessuna) per la shape aperta; gli URL Stremio restano minimali (`resolveFramesForShape`, `variantFrameEntriesForShape`).
- Editor: drag layer (superficie defaults e editor per-titolo) mostra un frame virtuale finche' non toccato, poi esplicito; move/resize dagli angoli/frecce (Shift passo grande, Alt niente snap)/doppio clic = reset. La superficie defaults scrive il default della shape + layout attivo (`setDefaultFrame`, `defaultFrameKeyFor`); la superficie per-titolo scrive la bozza del titolo della forma corrente (`titleFrames`/`setTitleFrame` dell'adattatore, guard di identita'), solo in Standard (in Fresh/Card la chiave flat per-titolo non governa il render, che usa le varianti). PositionControls blocca anchor network/quality/separa e TransformControls blocca follow-title + X/Y del network e gli offset X/Y dei separati con cornice risolta, con azioni "rimuovi per questo titolo"/"usa globale".

## Files coinvolti

- `src/components/settings/PosterBadgeDragLayer.tsx` + `settings/drag-layer/` — overlay unico del trascinamento diretto (adattatore iniettabile)
- `src/lib/poster-service.ts` + `poster-{top-badge-select,logo-resolve,accent-resolve,network-resolve}.ts` — pipeline di resa (stadi estratti)
- `src/app/api/poster/[type]/[id]/` — route e moduli fratelli `backdrop-fallback`, `ratings-wait`, `polarity`, `title-overrides`
- `src/lib/badge-drag-adapter.ts` — contratto dell'adattatore (letture + scritture del gesto)
- `src/lib/usePerTitleBadgeGeometry.ts` — adattatore per-titolo (bozza del titolo aperto, reset per-titolo)
- `src/components/EditView.tsx` + `src/components/edit-view/` — editor per-titolo: `EditorShell.tsx` (barra, strumenti, anteprima WYSIWYG), una pagina per strumento (`LayoutTool`, `ImageTool`, `TitleTool`, `BadgesTool`, `RatingQualityPages`) e `PosterTouch.tsx` (tocco e trascinamento sull'anteprima)
- `src/components/PortraitBaseBackdropPicker.tsx` — scelta del backdrop che alimenta la base portrait 2:3 (tile `PosterBtn` landscape, solo clean)
- `src/lib/context.tsx` — stato, URL builder, localStorage
- `src/lib/poster-url.ts` — `buildPreviewUrl()`, `buildUrlPattern()` (parametri client → URL server, incluso il flag preview `lauto`)
- `src/lib/badges.ts` — server-side SVG (bottomGradientSVG morto; `cinematicVignetteSVG` + `topShadeSVG` per l'ombra superiore `ts`/`tsh`)
- `src/lib/svg-badge.ts` — server-side SVG raw badges (renderGenreBadge, renderRankingBadge, renderExtraBadge) + Resvg rendering (font risolti via `FONT_FILES`, nessun embedding negli SVG; vale anche per la riga multi-rating)
- `src/lib/multi-rating-renderer.ts` — riga pill custom rating (`renderMultiRatings`, `MAX_CUSTOM_RATINGS`)
- `src/lib/separate-rating-renderer.ts` — stack colonna separati (`renderSeparateRatingStack`, bitmap unico a larghezza uniforme, logo sopra/punteggio sotto)
- `src/lib/badge-item-transforms.ts` — schema condiviso delle correzioni per SINGOLO badge (identità stabili `rating:<source>`/`quality:*`, forma wire canonica, matematica scala-attorno-al-centro + offset; in RENDER_FILES)
- `src/components/settings/BadgeItemTransformControls.tsx` — controlli numerici per item (stessi valori delle maniglie)
- `src/lib/badge-drag-geometry.ts` — geometria/box riportati, snap e contenimento del drag (incluso il parsing di `badges.items`)
- `src/lib/custom-rating/` — provider server-side (`fetchCustomRatings`, `resolveCustomRatingConfig`, `formatRating`)
- `src/lib/ratings.ts` — aggregatore voti (`fetchAggregatedRating`: routing per selezione — dataset IMDb e poi Cinemeta primari + join diretto senza fonti MDBList-exclusive; il dataset vince anche sull'`imdb` di MDBList, MDBList solo per gli irrisolti; cache solo base provider mai voto diretto; negativa con fallback nativo; budget 60/40 senza floor, `resolveRatingSources`, `pickSeparateRatings`/`formatSeparateValue`)
- `src/lib/cinemeta.ts` — voto IMDb gratis senza chiave (meta movie/series + fallback tipo, miss su meta vuoto; primario imdb-family quando richiesto; waiter coalesced abort-safe via `raceWithAbort`)
- `src/lib/simkl.ts` — voto Simkl diretto (BYOK, redirect 301 + details; solo se `simkl` in `rsrc`)
- `src/lib/omdb.ts` — riempi-buchi OMDb (BYOK `omdb_key`): `imdb`/`tomatoes`/`metacritic` richiesti in `rsrc` e non forniti dalle altre fonti; mai sopra un valore esistente. Errore temporaneo → `partial`, cache 60s
- `src/lib/anime-ratings.ts` — voti anime diretti (AniZip mapping tmdb→imdb con fallback + AniList GraphQL + Kitsu REST; solo se `anilist`/`kitsu` in `rsrc`). `anilist`/`kitsu`/`simkl` NON arrivano da MDBList: il parse resta per compatibilità
- `src/lib/badge-priority.ts` — logica priorità badge (condivisa)
- `src/lib/badge-labels.ts` — label pure client-safe (match studio/network, label premi/nomination, QID regex; foglia senza import server, in RENDER_FILES)
- `src/lib/award-ids.ts` — liste ID premi curate (Oscar/Globe/Emmy/Cannes/Venezia, namespace film/serie separati, update annuale; in RENDER_FILES)
- `src/lib/logo-layout.ts` — geometria condivisa logo preview/server
- `src/lib/text-logo.ts` — contratto del logo testuale (sanitize, cap 60, enum font) e del wordmark automatico (troncamento a confine di parola, gate/precedenze, font Barlow Condensed; client-safe, in RENDER_FILES)
- `src/lib/badge-svg-shared.ts` — ricetta SVG del wordmark (`buildTextLogoSvg`, font/escaping condivisi)
- `src/lib/svg-badge.ts` — rasterizzazione del wordmark (`buildTextLogoBuffer`, font del bundle)
- `src/lib/gradient-presets.ts` — preset sfumatura Naturale/Colore/Nero (solo client) + regola pristine al cambio artwork
- `src/app/api/poster/[type]/[id]/route.ts` — composizione poster finale (preview + Stremio usano la stessa route)
- `src/lib/poster-params-hardening.ts` — allowlist cache key, quantizzazione presets, palette `ac`, canonicalizzazione `extra`, strip override keyless (in RENDER_FILES)
- `src/lib/stremio-poster-params.ts` — `compactTuning`: omette il tuning numerico senza `config` (in RENDER_FILES)
- `src/lib/logo-contrast.ts` — velatura ellittica sotto il logo (contrasto) + memo del raster `logoScrimCache` (in RENDER_FILES)
- `src/lib/fresh-layout.ts` — geometria/layer del layout Fresh (numerale in vetro, banda blur sinistra, `prepareFreshNumeralMask` condiviso) (in RENDER_FILES)
- `src/lib/server-defaults.ts` — `ServerDefaults` + `effectiveDefaultsForShape` + `pickVisualDefaults` (hash poster solo-visivo) (in RENDER_FILES)
- `src/lib/quality-badge-styles.ts` / `src/lib/av-specs.ts` — tabelle per-formato A/V (path asset, ink box misurati, accenti, stop gradiente) e registro dei formati noti (in RENDER_FILES)
- `scripts/write-render-version.mjs` — lista `RENDER_FILES` (asset + sorgenti) da cui si deriva `RENDER_VERSION`; la rigenerazione è un passo di workflow, mai un edit manuale
- `e2e/pictorium-visual.spec.ts` — test di regressione visiva (screenshot) per poster e interfaccia
- `e2e/pictorium-smoke.spec.ts` — smoke test funzionali

> Dopo ogni modifica ai parametri di resa visiva in QUALSIASI file qui elencato, segui il workflow in `visual-testing.md`.
