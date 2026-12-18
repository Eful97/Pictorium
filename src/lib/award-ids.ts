/**
 * Liste ID premi curate a mano (TMDB IDs) — fonte di verità "forte" per i
 * bollini Vincitore/Candidato, sopra le label generiche Wikidata.
 *
 * Ispirazione: PostersPlus tiene gli stessi set (Globe/Emmy/festival) e li
 * aggiorna a ogni cerimonia. Qui vale lo stesso rituale:
 *
 * PROCEDURA AGGIORNAMENTO ANNUALE (marzo, dopo gli Oscar):
 * 1. `node scripts/collect-award-candidates.mjs --family <famiglia> --years <anni> [--input righe.json] [--live] --out <dir>`
 *    — colleziona candidati (mai scrittura automatica delle liste) + report
 *    per HUMAN REVIEW; workflow completo in `docs/awards-updater.md`.
 * 2. `node scripts/check-award-lists.mjs` — segnala se la revisione è dovuta
 *    (anzianità oltre soglia o ultima verifica sconosciuta). Il controllo non
 *    tocca i badge e non blocca il rendering: si limita a chiedere revisione.
 * 3. Apri le pagine premi TMDB (themoviedb.org/award/...) + Wikipedia per
 *    controllo incrociato.
 * 4. Verifica OGNI singolo dato prima di aggiungerlo (niente bulk non
 *    controllati; i vincitori dell'anno — e i candidati Best Picture — con
 *    commento `// <film-year> <Titolo>`): solo dopo la verifica imposta
 *    AWARD_LISTS_LAST_VERIFIED alla data di verifica (YYYY-MM-DD). La data
 *    di verifica: non aggiornarla senza aver ricontrollato le liste.
 * 5. Lancia `npx vitest run src/__tests__/award-ids.test.ts` — i test di
 *    guardia bloccano duplicati, overlap win/nom e ID non numerici.
 * 6. `node scripts/write-render-version.mjs` (i poster con nuovi bollini
 *    invalidano la cache da soli via hash).
 *
 * STATO VERIFICA: AWARD_LISTS_LAST_VERIFIED sotto (2026-12-18). Revisione
 * voce per voce completata il 2026-12-18: identità TMDB (titolo+anno,
 * namespace film/tv) di ogni entry ricontrollate su TMDB; assegnazioni
 * winner/nominee incrociate con le pagine cerimonia ufficiali/Wikipedia
 * (Oscar 2023-2026, Globe 2026, Emmy 2025 + spot storici). Le 200 entry
 * aggiunte il 2026-12-18 vengono dal collector semi-automatico
 * (docs/awards-updater.md) con verifica identità per titolo+anno.
 *
 * REGOLA D'ORO: gli ID film e gli ID serie di TMDB sono due namespace
 * separati (film/105 = Ritorno al futuro, tv/105 = Sex and the City).
 * MAI cercare un ID nel namespace sbagliato: ogni set dichiara il suo e
 * `lookupAwardIds` sceglie in base a `mediaType`.
 *
 * I nomi canonici ("Oscar", "Golden Globe", ...) corrispondono 1:1 alla
 * priority list di `getAwardBadgeLabel` in badge-labels.ts: le label
 * derivate dagli ID riusano le corte chiavi di traduzione canoniche
 * (`award.oscar`/`award.emmy`/`award.golden_globe`, vincitore esplicito via
 * `badge.top_winner`, candidati via `badge.nominee`), il dropdown e le
 * chiavi cache vedono le stesse stringhe.
 *
 * Semantica upstream dal 2026-10: i risultati Wikidata generici (Oscar/Emmy/
 * Golden Globe da categorie non-top) NON producono più bollini main-title —
 * solo i QID delle categorie top verificate (vedi
 * docs/awards-top-category-provenance.md) più queste liste curate. Le liste
 * qui sotto restano la fonte di verità "forte" sopra le label generiche.
 */

export type AwardCanonicalName = "Oscar" | "Golden Globe" | "Emmy" | "Cannes" | "Venezia" | "BAFTA";

/**
 * Data (YYYY-MM-DD) dell'ultima verifica puntuale dei singoli dati delle
 * liste. "unknown" = nessuna verifica ricostruibile (stato iniziale onesto:
 * la data dell'ultimo commit NON conta come verifica, vedi procedura sopra).
 * Da aggiornare SOLO dopo aver ricontrollato voce per voce.
 * Ultima verifica completa: 2026-12-18 (vedi STATO VERIFICA in testa).
 */
export const AWARD_LISTS_LAST_VERIFIED = "2026-12-18"

/**
 * Soglia di anzianità della verifica: oltre questi giorni
 * `isAwardListsReviewDue` segnala che le liste sono dovute per revisione.
 * 365 giorni = ritmo annuale post-Oscar della procedura di manutenzione.
 */
export const AWARD_LISTS_REVIEW_THRESHOLD_DAYS = 365

/**
 * Controllo di anzianità riutilizzabile (puro, niente I/O): true quando la
 * revisione è dovuta — data sconosciuta/malformata, verifica più vecchia
 * della soglia, o data futura (anomala). Usato da
 * `scripts/check-award-lists.mjs` (comando manuale: nessun controllo
 * periodico automatico esiste nel repo — CI solo su push/PR — quindi niente
 * hook che tocchi badge o rendering). Mai bloccante a runtime.
 */
export function isAwardListsReviewDue(
  lastVerified: string = AWARD_LISTS_LAST_VERIFIED,
  nowMs: number = Date.now(),
  thresholdDays: number = AWARD_LISTS_REVIEW_THRESHOLD_DAYS,
): boolean {
  if (typeof lastVerified !== "string") return true
  const v = lastVerified.trim().toLowerCase()
  if (v === "" || v === "unknown") return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return true
  const t = Date.parse(`${v}T00:00:00Z`)
  if (!Number.isFinite(t)) return true
  // Date.parse normalizza le date impossibili (2026-02-31 → 3 marzo):
  // il round-trip in YYYY-MM-DD deve coincidere con l'input.
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, "0")
  if (`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` !== v) return true
  if (t > nowMs) return true
  return nowMs - t > thresholdDays * 24 * 60 * 60 * 1000
}

/** Oscar miglior film — VINCITORI (film-year 2015-2025). */
const OSCAR_WINNER_MOVIE_IDS: ReadonlySet<number> = new Set([
  314365, // 2015  Spotlight
  376867, // 2016  Moonlight
  399055, // 2017  The Shape of Water
  490132, // 2018  Green Book
  496243, // 2019  Parasite
  581734, // 2020  Nomadland
  776503, // 2021  CODA
  545611, // 2022  Everything Everywhere All at Once
  872585, // 2023  Oppenheimer
  1064213, // 2024  Anora
  1054867, // 2025  One Battle After Another
]);

/** Oscar miglior film — CANDIDATI non vincitori (film-year 2022-2024). */
const OSCAR_NOMINEE_MOVIE_IDS: ReadonlySet<number> = new Set([
  // 2024
  549509, // The Brutalist
  402431, // Wicked
  974950, // Emilia Pérez
  974576, // Conclave
  693134, // Dune: Part Two
  1028196, // Nickel Boys
  933260, // The Substance
  661539, // A Complete Unknown
  1000837, // I'm Still Here
  // 2023
  346698, // Barbie
  466420, // Killers of the Flower Moon
  792307, // Poor Things
  840430, // The Holdovers
  1056360, // American Fiction
  915935, // Anatomy of a Fall
  523607, // Maestro
  666277, // Past Lives
  467244, // The Zone of Interest
  // 2022
  674324, // The Banshees of Inisherin
  804095, // The Fabelmans
  817758, // TÁR
  361743, // Top Gun: Maverick
  76600, // Avatar: The Way of Water
  614934, // Elvis
  497828, // Triangle of Sadness
  49046, // All Quiet on the Western Front
  777245, // Women Talking
  701387, // Bugonia [movie 2025,2026]
  1124566, // Sentimental Value [movie 2025,2026]
  1241983, // Train Dreams [movie 2025,2026]
  1317288, // Marty Supreme [movie 2025,2026]
  911430, // F1 [movie 2025]
  1062722, // Frankenstein [movie 2025]
  858024, // Hamnet [movie 2025]
  1233413, // Sinners [movie 2025]
  1220564, // The Secret Agent [movie 2025]
]);

/** Golden Globe film (drama + musical/comedy) — VINCITORI (film-year 2015-2025). */
const GLOBE_WINNER_MOVIE_IDS: ReadonlySet<number> = new Set([
  // Drama
  281957, // 2015  The Revenant
  376867, // 2016  Moonlight
  359940, // 2017  Three Billboards Outside Ebbing, Missouri
  424694, // 2018  Bohemian Rhapsody
  530915, // 2019  1917
  581734, // 2020  Nomadland
  600583, // 2021  The Power of the Dog
  804095, // 2022  The Fabelmans
  872585, // 2023  Oppenheimer
  549509, // 2024  The Brutalist
  // Musical or Comedy
  286217, // 2015  The Martian
  313369, // 2016  La La Land
  391713, // 2017  Lady Bird
  490132, // 2018  Green Book
  466272, // 2019  Once Upon a Time... in Hollywood
  740985, // 2020  Borat Subsequent Moviefilm
  511809, // 2021  West Side Story
  674324, // 2022  The Banshees of Inisherin
  792307, // 2023  Poor Things
  974950, // 2024  Emilia Pérez
  1054867, // One Battle After Another [movie 2026]
  858024, // Hamnet [movie 2026]
]);

/** Golden Globe film — CANDIDATI (collezionati 2026-12-18 da goldenglobes.com awdb via scripts/collect-award-candidates.mjs, identità TMDB verificate per titolo+anno; commento: titolo [categoria anni-cerimonia]). */
const GLOBE_NOMINEE_MOVIE_IDS: ReadonlySet<number> = new Set([
  76341, // Mad Max: Fury Road [movie 2016]
  271718, // Trainwreck [movie 2016]
  293660, // Deadpool [movie 2017]
  315664, // Florence Foster Jenkins [movie 2017]
  316029, // The Greatest Showman [movie 2018]
  324786, // Hacksaw Ridge [movie 2017]
  334541, // Manchester by the Sea [movie 2017]
  338766, // Hell or High Water [movie 2017]
  342737, // 20th Century Women [movie 2017]
  369557, // Sing Street [movie 2017]
  374720, // Dunkirk [movie 2018]
  375262, // The Favourite [movie 2019]
  389015, // I, Tonya [movie 2018]
  398978, // The Irishman [movie 2020]
  400650, // Mary Poppins Returns [movie 2019]
  446354, // The Post [movie 2018]
  455207, // Crazy Rich Asians [movie 2019]
  465914, // If Beale Street Could Talk [movie 2019]
  467244, // The Zone of Interest [movie 2024]
  487558, // BlacKkKlansman [movie 2019]
  504608, // Rocketman [movie 2020]
  515001, // Jojo Rabbit [movie 2020]
  528888, // Dolemite Is My Name [movie 2020]
  545611, // Everything Everywhere All at Once [movie 2023]
  546554, // Knives Out [movie 2020]
  551332, // The Two Popes [movie 2020]
  556984, // The Trial of the Chicago 7 [movie 2021]
  582014, // Promising Young Woman [movie 2021]
  614560, // Mank [movie 2021]
  614917, // King Richard [movie 2022]
  639988, // No Other Choice [movie 2026]
  661374, // Glass Onion: A Knives Out Mystery [movie 2023]
  661539, // A Complete Unknown [movie 2025]
  666277, // Past Lives [movie 2024]
  701387, // Bugonia [movie 2026]
  718032, // Licorice Pizza [movie 2022]
  730047, // Cyrano [movie 2022]
  777270, // Belfast [movie 2022]
  839369, // May December [movie 2024]
  840430, // The Holdovers [movie 2024]
  915935, // Anatomy of a Fall [movie 2024]
  937287, // Challengers [movie 2025]
  974576, // Conclave [movie 2025]
  1013850, // A Real Pain [movie 2025]
  1028196, // Nickel Boys [movie 2025]
  1056360, // American Fiction [movie 2024]
  1124566, // Sentimental Value [movie 2026]
  1211472, // September 5 [movie 2025]
  1317288, // Marty Supreme [movie 2026]
  1456349, // It Was Just an Accident [movie 2026]
]);

/** Golden Globe serie (drama + musical/comedy + limited) — VINCITORI. */
const GLOBE_WINNER_TV_IDS: ReadonlySet<number> = new Set([
  // Drama
  62560, // Mr. Robot
  65494, // The Crown
  69478, // The Handmaid's Tale
  46533, // The Americans
  76331, // Succession
  94997, // House of the Dragon
  126308, // Shōgun
  // Musical or Comedy
  61406, // Transparent
  61744, // Mozart in the Jungle
  65495, // Atlanta
  70796, // The Marvelous Mrs. Maisel
  81290, // The Kominsky Method
  67070, // Fleabag
  61662, // Schitt's Creek
  124101, // Hacks
  136315, // The Bear
  125935, // Abbott Elementary
  // Limited / Anthology
  61697, // Wolf Hall
  66292, // Big Little Lies
  64513, // American Crime Story
  87108, // Chernobyl
  87739, // The Queen's Gambit
  80039, // The Underground Railroad
  111803, // The White Lotus
  154385, // BEEF
  241259, // Baby Reindeer
  247767, // The Studio [tv 2026]
  249042, // Adolescence [tv 2026]
  250307, // The Pitt [tv 2026]
]);

/** Golden Globe serie — CANDIDATI (collezionati 2026-12-18 da goldenglobes.com awdb via scripts/collect-award-candidates.mjs, identità TMDB verificate per titolo+anno; commento: titolo [categoria anni-cerimonia]). */
const GLOBE_NOMINEE_TV_IDS: ReadonlySet<number> = new Set([
  1399, // Game of Thrones [tv 2016,2017,2018]
  2947, // Veep [tv 2016,2017]
  39852, // The Sinner [tv 2018]
  42009, // Black Mirror [tv 2026]
  56570, // Outlander [tv 2016]
  60059, // Better Call Saul [tv 2023]
  60573, // Silicon Valley [tv 2016]
  60622, // Fargo [tv 2016,2018,2024]
  60791, // American Crime [tv 2016,2017]
  61381, // Black-ish [tv 2017,2018]
  62516, // Flesh and Bone [tv 2016]
  63247, // Westworld [tv 2017]
  63351, // Narcos [tv 2016]
  64043, // Casual [tv 2016]
  64254, // Master of None [tv 2018]
  66276, // The Night Of [tv 2017]
  66573, // The Good Place [tv 2019]
  66732, // Stranger Things [tv 2017,2018]
  67136, // This Is Us [tv 2017,2018]
  69740, // Ozark [tv 2021,2023]
  70453, // Sharp Objects [tv 2019]
  71733, // SMILF [tv 2018]
  72039, // Escape at Dannemora [tv 2019]
  72750, // Killing Eve [tv 2019,2020]
  73107, // Barry [tv 2018,2019,2020,2024]
  73925, // Kidding [tv 2019]
  79084, // Pose [tv 2019,2022]
  79299, // A Very English Scandal [tv 2019]
  80335, // Homecoming [tv 2019]
  80443, // The Loudest Voice [tv 2020]
  81131, // Fosse/Verdon [tv 2020]
  81354, // Ratched [tv 2021]
  82596, // Emily in Paris [tv 2021]
  82744, // Catch-22 [tv 2020]
  82816, // Lovecraft Country [tv 2021]
  82856, // The Mandalorian [tv 2021]
  83127, // The Politician [tv 2020]
  83851, // The Undoing [tv 2021]
  89905, // Normal People [tv 2021]
  90282, // The Morning Show [tv 2020,2022,2024]
  90705, // Small Axe [tv 2021]
  93287, // The Flight Attendant [tv 2021]
  93405, // Squid Game [tv 2022,2025]
  93812, // The Great [tv 2021,2022]
  94028, // Ripley [tv 2025]
  95215, // Reservation Dogs [tv 2022]
  95396, // Severance [tv 2023,2026]
  95480, // Slow Horses [tv 2025,2026]
  97546, // Ted Lasso [tv 2021,2022,2024]
  99581, // Unorthodox [tv 2021]
  100088, // The Last of Us [tv 2024]
  107113, // Only Murders in the Building [tv 2022,2023,2024,2025,2026]
  110695, // Dopesick [tv 2022]
  111141, // Maid [tv 2022]
  114925, // Pam & Tommy [tv 2023]
  115004, // Mare of Easttown [tv 2022]
  117303, // Lessons in Chemistry [tv 2024]
  119051, // Wednesday [tv 2023]
  122066, // The Dropout [tv 2023]
  147050, // Disclaimer [tv 2025]
  155421, // All the Light We Cannot See [tv 2024]
  155537, // Black Bird [tv 2023]
  157744, // 1923 [tv 2024]
  194764, // The Penguin [tv 2025]
  216089, // Fellow Travelers [tv 2024]
  222766, // The Day of the Jackal [tv 2025]
  225171, // Pluribus [tv 2026]
  225634, // Monsters: The Lyle and Erik Menendez Story [tv 2025]
  241405, // Dying for Sex [tv 2026]
  246386, // All Her Fault [tv 2026]
  250504, // The Beast in Me [tv 2026]
  250923, // Nobody Wants This [tv 2025,2026]
  253376, // The Girlfriend [tv 2026]
]);

/** Emmy (drama + comedy + limited, sole serie) — VINCITORI. */
const EMMY_WINNER_TV_IDS: ReadonlySet<number> = new Set([
  // Drama
  1398, // The Sopranos
  1104, // Mad Men
  1396, // Breaking Bad
  1407, // Homeland
  69478, // The Handmaid's Tale
  1399, // Game of Thrones
  76331, // Succession
  65494, // The Crown
  126308, // Shōgun
  // Comedy
  2316, // The Office
  4608, // 30 Rock
  1421, // Modern Family
  2947, // Veep
  67070, // Fleabag
  61662, // Schitt's Creek
  97546, // Ted Lasso
  124101, // Hacks
  136315, // The Bear
  // Limited
  60622, // Fargo
  66292, // Big Little Lies
  64513, // American Crime Story
  87108, // Chernobyl
  87739, // The Queen's Gambit
  79788, // Watchmen
  80039, // The Underground Railroad
  111803, // The White Lotus
  154385, // BEEF
  241259, // Baby Reindeer
  15114, // John Adams [tv 2008]
  16997, // The Pacific [tv 2010]
  20056, // Broken Trail [tv 2007]
  61585, // Olive Kitteridge [tv 2015]
  70796, // The Marvelous Mrs. Maisel [tv 2018,2019,2020,2022,2023]
  247767, // The Studio [tv 2025]
  250307, // The Pitt [tv 2025,2026]
]);

/** Emmy — CANDIDATI (Dexter backfill 2008-2011 + collezionati 2026-12-18 da televisionacademy.com via scripts/collect-award-candidates.mjs, identità TMDB verificate per titolo+anno; commento: titolo [categoria anni-cerimonia]). */
const EMMY_NOMINEE_TV_IDS: ReadonlySet<number> = new Set([
  1405, // 2008-2011 Outstanding Drama nominee: Dexter (backfill autorizzato: televisionacademy.com/shows/dexter + year pages 2008-2011; MAI winner)
  186, // Weeds [tv 2009]
  688, // The West Wing [tv 2006]
  1416, // Grey's Anatomy [tv 2006,2007]
  1417, // Glee [tv 2010,2011]
  1418, // The Big Bang Theory [tv 2011,2012,2013,2014]
  1434, // Family Guy [tv 2009]
  1621, // Boardwalk Empire [tv 2011,2012]
  2409, // Sleeper Cell [tv 2006]
  4278, // Friday Night Lights [tv 2011]
  4392, // Big Love [tv 2009]
  4546, // Curb Your Enthusiasm [tv 2006,2008,2010,2012,2018,2020,2022,2024]
  4556, // Scrubs [tv 2006]
  4589, // Arrested Development [tv 2006]
  4598, // Boston Legal [tv 2007,2008]
  4626, // Ugly Betty [tv 2007]
  4920, // Damages [tv 2008,2009]
  10545, // True Blood [tv 2010]
  12584, // Tin Man [tv 2008]
  17035, // Generation Kill [tv 2009]
  17967, // Treme [tv 2014]
  18053, // Nurse Jackie [tv 2010]
  19997, // The Andromeda Strain [tv 2008]
  33907, // Downton Abbey [tv 2012,2013,2014,2015,2016]
  46648, // True Detective [tv 2014]
  57092, // The White Queen [tv 2014]
  60059, // Better Call Saul [tv 2015,2016,2017,2019,2020,2022,2023]
  60573, // Silicon Valley [tv 2014,2015,2016,2017,2018]
  60791, // American Crime [tv 2015,2016]
  61381, // Black-ish [tv 2016,2017,2018,2021]
  61406, // Transparent [tv 2015,2016]
  61671, // Unbreakable Kimmy Schmidt [tv 2015,2016,2017,2018]
  62560, // Mr. Robot [tv 2016]
  62829, // Bonnie & Clyde [tv 2014]
  63247, // Westworld [tv 2017,2018]
  65495, // Atlanta [tv 2017,2018]
  66276, // The Night Of [tv 2017]
  66732, // Stranger Things [tv 2017,2018,2020,2022]
  67136, // This Is Us [tv 2017,2018,2019,2021]
  72750, // Killing Eve [tv 2019,2020]
  72787, // Patrick Melrose [tv 2018]
  73107, // Barry [tv 2018,2019,2022,2023]
  73467, // Godless [tv 2018]
  81723, // The Gilded Age [tv 2024,2026]
  83867, // Andor [tv 2023,2025]
  90282, // The Morning Show [tv 2024]
  92830, // Obi-Wan Kenobi [tv 2023]
  94028, // Ripley [tv 2024]
  94997, // House of the Dragon [tv 2023]
  95215, // Reservation Dogs [tv 2024]
  95396, // Severance [tv 2025]
  95480, // Slow Horses [tv 2024,2025,2026]
  95555, // Daisy Jones & The Six [tv 2023]
  108545, // 3 Body Problem [tv 2024]
  117303, // Lessons in Chemistry [tv 2024]
  117488, // Yellowjackets [tv 2023]
  119051, // Wednesday [tv 2023]
  125935, // Abbott Elementary [tv 2023,2024,2025,2026]
  136311, // Shrinking [tv 2025,2026]
  157367, // Palm Royale [tv 2024]
  224372, // A Knight of the Seven Kingdoms [tv 2026]
  225171, // Pluribus [tv 2026]
  250923, // Nobody Wants This [tv 2025,2026]
]);

/** Palma d'Oro (Cannes) — VINCITORI (film-year 2015-2024; nel 2020 niente festival). */
const CANNES_TOP_IDS: ReadonlySet<number> = new Set([
  314402, // 2015  Dheepan
  374473, // 2016  I, Daniel Blake
  401246, // 2017  The Square
  505192, // 2018  Shoplifters
  496243, // 2019  Parasite
  630240, // 2021  Titane
  497828, // 2022  Triangle of Sadness
  915935, // 2023  Anatomy of a Fall
  1064213, // 2024  Anora
]);

/** Leone d'Oro (Venezia) — VINCITORI (film-year 2015-2024). */
const VENICE_TOP_IDS: ReadonlySet<number> = new Set([
  352162, // 2015  From Afar
  408542, // 2016  The Woman Who Left
  399055, // 2017  The Shape of Water
  426426, // 2018  Roma
  475557, // 2019  Joker
  581734, // 2020  Nomadland
  793998, // 2021  Happening
  1004663, // 2022  All the Beauty and the Bloodshed
  792307, // 2023  Poor Things
  1088514, // 2024  The Room Next Door
]);

/** BAFTA miglior film — VINCITORI (film-year 2015-2024). */
const BAFTA_WINNER_MOVIE_IDS: ReadonlySet<number> = new Set([
  281957, // 2015  The Revenant
  313369, // 2016  La La Land
  359940, // 2017  Three Billboards Outside Ebbing, Missouri
  426426, // 2018  Roma
  530915, // 2019  1917
  581734, // 2020  Nomadland
  600583, // 2021  The Power of the Dog
  49046, // 2022  All Quiet on the Western Front
  872585, // 2023  Oppenheimer
  974576, // 2024  Conclave
]);

export interface AwardIdLookup {
  wins: AwardCanonicalName[];
  noms: AwardCanonicalName[];
}

/**
 * Premi di un TMDB ID, nel namespace giusto (film vs serie).
 * Ordine dei nomi = priority di `getAwardBadgeLabel` (Oscar, Cannes,
 * Venezia, BAFTA, Emmy, Golden Globe): il primo nome vince sui generici Wikidata.
 * Sconosciuto → liste vuote (mai un bollino inventato).
 */
export function lookupAwardIds(
  tmdbId: number | null | undefined,
  mediaType: "movie" | "tv",
): AwardIdLookup {
  const wins: AwardCanonicalName[] = []
  const noms: AwardCanonicalName[] = []
  if (typeof tmdbId !== "number" || !Number.isInteger(tmdbId) || tmdbId <= 0) {
    return { wins, noms }
  }
  if (mediaType === "tv") {
    if (GLOBE_WINNER_TV_IDS.has(tmdbId)) wins.push("Golden Globe")
    else if (GLOBE_NOMINEE_TV_IDS.has(tmdbId)) noms.push("Golden Globe")
    if (EMMY_WINNER_TV_IDS.has(tmdbId)) wins.push("Emmy")
    else if (EMMY_NOMINEE_TV_IDS.has(tmdbId)) noms.push("Emmy")
  } else {
    if (OSCAR_WINNER_MOVIE_IDS.has(tmdbId)) wins.push("Oscar")
    else if (OSCAR_NOMINEE_MOVIE_IDS.has(tmdbId)) noms.push("Oscar")
    if (CANNES_TOP_IDS.has(tmdbId)) wins.push("Cannes")
    if (VENICE_TOP_IDS.has(tmdbId)) wins.push("Venezia")
    if (BAFTA_WINNER_MOVIE_IDS.has(tmdbId)) wins.push("BAFTA")
    if (GLOBE_WINNER_MOVIE_IDS.has(tmdbId)) wins.push("Golden Globe")
    else if (GLOBE_NOMINEE_MOVIE_IDS.has(tmdbId)) noms.push("Golden Globe")
  }
  // Cannes/Venezia/BAFTA prima di Golden Globe: stesso ordine di getAwardBadgeLabel.
  wins.sort((a, b) => awardPriority(a) - awardPriority(b))
  noms.sort((a, b) => awardPriority(a) - awardPriority(b))
  return { wins, noms }
}

function awardPriority(name: AwardCanonicalName): number {
  switch (name) {
    case "Oscar": return 0
    case "Cannes": return 1
    case "Venezia": return 2
    case "BAFTA": return 3
    case "Emmy": return 4
    case "Golden Globe": return 5
  }
}

/**
 * Fonde i nomi derivati dagli ID in cima alle label Wikidata (dedup):
 * i certi vincono sui generici. Da usare sia nel motore poster
 * (computeTopBadge) che nel dropdown editor (stesse stringhe = stesso sync).
 */
export function withIdAwards(
  tmdbId: number | null | undefined,
  mediaType: "movie" | "tv",
  awards: readonly string[],
): string[] {
  const { wins } = lookupAwardIds(tmdbId, mediaType)
  if (wins.length === 0) return [...awards]
  return [...wins.filter((w) => !awards.includes(w)), ...awards]
}

/** Come sopra per le nomination (solo se nessuna vittoria, come il chiamante). */
export function withIdNoms(
  tmdbId: number | null | undefined,
  mediaType: "movie" | "tv",
  nominations: readonly string[],
): string[] {
  const { noms } = lookupAwardIds(tmdbId, mediaType)
  if (noms.length === 0) return [...nominations]
  return [...noms.filter((n) => !nominations.includes(n)), ...nominations]
}
