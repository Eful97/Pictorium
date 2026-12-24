/**
 * Liste ID premi (TMDB IDs) incluse nell'app: base dei bollini Vincitore/
 * Candidato. Il server vi aggiunge le novità del repo
 * `pictorium-awards-database` (`awards-remote.ts`).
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
 * STORICO (blocchi `// Storico 2026-12-24`): riempimento automatico dalle
 * pagine-elenco di Wikipedia, identità TMDB per titolo+anno+regista; i
 * titoli dubbi sono esclusi. NON è una revisione voce per voce, quindi
 * AWARD_LISTS_LAST_VERIFIED resta alla data dell'ultima revisione umana.
 * Solo categoria principale (miglior film; serie drama/comedy/limited).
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
 * Le categorie ammesse sono in docs/awards-top-category-provenance.md.
 */

export type AwardCanonicalName = "Oscar" | "Golden Globe" | "Emmy" | "Cannes" | "Venezia" | "BAFTA" | "David";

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

/** Oscar miglior film — VINCITORI. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  28966, // 1927  Wings
  65203, // 1928  The Broadway Melody
  143, // 1929  All Quiet on the Western Front
  42861, // 1930  Cimarron
  33680, // 1931  Grand Hotel
  56164, // 1932  Cavalcade
  3078, // 1934  It Happened One Night
  12311, // 1935  Mutiny on the Bounty
  43277, // 1936  The Great Ziegfeld
  43278, // 1937  The Life of Emile Zola
  34106, // 1938  You Can't Take It with You
  770, // 1939  Gone with the Wind
  223, // 1940  Rebecca
  43266, // 1941  How Green Was My Valley
  27367, // 1942  Mrs. Miniver
  289, // 1943  Casablanca
  17661, // 1944  Going My Way
  28580, // 1945  The Lost Weekend
  887, // 1946  The Best Years of Our Lives
  33667, // 1947  Gentleman's Agreement
  23383, // 1948  Hamlet
  25430, // 1949  All the King's Men
  705, // 1950  All About Eve
  2769, // 1951  An American in Paris
  27191, // 1952  The Greatest Show on Earth
  11426, // 1953  From Here to Eternity
  654, // 1954  On the Waterfront
  15919, // 1955  Marty
  2897, // 1956  Around the World in 80 Days
  826, // 1957  The Bridge on the River Kwai
  17281, // 1958  Gigi
  665, // 1959  Ben-Hur
  284, // 1960  The Apartment
  1725, // 1961  West Side Story
  947, // 1962  Lawrence of Arabia
  5769, // 1963  Tom Jones
  11113, // 1964  My Fair Lady
  15121, // 1965  The Sound of Music
  874, // 1966  A Man for All Seasons
  10633, // 1967  In the Heat of the Night
  17917, // 1968  Oliver!
  3116, // 1969  Midnight Cowboy
  11202, // 1970  Patton
  1051, // 1971  The French Connection
  238, // 1972  The Godfather
  9277, // 1973  The Sting
  240, // 1974  The Godfather Part II
  510, // 1975  One Flew Over the Cuckoo's Nest
  1366, // 1976  Rocky
  703, // 1977  Annie Hall
  11778, // 1978  The Deer Hunter
  12102, // 1979  Kramer vs. Kramer
  16619, // 1980  Ordinary People
  9443, // 1981  Chariots of Fire
  783, // 1982  Gandhi
  11050, // 1983  Terms of Endearment
  279, // 1984  Amadeus
  606, // 1985  Out of Africa
  792, // 1986  Platoon
  746, // 1987  The Last Emperor
  380, // 1988  Rain Man
  403, // 1989  Driving Miss Daisy
  581, // 1990  Dances With Wolves
  274, // 1991  The Silence of the Lambs
  33, // 1992  Unforgiven
  424, // 1993  Schindler's List
  13, // 1994  Forrest Gump
  197, // 1995  Braveheart
  409, // 1996  The English Patient
  597, // 1997  Titanic
  1934, // 1998  Shakespeare in Love
  14, // 1999  American Beauty
  98, // 2000  Gladiator
  453, // 2001  A Beautiful Mind
  1574, // 2002  Chicago
  122, // 2003  The Lord of the Rings: The Return of the King
  70, // 2004  Million Dollar Baby
  1640, // 2005  Crash
  1422, // 2006  The Departed
  6977, // 2007  No Country for Old Men
  12405, // 2008  Slumdog Millionaire
  12162, // 2009  The Hurt Locker
  45269, // 2010  The King's Speech
  74643, // 2011  The Artist
  68734, // 2012  Argo
  76203, // 2013  12 Years a Slave
  194662, // 2014  Birdman or (The Unexpected Virtue of Ignorance)
]);

/** Oscar miglior film — CANDIDATI non vincitori. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  27777, // 1927  The Racket
  82474, // 1927  7th Heaven
  13847, // 1928  Alibi
  31678, // 1928  The Hollywood Revue of 1929
  83989, // 1928  In Old Arizona
  83990, // 1928  The Patriot
  47250, // 1929  The Big House
  51759, // 1929  The Love Parade
  80708, // 1929  The Divorcee
  84274, // 1929  Disraeli
  42814, // 1930  The Front Page
  84277, // 1930  East Lynne
  84295, // 1930  Skippy
  84296, // 1930  Trader Horn
  875, // 1931  Shanghai Express
  31409, // 1931  The Smiling Lieutenant
  42669, // 1931  Five Star Final
  42816, // 1931  The Champ
  43145, // 1931  One Hour with You
  84298, // 1931  Arrowsmith
  84299, // 1931  Bad Girl
  3062, // 1932  42nd Street
  22649, // 1932  A Farewell to Arms
  29740, // 1932  I Am a Fugitive from a Chain Gang
  39938, // 1932  Little Women
  43122, // 1932  The Private Life of Henry VIII
  43130, // 1932  Lady for a Day
  43595, // 1932  She Done Him Wrong
  52517, // 1932  State Fair
  84303, // 1932  Smilin' Through
  3529, // 1934  The Thin Man
  28288, // 1934  The Gay Divorcee
  43604, // 1934  Viva Villa!
  43693, // 1934  The Barretts of Wimpole Street
  43902, // 1934  Cleopatra
  47921, // 1934  Imitation of Life
  57035, // 1934  The House of Rothschild
  84095, // 1934  The White Parade
  84097, // 1934  One Night of Love
  84099, // 1934  Here Comes the Navy
  84100, // 1934  Flirtation Walk
  3080, // 1935  Top Hat
  16905, // 1935  Captain Blood
  19075, // 1935  A Midsummer Night's Dream
  36006, // 1935  Ruggles of Red Gap
  43886, // 1935  Alice Adams
  43890, // 1935  Broadway Melody of 1936
  43893, // 1935  Les Misérables
  43894, // 1935  Naughty Marietta
  43896, // 1935  The Informer
  43898, // 1935  The Lives of a Bengal Lancer
  43899, // 1935  David Copperfield
  17831, // 1936  A Tale of Two Cities
  24807, // 1936  Mr. Deeds Goes to Town
  31507, // 1936  Dodsworth
  31773, // 1936  Libeled Lady
  37658, // 1936  Anthony Adverse
  43879, // 1936  Romeo and Juliet
  43881, // 1936  San Francisco
  64142, // 1936  Three Smart Girls
  74469, // 1936  The Story of Louis Pasteur
  3598, // 1937  Lost Horizon
  14675, // 1937  The Awful Truth
  16515, // 1937  Captains Courageous
  22692, // 1937  A Star Is Born
  27973, // 1937  Dead End
  36652, // 1937  The Good Earth
  43864, // 1937  Stage Door
  61647, // 1937  One Hundred Men and a Girl
  78734, // 1937  In Old Chicago
  777, // 1938  Grand Illusion
  1976, // 1938  Jezebel
  10907, // 1938  The Adventures of Robin Hood
  25016, // 1938  Pygmalion
  42390, // 1938  Boys Town
  43155, // 1938  Test Pilot
  43839, // 1938  Alexander's Ragtime Band
  67880, // 1938  Four Daughters
  84090, // 1938  The Citadel
  630, // 1939  The Wizard of Oz
  995, // 1939  Stagecoach
  1859, // 1939  Ninotchka
  3083, // 1939  Mr. Smith Goes to Washington
  3084, // 1939  Wuthering Heights
  27972, // 1939  Dark Victory
  42852, // 1939  Goodbye, Mr. Chips
  43739, // 1939  Love Affair
  51802, // 1939  Of Mice and Men
  596, // 1940  The Grapes of Wrath
  914, // 1940  The Great Dictator
  981, // 1940  The Philadelphia Story
  17801, // 1940  The Letter
  23283, // 1940  Our Town
  25670, // 1940  Foreign Correspondent
  43807, // 1940  All This, and Heaven Too
  52859, // 1940  The Long Voyage Home
  77744, // 1940  Kitty Foyle
  15, // 1941  Citizen Kane
  963, // 1941  The Maltese Falcon
  11462, // 1941  Suspicion
  16442, // 1941  Sergeant York
  38914, // 1941  Here Comes Mr. Jordan
  43802, // 1941  The Little Foxes
  51395, // 1941  Hold Back the Dawn
  84086, // 1941  One Foot in Heaven
  84087, // 1941  Blossoms in the Dust
  965, // 1942  The Magnificent Ambersons
  3087, // 1942  Yankee Doodle Dandy
  19140, // 1942  The Pride of the Yankees
  21735, // 1942  49th Parallel
  22387, // 1942  Random Harvest
  23159, // 1942  The Talk of the Town
  43786, // 1942  Wake Island
  53779, // 1942  Kings Row
  84085, // 1942  The Pied Piper
  980, // 1943  The Ox-Bow Incident
  18727, // 1943  Heaven Can Wait
  27854, // 1943  For Whom the Bell Tolls
  28093, // 1943  In Which We Serve
  37631, // 1943  Madame Curie
  43516, // 1943  The Song of Bernadette
  48993, // 1943  The Human Comedy
  68440, // 1943  Watch on the Rhine
  80616, // 1943  The More the Merrier
  996, // 1944  Double Indemnity
  13528, // 1944  Gaslight
  42401, // 1944  Since You Went Away
  84084, // 1944  Wilson
  3309, // 1945  Mildred Pierce
  4174, // 1945  Spellbound
  17889, // 1945  Anchors Aweigh
  32430, // 1945  The Bells of St. Mary's
  1585, // 1946  It's a Wonderful Life
  19049, // 1946  The Yearling
  22638, // 1946  Henry V
  56135, // 1946  The Razor's Edge
  11881, // 1947  Miracle on 34th Street
  14320, // 1947  Great Expectations
  19490, // 1947  The Bishop's Wife
  28120, // 1947  Crossfire
  3090, // 1948  The Treasure of the Sierra Madre
  19542, // 1948  The Red Shoes
  62000, // 1948  Johnny Belinda
  62694, // 1948  The Snake Pit
  15497, // 1949  Twelve O'Clock High
  28571, // 1949  The Heiress
  31623, // 1949  Battleground
  45578, // 1949  A Letter to Three Wives
  599, // 1950  Sunset Boulevard
  20758, // 1950  Father of the Bride
  24481, // 1950  Born Yesterday
  43388, // 1950  King Solomon's Mines
  702, // 1951  A Streetcar Named Desire
  4461, // 1951  Decision Before Dawn
  11620, // 1951  Quo Vadis
  25673, // 1951  A Place in the Sun
  288, // 1952  High Noon
  3109, // 1952  The Quiet Man
  10910, // 1952  Moulin Rouge
  26175, // 1952  Ivanhoe
  804, // 1953  Roman Holiday
  3110, // 1953  Shane
  18019, // 1953  Julius Caesar
  29912, // 1953  The Robe
  2438, // 1954  The Country Girl
  10178, // 1954  The Caine Mutiny
  16563, // 1954  Seven Brides for Seven Brothers
  41503, // 1954  Three Coins in the Fountain
  37853, // 1955  Mister Roberts
  39940, // 1955  Picnic
  53879, // 1955  Love Is a Many-Splendored Thing
  65550, // 1955  The Rose Tattoo
  1712, // 1956  Giant
  6844, // 1956  The Ten Commandments
  16520, // 1956  The King and I
  43258, // 1956  Friendly Persuasion
  389, // 1957  12 Angry Men
  37257, // 1957  Witness for the Prosecution
  40885, // 1957  Sayonara
  43236, // 1957  Peyton Place
  261, // 1958  Cat on a Hot Tin Roof
  11414, // 1958  The Defiant Ones
  16347, // 1958  Auntie Mame
  43136, // 1958  Separate Tables
  93, // 1959  Anatomy of a Murder
  2576, // 1959  The Diary of Anne Frank
  27029, // 1959  The Nun's Story
  43103, // 1959  Room at the Top
  11209, // 1960  The Alamo
  22013, // 1960  Elmer Gantry
  43047, // 1960  The Sundowners
  53939, // 1960  Sons and Lovers
  821, // 1961  Judgment at Nuremberg
  990, // 1961  The Hustler
  10911, // 1961  The Guns of Navarone
  84050, // 1961  Fanny
  595, // 1962  To Kill a Mockingbird
  9289, // 1962  The Longest Day
  11085, // 1962  Mutiny on the Bounty
  13671, // 1962  The Music Man
  8095, // 1963  Cleopatra
  11897, // 1963  How the West Was Won
  38805, // 1963  Lilies of the Field
  47249, // 1963  America America
  433, // 1964  Mary Poppins
  935, // 1964  Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb
  10604, // 1964  Zorba the Greek
  15421, // 1964  Becket
  907, // 1965  Doctor Zhivago
  24134, // 1965  Darling
  30080, // 1965  Ship of Fools
  42731, // 1965  A Thousand Clowns
  396, // 1966  Who's Afraid of Virginia Woolf?
  5923, // 1966  The Sand Pebbles
  15598, // 1966  Alfie
  31918, // 1966  The Russians Are Coming, the Russians Are Coming
  475, // 1967  Bonnie and Clyde
  1879, // 1967  Guess Who's Coming to Dinner
  16081, // 1967  Doctor Dolittle
  37247, // 1967  The Graduate
  6003, // 1968  Romeo and Juliet
  16085, // 1968  Funny Girl
  18988, // 1968  The Lion in Winter
  42635, // 1968  Rachel, Rachel
  642, // 1969  Butch Cassidy and the Sundance Kid
  2721, // 1969  Z
  14030, // 1969  Hello, Dolly!
  22522, // 1969  Anne of the Thousand Days
  651, // 1970  MASH
  9062, // 1970  Love Story
  10671, // 1970  Airport
  26617, // 1970  Five Easy Pieces
  185, // 1971  A Clockwork Orange
  14811, // 1971  Fiddler on the Roof
  25188, // 1971  The Last Picture Show
  38646, // 1971  Nicholas and Alexandra
  10669, // 1972  Deliverance
  10784, // 1972  Cabaret
  40732, // 1972  The Emigrants
  42489, // 1972  Sounder
  838, // 1973  American Graffiti
  9552, // 1973  The Exorcist
  10238, // 1973  Cries and Whispers
  42458, // 1973  A Touch of Class
  592, // 1974  The Conversation
  829, // 1974  Chinatown
  5919, // 1974  The Towering Inferno
  27094, // 1974  Lenny
  578, // 1975  Jaws
  968, // 1975  Dog Day Afternoon
  3121, // 1975  Nashville
  3175, // 1975  Barry Lyndon
  103, // 1976  Taxi Driver
  891, // 1976  All the President's Men
  10774, // 1976  Network
  42232, // 1976  Bound for Glory
  11, // 1977  Star Wars
  14741, // 1977  The Goodbye Girl
  42222, // 1977  Julia
  61280, // 1977  The Turning Point
  11327, // 1978  Midnight Express
  12185, // 1978  Heaven Can Wait
  31657, // 1978  Coming Home
  38731, // 1978  An Unmarried Woman
  28, // 1979  Apocalypse Now
  16858, // 1979  All That Jazz
  20283, // 1979  Breaking Away
  40842, // 1979  Norma Rae
  1578, // 1980  Raging Bull
  1955, // 1980  The Elephant Man
  11121, // 1980  Tess
  16769, // 1980  Coal Miner's Daughter
  85, // 1981  Raiders of the Lost Ark
  11816, // 1981  On Golden Pond
  18254, // 1981  Reds
  23954, // 1981  Atlantic City
  601, // 1982  E.T. the Extra-Terrestrial
  9576, // 1982  Tootsie
  15600, // 1982  Missing
  24226, // 1982  The Verdict
  9549, // 1983  The Right Stuff
  12560, // 1983  The Big Chill
  42121, // 1983  Tender Mercies
  42122, // 1983  The Dresser
  625, // 1984  The Killing Fields
  13681, // 1984  Places in the Heart
  15927, // 1984  A Passage to India
  26522, // 1984  A Soldier's Story
  873, // 1985  The Color Purple
  2075, // 1985  Prizzi's Honor
  9281, // 1985  Witness
  11703, // 1985  Kiss of the Spider Woman
  1890, // 1986  Children of a Lesser God
  5143, // 1986  Hannah and Her Sisters
  11257, // 1986  A Room with a View
  11416, // 1986  The Mission
  2039, // 1987  Moonstruck
  10998, // 1987  Fatal Attraction
  12626, // 1987  Broadcast News
  32054, // 1987  Hope and Glory
  859, // 1988  Dangerous Liaisons
  1632, // 1988  Mississippi Burning
  3525, // 1988  Working Girl
  31052, // 1988  The Accidental Tourist
  207, // 1989  Dead Poets Society
  2323, // 1989  Field of Dreams
  2604, // 1989  Born on the Fourth of July
  10161, // 1989  My Left Foot
  242, // 1990  The Godfather Part III
  251, // 1990  Ghost
  769, // 1990  Goodfellas
  11005, // 1990  Awakenings
  820, // 1991  JFK
  10020, // 1991  Beauty and the Beast
  10333, // 1991  The Prince of Tides
  10337, // 1991  Bugsy
  881, // 1992  A Few Good Men
  8293, // 1992  Howards End
  9475, // 1992  Scent of a Woman
  11386, // 1992  The Crying Game
  713, // 1993  The Piano
  1245, // 1993  The Remains of the Day
  5503, // 1993  The Fugitive
  7984, // 1993  In the Name of the Father
  278, // 1994  The Shawshank Redemption
  680, // 1994  Pulp Fiction
  712, // 1994  Four Weddings and a Funeral
  11450, // 1994  Quiz Show
  568, // 1995  Apollo 13
  4584, // 1995  Sense and Sensibility
  9598, // 1995  Babe
  11010, // 1995  Il Postino
  275, // 1996  Fargo
  7863, // 1996  Shine
  9390, // 1996  Jerry Maguire
  11159, // 1996  Secrets & Lies
  489, // 1997  Good Will Hunting
  2118, // 1997  L.A. Confidential
  2898, // 1997  As Good as It Gets
  9427, // 1997  The Full Monty
  637, // 1998  Life Is Beautiful
  857, // 1998  Saving Private Ryan
  4518, // 1998  Elizabeth
  8741, // 1998  The Thin Red Line
  497, // 1999  The Green Mile
  745, // 1999  The Sixth Sense
  1715, // 1999  The Cider House Rules
  9008, // 1999  The Insider
  146, // 2000  Crouching Tiger, Hidden Dragon
  392, // 2000  Chocolat
  462, // 2000  Erin Brockovich
  1900, // 2000  Traffic
  120, // 2001  The Lord of the Rings: The Fellowship of the Ring
  824, // 2001  Moulin Rouge!
  1999, // 2001  In the Bedroom
  5279, // 2001  Gosford Park
  121, // 2002  The Lord of the Rings: The Two Towers
  423, // 2002  The Pianist
  590, // 2002  The Hours
  3131, // 2002  Gangs of New York
  153, // 2003  Lost in Translation
  322, // 2003  Mystic River
  4464, // 2003  Seabiscuit
  8619, // 2003  Master and Commander: The Far Side of the World
  866, // 2004  Finding Neverland
  1677, // 2004  Ray
  2567, // 2004  The Aviator
  9675, // 2004  Sideways
  142, // 2005  Brokeback Mountain
  398, // 2005  Capote
  612, // 2005  Munich
  3291, // 2005  Good Night, and Good Luck
  773, // 2006  Little Miss Sunshine
  1164, // 2006  Babel
  1165, // 2006  The Queen
  1251, // 2006  Letters from Iwo Jima
  4347, // 2007  Atonement
  4566, // 2007  Michael Clayton
  7326, // 2007  Juno
  7345, // 2007  There Will Be Blood
  4922, // 2008  The Curious Case of Benjamin Button
  8055, // 2008  The Reader
  10139, // 2008  Milk
  11499, // 2008  Frost/Nixon
  12573, // 2009  A Serious Man
  14160, // 2009  Up
  16869, // 2009  Inglourious Basterds
  17654, // 2009  District 9
  19995, // 2009  Avatar
  22881, // 2009  The Blind Side
  22947, // 2009  Up in the Air
  24684, // 2009  An Education
  25793, // 2009  Precious: Based on the Novel "Push" by Sapphire
  10193, // 2010  Toy Story 3
  27205, // 2010  Inception
  37799, // 2010  The Social Network
  39013, // 2010  Winter's Bone
  39781, // 2010  The Kids Are All Right
  44115, // 2010  127 Hours
  44214, // 2010  Black Swan
  44264, // 2010  True Grit
  45317, // 2010  The Fighter
  8967, // 2011  The Tree of Life
  44826, // 2011  Hugo
  50014, // 2011  The Help
  57212, // 2011  War Horse
  59436, // 2011  Midnight in Paris
  60308, // 2011  Moneyball
  64685, // 2011  Extremely Loud & Incredibly Close
  65057, // 2011  The Descendants
  68718, // 2012  Django Unchained
  72976, // 2012  Lincoln
  82693, // 2012  Silver Linings Playbook
  82695, // 2012  Les Misérables
  84175, // 2012  Beasts of the Southern Wild
  86837, // 2012  Amour
  87827, // 2012  Life of Pi
  97630, // 2012  Zero Dark Thirty
  49047, // 2013  Gravity
  106646, // 2013  The Wolf of Wall Street
  109424, // 2013  Captain Phillips
  129670, // 2013  Nebraska
  152532, // 2013  Dallas Buyers Club
  152601, // 2013  Her
  168672, // 2013  American Hustle
  205220, // 2013  Philomena
  85350, // 2014  Boyhood
  120467, // 2014  The Grand Budapest Hotel
  190859, // 2014  American Sniper
  205596, // 2014  The Imitation Game
  244786, // 2014  Whiplash
  266856, // 2014  The Theory of Everything
  273895, // 2014  Selma
  76341, // 2015  Mad Max: Fury Road
  167073, // 2015  Brooklyn
  264644, // 2015  Room
  281957, // 2015  The Revenant
  286217, // 2015  The Martian
  296098, // 2015  Bridge of Spies
  318846, // 2015  The Big Short
  313369, // 2016  La La Land
  324786, // 2016  Hacksaw Ridge
  329865, // 2016  Arrival
  334541, // 2016  Manchester by the Sea
  334543, // 2016  Lion
  338766, // 2016  Hell or High Water
  381284, // 2016  Hidden Figures
  393457, // 2016  Fences
  359940, // 2017  Three Billboards Outside Ebbing, Missouri
  374720, // 2017  Dunkirk
  391713, // 2017  Lady Bird
  398818, // 2017  Call Me by Your Name
  399404, // 2017  Darkest Hour
  400617, // 2017  Phantom Thread
  419430, // 2017  Get Out
  446354, // 2017  The Post
  284054, // 2018  Black Panther
  332562, // 2018  A Star Is Born
  375262, // 2018  The Favourite
  424694, // 2018  Bohemian Rhapsody
  426426, // 2018  Roma
  429197, // 2018  Vice
  487558, // 2018  BlacKkKlansman
  331482, // 2019  Little Women
  359724, // 2019  Ford v Ferrari
  398978, // 2019  The Irishman
  466272, // 2019  Once Upon a Time in Hollywood
  475557, // 2019  Joker
  492188, // 2019  Marriage Story
  515001, // 2019  Jojo Rabbit
  530915, // 2019  1917
  502033, // 2020  Sound of Metal
  556984, // 2020  The Trial of the Chicago 7
  582014, // 2020  Promising Young Woman
  583406, // 2020  Judas and the Black Messiah
  600354, // 2020  The Father
  614560, // 2020  Mank
  615643, // 2020  Minari
  438631, // 2021  Dune
  511809, // 2021  West Side Story
  597208, // 2021  Nightmare Alley
  600583, // 2021  The Power of the Dog
  614917, // 2021  King Richard
  646380, // 2021  Don't Look Up
  718032, // 2021  Licorice Pizza
  758866, // 2021  Drive My Car
  777270, // 2021  Belfast
]);

/** Golden Globe film (drama + musical/comedy) — VINCITORI. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  43516, // 1943  The Song of Bernadette
  17661, // 1944  Going My Way
  28580, // 1945  The Lost Weekend
  887, // 1946  The Best Years of Our Lives
  33667, // 1947  Gentleman's Agreement
  3090, // 1948  The Treasure of the Sierra Madre
  62000, // 1948  Johnny Belinda
  25430, // 1949  All the King's Men
  599, // 1950  Sunset Boulevard
  2769, // 1951  An American in Paris
  25673, // 1951  A Place in the Sun
  27191, // 1952  The Greatest Show on Earth
  65787, // 1952  With a Song in My Heart
  29912, // 1953  The Robe
  654, // 1954  On the Waterfront
  51044, // 1954  Carmen Jones
  220, // 1955  East of Eden
  4825, // 1955  Guys and Dolls
  2897, // 1956  Around the World in 80 Days
  16520, // 1956  The King and I
  826, // 1957  The Bridge on the River Kwai
  43232, // 1957  Les Girls
  11414, // 1958  The Defiant Ones
  16347, // 1958  Auntie Mame
  239, // 1959  Some Like It Hot
  665, // 1959  Ben-Hur
  284, // 1960  The Apartment
  967, // 1960  Spartacus
  10911, // 1961  The Guns of Navarone
  158800, // 1961  A Majority of One
  947, // 1962  Lawrence of Arabia
  12708, // 1962  That Touch of Mink
  3010, // 1963  The Cardinal
  5769, // 1963  Tom Jones
  11113, // 1964  My Fair Lady
  15421, // 1964  Becket
  907, // 1965  Doctor Zhivago
  15121, // 1965  The Sound of Music
  874, // 1966  A Man for All Seasons
  31918, // 1966  The Russians Are Coming, the Russians Are Coming
  10633, // 1967  In the Heat of the Night
  37247, // 1967  The Graduate
  17917, // 1968  Oliver!
  18988, // 1968  The Lion in Winter
  22522, // 1969  Anne of the Thousand Days
  30298, // 1969  The Secret of Santa Vittoria
  651, // 1970  MASH
  9062, // 1970  Love Story
  1051, // 1971  The French Connection
  14811, // 1971  Fiddler on the Roof
  238, // 1972  The Godfather
  10784, // 1972  Cabaret
  838, // 1973  American Graffiti
  9552, // 1973  The Exorcist
  829, // 1974  Chinatown
  4985, // 1974  The Longest Yard
  510, // 1975  One Flew Over the Cuckoo's Nest
  16561, // 1975  The Sunshine Boys
  1366, // 1976  Rocky
  19610, // 1976  A Star Is Born
  14741, // 1977  The Goodbye Girl
  61280, // 1977  The Turning Point
  11327, // 1978  Midnight Express
  12185, // 1978  Heaven Can Wait
  12102, // 1979  Kramer vs. Kramer
  20283, // 1979  Breaking Away
  16619, // 1980  Ordinary People
  16769, // 1980  Coal Miner's Daughter
  11816, // 1981  On Golden Pond
  13665, // 1981  Arthur
  601, // 1982  E.T. the Extra-Terrestrial
  9576, // 1982  Tootsie
  10269, // 1983  Yentl
  11050, // 1983  Terms of Endearment
  279, // 1984  Amadeus
  9326, // 1984  Romancing the Stone
  606, // 1985  Out of Africa
  2075, // 1985  Prizzi's Honor
  792, // 1986  Platoon
  5143, // 1986  Hannah and Her Sisters
  746, // 1987  The Last Emperor
  32054, // 1987  Hope and Glory
  380, // 1988  Rain Man
  3525, // 1988  Working Girl
  403, // 1989  Driving Miss Daisy
  2604, // 1989  Born on the Fourth of July
  581, // 1990  Dances with Wolves
  12157, // 1990  Green Card
  10020, // 1991  Beauty and the Beast
  10337, // 1991  Bugsy
  9475, // 1992  Scent of a Woman
  10403, // 1992  The Player
  424, // 1993  Schindler's List
  788, // 1993  Mrs. Doubtfire
  13, // 1994  Forrest Gump
  8587, // 1994  The Lion King
  4584, // 1995  Sense and Sensibility
  9598, // 1995  Babe
  409, // 1996  The English Patient
  8818, // 1996  Evita
  597, // 1997  Titanic
  2898, // 1997  As Good as It Gets
  857, // 1998  Saving Private Ryan
  1934, // 1998  Shakespeare in Love
  14, // 1999  American Beauty
  863, // 1999  Toy Story 2
  98, // 2000  Gladiator
  786, // 2000  Almost Famous
  453, // 2001  A Beautiful Mind
  824, // 2001  Moulin Rouge!
  590, // 2002  The Hours
  1574, // 2002  Chicago
  122, // 2003  The Lord of the Rings: The Return of the King
  153, // 2003  Lost in Translation
  2567, // 2004  The Aviator
  9675, // 2004  Sideways
  69, // 2005  Walk the Line
  142, // 2005  Brokeback Mountain
  1125, // 2006  Dreamgirls
  1164, // 2006  Babel
  4347, // 2007  Atonement
  13885, // 2007  Sweeney Todd: The Demon Barber of Fleet Street
  5038, // 2008  Vicky Cristina Barcelona
  12405, // 2008  Slumdog Millionaire
  18785, // 2009  The Hangover
  19995, // 2009  Avatar
  37799, // 2010  The Social Network
  39781, // 2010  The Kids Are All Right
  65057, // 2011  The Descendants
  74643, // 2011  The Artist
  68734, // 2012  Argo
  82695, // 2012  Les Misérables
  76203, // 2013  12 Years a Slave
  168672, // 2013  American Hustle
  85350, // 2014  Boyhood
  120467, // 2014  The Grand Budapest Hotel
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
  // Storico 2026-12-24 (primo anno in elenco)
  120481, // 1949  Come to the Stable
  705, // 1950  All About Eve
  11787, // 1950  Harvey
  24481, // 1950  Born Yesterday
  43386, // 1950  Cyrano de Bergerac
  702, // 1951  A Streetcar Named Desire
  11620, // 1951  Quo Vadis
  20853, // 1951  Detective Story
  109258, // 1951  Bright Victory
  288, // 1952  High Noon
  872, // 1952  Singin' in the Rain
  16618, // 1952  Hans Christian Andersen
  38417, // 1952  The Thief
  43365, // 1952  Stars and Stripes Forever
  43375, // 1952  I'll See You in My Dreams
  84214, // 1952  Come Back, Little Sheba
  178587, // 1952  The Happy Time
  1712, // 1956  Giant
  11706, // 1956  War and Peace
  24010, // 1956  Bus Stop
  29592, // 1956  Lust for Life
  43311, // 1956  The Opposite Sex
  43313, // 1956  The Teahouse of the August Moon
  43542, // 1956  The Rainmaker
  78331, // 1956  The Solid Gold Cadillac
  389, // 1957  12 Angry Men
  18299, // 1957  Love in the Afternoon
  33734, // 1957  Pal Joey
  37257, // 1957  Witness for the Prosecution
  40885, // 1957  Sayonara
  43239, // 1957  Silk Stockings
  93528, // 1957  Wild Is the Wind
  109441, // 1957  Don't Go Near the Water
  261, // 1958  Cat on a Hot Tin Roof
  2006, // 1958  Bell, Book and Candle
  22874, // 1958  Indiscreet
  28577, // 1958  I Want to Live!
  43136, // 1958  Separate Tables
  114060, // 1958  Me and the Colonel
  121250, // 1958  Home Before Dark
  225943, // 1958  The Perfect Furlough
  93, // 1959  Anatomy of a Murder
  2576, // 1959  The Diary of Anne Frank
  4952, // 1959  Pillow Talk
  9660, // 1959  Operation Petticoat
  27029, // 1959  The Nun's Story
  35412, // 1959  On the Beach
  105406, // 1959  Who Was That Lady?
  121234, // 1959  But Not for Me
  1908, // 1960  Inherit the Wind
  22013, // 1960  Elmer Gantry
  25495, // 1960  Our Man in Havana
  25767, // 1960  The Grass Is Greener
  38151, // 1960  It Started in Naples
  39219, // 1960  The Facts of Life
  53939, // 1960  Sons and Lovers
  72354, // 1960  Sunrise at Campobello
  164, // 1961  Breakfast at Tiffany's
  248, // 1961  Pocketful of Miracles
  430, // 1961  One, Two, Three
  821, // 1961  Judgment at Nuremberg
  16638, // 1961  El Cid
  19186, // 1961  The Parent Trap
  28569, // 1961  Splendor in the Grass
  84050, // 1961  Fanny
  595, // 1962  To Kill a Mockingbird
  1162, // 1962  The Miracle Worker
  9289, // 1962  The Longest Day
  11085, // 1962  Mutiny on the Bounty
  32488, // 1962  Days of Wine and Roses
  35057, // 1962  Boys' Night Out
  35806, // 1962  Freud: The Secret Passion
  43007, // 1962  Period of Adjustment
  46081, // 1962  If a Man Answers
  67377, // 1962  The Best of Enemies
  111683, // 1962  Hemingway's Adventures of a Young Man
  118955, // 1962  The Chapman Report
  183247, // 1962  Lisa
  2690, // 1963  Irma la Douce
  5925, // 1963  The Great Escape
  8095, // 1963  Cleopatra
  11576, // 1963  It's a Mad, Mad, Mad, Mad World
  24748, // 1963  Hud
  25167, // 1963  Bye Bye Birdie
  33728, // 1963  Captain Newman, M.D.
  38805, // 1963  Lilies of the Field
  43750, // 1963  Under the Yum Yum Tree
  47249, // 1963  America America
  85640, // 1963  The Caretakers
  107231, // 1963  A Ticklish Affair
  433, // 1964  Mary Poppins
  10604, // 1964  Zorba the Greek
  14703, // 1964  The Night of the Iguana
  19662, // 1964  The World of Henry Orient
  30295, // 1964  Father Goose
  42797, // 1964  The Unsinkable Molly Brown
  66022, // 1964  The Chalk Garden
  101226, // 1964  Dear Heart
  10243, // 1965  The Flight of the Phoenix
  10338, // 1965  Those Magnificent Men in their Flying Machines
  11575, // 1965  The Great Race
  11694, // 1965  Cat Ballou
  30080, // 1965  Ship of Fools
  33364, // 1965  A Patch of Blue
  42731, // 1965  A Thousand Clowns
  42740, // 1965  The Collector
  396, // 1966  Who's Afraid of Virginia Woolf?
  5923, // 1966  The Sand Pebbles
  15347, // 1966  Born Free
  17768, // 1966  A Funny Thing Happened on the Way to the Forum
  22383, // 1966  The Professionals
  28270, // 1966  Gambit
  42728, // 1966  You're a Big Boy Now
  91422, // 1966  Not with My Wife, You Don't!
  475, // 1967  Bonnie and Clyde
  1879, // 1967  Guess Who's Coming to Dinner
  3469, // 1967  Far from the Madding Crowd
  16081, // 1967  Doctor Dolittle
  18900, // 1967  In Cold Blood
  18978, // 1967  Camelot
  25560, // 1967  The Taming of the Shrew
  32489, // 1967  Thoroughly Modern Millie
  11356, // 1968  The Odd Couple
  16085, // 1968  Funny Girl
  17665, // 1968  The Shoes of the Fisherman
  22176, // 1968  The Heart Is a Lonely Hunter
  27983, // 1968  Yours, Mine and Ours
  29146, // 1968  CHAЯLY
  42622, // 1968  Finian's Rainbow
  87267, // 1968  The Fixer
  642, // 1969  Butch Cassidy and the Sundance Kid
  3116, // 1969  Midnight Cowboy
  5179, // 1969  The Prime of Miss Jean Brodie
  14030, // 1969  Hello, Dolly!
  20391, // 1969  Paint Your Wagon
  28145, // 1969  They Shoot Horses, Don't They?
  28289, // 1969  Cactus Flower
  42604, // 1969  Goodbye, Columbus
  10671, // 1970  Airport
  11202, // 1970  Patton
  13765, // 1970  Scrooge
  26617, // 1970  Five Easy Pieces
  31677, // 1970  Diary of a Mad Housewife
  42586, // 1970  Darling Lili
  42593, // 1970  Lovers and Other Strangers
  92283, // 1970  I Never Sang for My Father
  185, // 1971  A Clockwork Orange
  25188, // 1971  The Last Picture Show
  31515, // 1971  The Boy Friend
  36850, // 1971  A New Leaf
  41357, // 1971  Summer of ‘42
  42514, // 1971  Plaza Suite
  46067, // 1971  Mary, Queen of Scots
  76002, // 1971  Kotch
  551, // 1972  The Poseidon Adventure
  573, // 1972  Frenzy
  993, // 1972  Sleuth
  5183, // 1972  Travels with My Aunt
  10669, // 1972  Deliverance
  12530, // 1972  Avanti!
  14902, // 1972  1776
  55106, // 1972  Butterflies Are Free
  1643, // 1973  Last Tango in Paris
  4909, // 1973  The Day of the Jackal
  9040, // 1973  Serpico
  11293, // 1973  Paper Moon
  12545, // 1973  Jesus Christ Superstar
  38714, // 1973  Save the Tiger
  42458, // 1973  A Touch of Class
  42473, // 1973  Tom Sawyer
  84847, // 1973  Cinderella Liberty
  240, // 1974  The Godfather Part II
  592, // 1974  The Conversation
  987, // 1974  The Front Page
  2926, // 1974  The Three Musketeers
  11123, // 1974  Earthquake
  29845, // 1974  A Woman Under the Influence
  37627, // 1974  The Little Prince
  42448, // 1974  Harry and Tonto
  578, // 1975  Jaws
  968, // 1975  Dog Day Afternoon
  3121, // 1975  Nashville
  3175, // 1975  Barry Lyndon
  11326, // 1975  Tommy
  11843, // 1975  The Return of the Pink Panther
  31121, // 1975  Shampoo
  39282, // 1975  Funny Lady
  891, // 1976  All the President's Men
  8446, // 1976  Bugsy Malone
  10774, // 1976  Network
  10970, // 1976  Silent Movie
  12268, // 1976  The Pink Panther Strikes Again
  42232, // 1976  Bound for Glory
  63848, // 1976  The Ritz
  75641, // 1976  Voyage of the Damned
  11, // 1977  Star Wars
  703, // 1977  Annie Hall
  840, // 1977  Close Encounters of the Third Kind
  11009, // 1977  Saturday Night Fever
  12535, // 1977  High Anxiety
  12637, // 1977  New York, New York
  42222, // 1977  Julia
  66092, // 1977  I Never Promised You a Rose Garden
  621, // 1978  Grease
  11778, // 1978  The Deer Hunter
  15659, // 1978  Foul Play
  16642, // 1978  Days of Heaven
  26686, // 1978  California Suite
  31657, // 1978  Coming Home
  38731, // 1978  An Unmarried Woman
  85420, // 1978  Movie Movie
  28, // 1979  Apocalypse Now
  696, // 1979  Manhattan
  988, // 1979  The China Syndrome
  9051, // 1979  10
  10322, // 1979  Being There
  10654, // 1979  Hair
  16323, // 1979  The Rose
  40842, // 1979  Norma Rae
  813, // 1980  Airplane!
  1578, // 1980  Raging Bull
  1955, // 1980  The Elephant Man
  3537, // 1980  Fame
  18910, // 1980  The Ninth Configuration
  38772, // 1980  Melvin and Howard
  42159, // 1980  The Idolmaker
  42160, // 1980  The Stunt Man
  12537, // 1981  The French Lieutenant's Woman
  17450, // 1981  Pennies from Heaven
  18254, // 1981  Reds
  25113, // 1981  The Four Seasons
  25566, // 1981  Ragtime
  27225, // 1981  S.O.B.
  32047, // 1981  Prince of the City
  76397, // 1981  Zoot Suit
  2623, // 1982  An Officer and a Gentleman
  12614, // 1982  Victor Victoria
  13776, // 1982  Diner
  15600, // 1982  Missing
  15764, // 1982  Sophie's Choice
  16363, // 1982  The Best Little Whorehouse in Texas
  24226, // 1982  The Verdict
  31044, // 1982  My Favorite Year
  535, // 1983  Flashdance
  1621, // 1983  Trading Places
  9549, // 1983  The Right Stuff
  11030, // 1983  Zelig
  12502, // 1983  Silkwood
  12560, // 1983  The Big Chill
  31944, // 1983  Reuben, Reuben
  42121, // 1983  Tender Mercies
  90, // 1984  Beverly Hills Cop
  620, // 1984  Ghostbusters
  625, // 1984  The Killing Fields
  2148, // 1984  The Cotton Club
  2619, // 1984  Splash
  13681, // 1984  Places in the Heart
  26522, // 1984  A Soldier's Story
  42094, // 1984  Micki & Maude
  105, // 1985  Back to the Future
  873, // 1985  The Color Purple
  1816, // 1985  A Chorus Line
  9281, // 1985  Witness
  10328, // 1985  Cocoon
  10849, // 1985  The Purple Rose of Cairo
  11703, // 1985  Kiss of the Spider Woman
  11893, // 1985  Runaway Train
  235, // 1986  Stand by Me
  1890, // 1986  Children of a Lesser God
  9671, // 1986  Crocodile Dundee
  9941, // 1986  Down and Out in Beverly Hills
  10002, // 1986  Mona Lisa
  10013, // 1986  Peggy Sue Got Married
  10776, // 1986  Little Shop of Horrors
  11257, // 1986  A Room with a View
  11416, // 1986  The Mission
  48259, // 1986  Crimes of the Heart
  88, // 1987  Dirty Dancing
  2039, // 1987  Moonstruck
  10110, // 1987  Empire of the Sun
  10998, // 1987  Fatal Attraction
  11215, // 1987  Baby Boom
  12506, // 1987  Cry Freedom
  12626, // 1987  Broadcast News
  16620, // 1987  La Bamba
  40634, // 1987  Nuts
  623, // 1988  A Fish Called Wanda
  856, // 1988  Who Framed Roger Rabbit
  1632, // 1988  Mississippi Burning
  2280, // 1988  Big
  9013, // 1988  Midnight Run
  10130, // 1988  Gorillas in the Mist
  10644, // 1988  The Unbearable Lightness of Being
  18197, // 1988  Running on Empty
  31052, // 1988  The Accidental Tourist
  35119, // 1988  A Cry in the Dark
  207, // 1989  Dead Poets Society
  249, // 1989  The War of the Roses
  639, // 1989  When Harry Met Sally...
  925, // 1989  Do the Right Thing
  9665, // 1989  Glory
  10144, // 1989  The Little Mermaid
  11562, // 1989  Crimes and Misdemeanors
  18683, // 1989  Shirley Valentine
  114, // 1990  Pretty Woman
  242, // 1990  The Godfather Part III
  251, // 1990  Ghost
  769, // 1990  Goodfellas
  771, // 1990  Home Alone
  2302, // 1990  Avalon
  8592, // 1990  Dick Tracy
  38718, // 1990  Reversal of Fortune
  177, // 1991  The Fisher King
  274, // 1991  The Silence of the Lambs
  820, // 1991  JFK
  1406, // 1991  City Slickers
  1541, // 1991  Thelma & Louise
  1633, // 1991  Fried Green Tomatoes
  10333, // 1991  The Prince of Tides
  11663, // 1991  The Commitments
  33, // 1992  Unforgiven
  812, // 1992  Aladdin
  881, // 1992  A Few Good Men
  2005, // 1992  Sister Act
  8293, // 1992  Howards End
  11386, // 1992  The Crying Game
  12518, // 1992  Honeymoon in Vegas
  26561, // 1992  Enchanted April
  713, // 1993  The Piano
  858, // 1993  Sleepless in Seattle
  1245, // 1993  The Remains of the Day
  7984, // 1993  In the Name of the Father
  10409, // 1993  Strictly Ballroom
  10436, // 1993  The Age of Innocence
  11566, // 1993  Dave
  11971, // 1993  Much Ado About Nothing
  522, // 1994  Ed Wood
  680, // 1994  Pulp Fiction
  712, // 1994  Four Weddings and a Funeral
  1945, // 1994  Nell
  2759, // 1994  The Adventures of Priscilla, Queen of the Desert
  3586, // 1994  Prêt-à-Porter
  4476, // 1994  Legends of the Fall
  11450, // 1994  Quiz Show
  197, // 1995  Braveheart
  451, // 1995  Leaving Las Vegas
  568, // 1995  Apollo 13
  688, // 1995  The Bridges of Madison County
  862, // 1995  Toy Story
  8012, // 1995  Get Shorty
  9087, // 1995  The American President
  11860, // 1995  Sabrina
  145, // 1996  Breaking the Waves
  275, // 1996  Fargo
  1630, // 1996  The People vs. Larry Flynt
  7863, // 1996  Shine
  9390, // 1996  Jerry Maguire
  9716, // 1996  Everyone Says I Love You
  11000, // 1996  The Birdcage
  11159, // 1996  Secrets & Lies
  489, // 1997  Good Will Hunting
  586, // 1997  Wag the Dog
  607, // 1997  Men in Black
  2118, // 1997  L.A. Confidential
  8874, // 1997  My Best Friend's Wedding
  9427, // 1997  The Full Monty
  11831, // 1997  Amistad
  16992, // 1997  The Boxer
  544, // 1998  There's Something About Mary
  547, // 1998  The Horse Whisperer
  1618, // 1998  Still Crazy
  3033, // 1998  Gods and Monsters
  4518, // 1998  Elizabeth
  9342, // 1998  The Mask of Zorro
  9452, // 1998  Bulworth
  10312, // 1998  Patch Adams
  37165, // 1998  The Truman Show
  492, // 1999  Being John Malkovich
  509, // 1999  Notting Hill
  1213, // 1999  The Talented Mr. Ripley
  1850, // 1999  Man on the Moon
  9008, // 1999  The Insider
  9535, // 1999  Analyze This
  10400, // 1999  The Hurricane
  20024, // 1999  The End of the Affair
  71, // 2000  Billy Elliot
  134, // 2000  O Brother, Where Art Thou?
  392, // 2000  Chocolat
  462, // 2000  Erin Brockovich
  1900, // 2000  Traffic
  7443, // 2000  Chicken Run
  11004, // 2000  Wonder Boys
  13785, // 2000  Best in Show
  17771, // 2000  Sunshine
  120, // 2001  The Lord of the Rings: The Fellowship of the Ring
  634, // 2001  Bridget Jones's Diary
  808, // 2001  Shrek
  1018, // 2001  Mulholland Drive
  1999, // 2001  In the Bedroom
  5279, // 2001  Gosford Park
  8835, // 2001  Legally Blonde
  10778, // 2001  The Man Who Wasn't There
  121, // 2002  The Lord of the Rings: The Two Towers
  245, // 2002  About a Boy
  423, // 2002  The Pianist
  2755, // 2002  About Schmidt
  2757, // 2002  Adaptation.
  3131, // 2002  Gangs of New York
  8346, // 2002  My Big Fat Greek Wedding
  29339, // 2002  Nicholas Nickleby
  12, // 2003  Finding Nemo
  322, // 2003  Mystic River
  455, // 2003  Bend It Like Beckham
  508, // 2003  Love Actually
  587, // 2003  Big Fish
  2289, // 2003  Cold Mountain
  4464, // 2003  Seabiscuit
  8619, // 2003  Master and Commander: The Far Side of the World
  38, // 2004  Eternal Sunshine of the Spotless Mind
  70, // 2004  Million Dollar Baby
  205, // 2004  Hotel Rwanda
  866, // 2004  Finding Neverland
  1677, // 2004  Ray
  2288, // 2004  Closer
  9806, // 2004  The Incredibles
  9833, // 2004  The Phantom of the Opera
  11184, // 2004  Kinsey
  59, // 2005  A History of Violence
  116, // 2005  Match Point
  1985, // 2005  The Constant Gardener
  3291, // 2005  Good Night, and Good Luck
  4348, // 2005  Pride & Prejudice
  9899, // 2005  The Producers
  10707, // 2005  The Squid and the Whale
  10773, // 2005  Mrs Henderson Presents
  350, // 2006  The Devil Wears Prada
  496, // 2006  Borat: Cultural Learnings of America for Make Benefit Glorious Nation of Kazakhstan
  773, // 2006  Little Miss Sunshine
  1165, // 2006  The Queen
  1422, // 2006  The Departed
  1440, // 2006  Little Children
  9388, // 2006  Thank You for Smoking
  10741, // 2006  Bobby
  2252, // 2007  Eastern Promises
  2976, // 2007  Hairspray
  4566, // 2007  Michael Clayton
  4688, // 2007  Across the Universe
  4982, // 2007  American Gangster
  6538, // 2007  Charlie Wilson's War
  6977, // 2007  No Country for Old Men
  7326, // 2007  Juno
  7345, // 2007  There Will Be Blood
  14047, // 2007  The Great Debaters
  4148, // 2008  Revolutionary Road
  4922, // 2008  The Curious Case of Benjamin Button
  4944, // 2008  Burn After Reading
  8055, // 2008  The Reader
  8321, // 2008  In Bruges
  10503, // 2008  Happy-Go-Lucky
  11499, // 2008  Frost/Nixon
  11631, // 2008  Mamma Mia!
  10197, // 2009  Nine
  12162, // 2009  The Hurt Locker
  16869, // 2009  Inglourious Basterds
  19913, // 2009  (500) Days of Summer
  22897, // 2009  It's Complicated
  22947, // 2009  Up in the Air
  24803, // 2009  Julie & Julia
  25793, // 2009  Precious
  12155, // 2010  Alice in Wonderland
  27205, // 2010  Inception
  37710, // 2010  The Tourist
  39514, // 2010  Red
  42297, // 2010  Burlesque
  44214, // 2010  Black Swan
  45269, // 2010  The King's Speech
  45317, // 2010  The Fighter
  10316, // 2011  The Ides of March
  40807, // 2011  50/50
  44826, // 2011  Hugo
  50014, // 2011  The Help
  55721, // 2011  Bridesmaids
  57212, // 2011  War Horse
  59436, // 2011  Midnight in Paris
  60308, // 2011  Moneyball
  75900, // 2011  My Week with Marilyn
  68718, // 2012  Django Unchained
  72976, // 2012  Lincoln
  74534, // 2012  The Best Exotic Marigold Hotel
  81025, // 2012  Salmon Fishing in the Yemen
  82693, // 2012  Silver Linings Playbook
  83666, // 2012  Moonrise Kingdom
  87827, // 2012  Life of Pi
  97630, // 2012  Zero Dark Thirty
  49047, // 2013  Gravity
  86829, // 2013  Inside Llewyn Davis
  96721, // 2013  Rush
  106646, // 2013  The Wolf of Wall Street
  109424, // 2013  Captain Phillips
  129670, // 2013  Nebraska
  152601, // 2013  Her
  205220, // 2013  Philomena
  87492, // 2014  Foxcatcher
  194662, // 2014  Birdman
  205596, // 2014  The Imitation Game
  224141, // 2014  Into the Woods
  234200, // 2014  Pride
  239563, // 2014  St. Vincent
  266856, // 2014  The Theory of Everything
  273895, // 2014  Selma
  238713, // 2015  Spy
  258480, // 2015  Carol
  264644, // 2015  Room
  274479, // 2015  Joy
  314365, // 2015  Spotlight
  318846, // 2015  The Big Short
  334543, // 2016  Lion
  371638, // 2017  The Disaster Artist
  398818, // 2017  Call Me by Your Name
  399055, // 2017  The Shape of Water
  419430, // 2017  Get Out
  284054, // 2018  Black Panther
  332562, // 2018  A Star Is Born
  429197, // 2018  Vice
  475557, // 2019  Joker
  492188, // 2019  Marriage Story
  556574, // 2020  Hamilton
  586101, // 2020  Music
  587792, // 2020  Palm Springs
  600354, // 2020  The Father
  611213, // 2020  The Prom
  438631, // 2021  Dune
  537116, // 2021  tick, tick... BOOM!
  646380, // 2021  Don't Look Up
  776503, // 2021  CODA
  76600, // 2022  Avatar: The Way of Water
  361743, // 2022  Top Gun: Maverick
  497828, // 2022  Triangle of Sadness
  614934, // 2022  Elvis
  615777, // 2022  Babylon
  817758, // 2022  Tár
  346698, // 2023  Barbie
  466420, // 2023  Killers of the Flower Moon
  523607, // 2023  Maestro
  964980, // 2023  Air
  402431, // 2024  Wicked
  693134, // 2024  Dune: Part Two
  933260, // 2024  The Substance
  1064213, // 2024  Anora
  1062722, // 2025  Frankenstein
  1220564, // 2025  The Secret Agent
  1233413, // 2025  Sinners
  1254808, // 2025  Nouvelle Vague
  1299655, // 2025  Blue Moon
  687163, // 2026  Project Hail Mary
  891621, // 2026  Wild Horse Nine
  950028, // 2026  The Invite
  1286656, // 2026  I Play Rocky
  1339713, // 2026  Obsession
  1368337, // 2026  The Odyssey
  1391239, // 2026  The Debut
  1401459, // 2026  Fjord
  1422041, // 2026  La bola negra
  1476614, // 2026  All of a Sudden
  1483525, // 2026  Possible Love
  1585239, // 2026  Club Kid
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
  // Storico 2026-12-24 (primo anno in elenco)
  1530, // 1961  My Three Sons
  26663, // 1961  What's My Line?
  250, // 1962  The Dick Powell Show
  453, // 1962  Mister Ed
  11515, // 1962  The Defenders
  2132, // 1963  The Dick Van Dyke Show
  14980, // 1963  The Richard Boone Show
  13489, // 1964  The Rogues
  210, // 1965  The Man from U.N.C.L.E.
  4899, // 1965  I Spy
  1027, // 1967  The Carol Burnett Show
  4357, // 1967  Mission: Impossible
  9895, // 1967  Rowan & Martin's Laugh-In
  2813, // 1969  Mannix
  3213, // 1969  Marcus Welby, M.D.
  4060, // 1970  Medical Center
  1922, // 1971  All in the Family
  873, // 1972  Columbo
  918, // 1972  MASH
  5021, // 1972  The Waltons
  492, // 1974  Upstairs, Downstairs
  645, // 1974  Rhoda
  3572, // 1974  Kojak
  3253, // 1975  Barney Miller
  14733, // 1976  Rich Man, Poor Man
  13555, // 1977  Roots
  480, // 1978  Lou Grant
  494, // 1978  Alice
  651, // 1978  60 Minutes
  2251, // 1978  Taxi
  13862, // 1980  Shōgun
  3769, // 1981  Dynasty
  3828, // 1981  Hill Street Blues
  27291, // 1981  East of Eden
  141, // 1982  Cheers
  1798, // 1982  Fame
  4951, // 1982  Brideshead Revisited
  13780, // 1983  The Thorn Birds
  484, // 1984  Murder, She Wrote
  1759, // 1984  The Cosby Show
  1678, // 1985  The Golden Girls
  3591, // 1985  The Jewel in the Crown
  732, // 1986  L.A. Law
  1448, // 1987  thirtysomething
  2706, // 1988  Roseanne
  3219, // 1988  Murphy Brown
  4500, // 1988  The Wonder Years
  32675, // 1988  War and Remembrance
  2294, // 1989  China Beach
  41692, // 1989  Lonesome Dove
  1920, // 1990  Twin Peaks
  4396, // 1991  Northern Exposure
  14266, // 1991  Brooklyn Bridge
  23540, // 1992  Sinatra
  194, // 1993  NYPD Blue
  1400, // 1993  Seinfeld
  500, // 1994  Mad About You
  4087, // 1994  The X-Files
  2702, // 1995  Cybill
  4266, // 1995  Party of Five
  155, // 1996  3rd Rock from the Sun
  1480, // 1997  Ally McBeal
  18898, // 1997  George Wallace
  3050, // 1998  The Practice
  3556, // 1998  From the Earth to the Moon
  105, // 1999  Sex and the City
  688, // 1999  The West Wing
  1398, // 1999  The Sopranos
  1274, // 2001  Six Feet Under
  1973, // 2001  24
  4613, // 2001  Band of Brothers
  1414, // 2002  The Shield
  4546, // 2002  Curb Your Enthusiasm
  2996, // 2003  The Office
  3750, // 2003  Nip/Tuck
  11245, // 2003  Angels in America
  693, // 2004  Desperate Housewives
  4607, // 2004  Lost
  1416, // 2005  Grey's Anatomy
  14968, // 2005  Empire Falls
  4626, // 2006  Ugly Betty
  13291, // 2006  Elizabeth I
  1104, // 2007  Mad Men
  2693, // 2007  Extras
  4608, // 2007  30 Rock
  15114, // 2008  John Adams
  1417, // 2009  Glee
  1421, // 2009  Modern Family
  1621, // 2010  Boardwalk Empire
  41693, // 2010  Carlos
  1407, // 2011  Homeland
  33907, // 2011  Downton Abbey
  1396, // 2012  Breaking Bad
  42282, // 2012  Girls
  48891, // 2013  Brooklyn Nine-Nine
  60622, // 2014  Fargo
  61463, // 2014  The Affair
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
  // Storico 2026-12-24 (primo anno in elenco)
  1018, // 1963  Bonanza
  1930, // 1963  The Beverly Hillbillies
  8615, // 1963  The Eleventh Hour
  10151, // 1963  The Jack Benny Program
  10534, // 1963  The Red Skelton Hour
  10952, // 1963  Rawhide
  1712, // 1964  The Munsters
  13140, // 1964  Wendy and Me
  13905, // 1964  12 O'Clock High
  4455, // 1965  Get Smart
  1925, // 1966  That Girl
  10083, // 1966  The Fugitive
  11912, // 1966  Run For Your Life
  1276, // 1967  Garrison's Gorillas
  12875, // 1967  The Dean Martin Show
  10094, // 1968  Julia
  10099, // 1968  The Doris Day Show
  11978, // 1968  The Name of the Game
  1825, // 1969  Love, American Style
  3783, // 1969  Room 222
  4003, // 1969  The Mod Squad
  9753, // 1969  The Governor & J.J.
  11275, // 1969  The Glen Campbell Goodtime Hour
  13249, // 1969  Bracken's World
  503, // 1970  Family Affair
  6137, // 1970  The Courtship of Eddie's Father
  13941, // 1970  The Partridge Family
  14268, // 1970  The Young Lawyers
  14346, // 1970  The Bold Ones: The Senator
  2962, // 1971  The Mary Tyler Moore Show
  10663, // 1971  The Flip Wilson Show
  10713, // 1971  O'Hara, U.S. Treasury
  1090, // 1972  The Sonny & Cher Comedy Hour
  1472, // 1972  Kung Fu
  2184, // 1972  Maude
  18752, // 1972  America
  2586, // 1973  Sanford and Son
  4529, // 1973  Cannon
  9844, // 1973  Hawkins
  9855, // 1973  Police Story
  2468, // 1974  The Streets of San Francisco
  1935, // 1975  Chico and the Man
  3216, // 1975  Baretta
  11667, // 1975  Petrocelli
  1781, // 1976  Little House on the Prairie
  3033, // 1976  Laverne & Shirley
  3382, // 1976  Charlie's Angels
  3845, // 1976  Happy Days
  10738, // 1976  Family
  25149, // 1976  Captains and the Kings
  1532, // 1977  Starsky and Hutch
  501, // 1978  Battlestar Galactica
  1823, // 1978  The Love Boat
  2686, // 1978  Three's Company
  15571, // 1978  Holocaust
  40, // 1979  Dallas
  954, // 1979  The Rockford Files
  4930, // 1979  Backstairs at the White House
  5608, // 1979  Centennial
  13436, // 1979  Roots: The Next Generations
  14768, // 1979  The Associates
  3162, // 1980  Hart to Hart
  3295, // 1980  Soap
  9769, // 1980  Vega$
  46321, // 1980  A Tale of Two Cities
  13397, // 1981  Masada
  21826, // 1981  Barbara Mandrell and the Mandrell Sisters
  31502, // 1981  Private Benjamin
  125703, // 1981  Murder in Texas
  734, // 1982  Magnum, P.I.
  10516, // 1982  Love, Sidney
  292042, // 1982  A Woman Called Golda
  3004, // 1983  Newhart
  4223, // 1983  Cagney & Lacey
  9995, // 1983  Buffalo Bill
  15800, // 1983  Kennedy
  42240, // 1983  The Winds of War
  30, // 1984  St. Elsewhere
  917, // 1984  Kate & Allie
  1964, // 1984  The Jeffersons
  496, // 1985  Family Ties
  1908, // 1985  Miami Vice
  1998, // 1985  Moonlighting
  20753, // 1986  Peter the Great
  29344, // 1986  Unnatural Causes
  47243, // 1986  Anastasia: The Mystery of Anna
  2397, // 1987  Beauty and the Beast
  2436, // 1987  Frank's Place
  9846, // 1987  Hooperman
  10756, // 1987  A Year in the Life
  47234, // 1987  Echoes in the Darkness
  6550, // 1988  Wiseguy
  31002, // 1988  Hemingway
  47231, // 1988  The Murder of Mary Phagan
  47510, // 1988  Jack the Ripper
  712, // 1989  Designing Women
  862, // 1989  In the Heat of the Night
  2823, // 1989  Empty Nest
  76558, // 1989  I Know My First Name is Steven
  210906, // 1989  Small Sacrifices
  4239, // 1990  Married... with Children
  29989, // 1990  The Kennedys of Massachusetts
  40224, // 1990  Family of Spies
  47439, // 1990  The Phantom of the Opera
  390, // 1991  Evening Shade
  549, // 1991  Law & Order
  2025, // 1991  Beverly Hills, 90210
  4565, // 1991  I'll Fly Away
  17228, // 1991  In a Child's Name
  118691, // 1991  Separate but Equal
  2722, // 1992  Homefront
  47301, // 1992  Jewels
  206, // 1993  Picket Fences
  661, // 1993  The Young Indiana Jones Chronicles
  1558, // 1993  Home Improvement
  2455, // 1993  Coach
  3452, // 1993  Frasier
  4324, // 1993  Dr. Quinn, Medicine Woman
  74902, // 1993  Heidi
  3394, // 1994  Grace Under Fire
  4588, // 1994  ER
  6467, // 1994  Chicago Hope
  1668, // 1995  Friends
  3222, // 1995  Murder One
  1915, // 1996  The Larry Sanders Show
  2359, // 1997  Spin City
  9687, // 1997  The Odyssey
  2822, // 1998  Felicity
  3461, // 1998  Dharma & Greg
  4576, // 1998  Just Shoot Me!
  9290, // 1998  The Temptations
  41691, // 1998  Merlin
  638, // 1999  Once and Again
  4454, // 1999  Will & Grace
  16133, // 1999  Joan of Arc
  1431, // 2000  CSI: Crime Scene Investigation
  2004, // 2000  Malcolm in the Middle
  7389, // 2000  Nuremberg
  303522, // 2000  On the Beach
  2046, // 2001  Alias
  21276, // 2001  Anne Frank: The Whole Story
  75577, // 2001  Life with Judy Garland: Me and My Shadows
  456, // 2002  The Simpsons
  2432, // 2002  Taken
  13729, // 2002  Shackleton
  1695, // 2003  Monk
  4589, // 2003  Arrested Development
  1406, // 2004  Deadwood
  1940, // 2004  Entourage
  22859, // 2004  American Family: Journey of Dreams
  186, // 2005  Weeds
  252, // 2005  Everybody Hates Chris
  1023, // 2005  Viva Blackpool
  1891, // 2005  Rome
  2288, // 2005  Prison Break
  2317, // 2005  My Name Is Earl
  2409, // 2005  Sleeper Cell
  4015, // 2005  Commander in Chief
  11099, // 2005  Into the West
  1639, // 2006  Heroes
  2316, // 2006  The Office
  2489, // 2006  Bleak House
  4392, // 2006  Big Love
  20056, // 2006  Broken Trail
  1215, // 2007  Californication
  1408, // 2007  House
  2942, // 2007  The Tudors
  4170, // 2007  Five Days
  4920, // 2007  Damages
  5314, // 2007  The Company
  5639, // 2007  Pushing Daisies
  6015, // 2007  The State Within
  1405, // 2008  Dexter
  10545, // 2008  True Blood
  14069, // 2008  In Treatment
  14264, // 2008  Cranford
  13561, // 2009  Little Dorrit
  1402, // 2010  The Walking Dead
  1418, // 2010  The Big Bang Theory
  1435, // 2010  The Good Wife
  16997, // 2010  The Pacific
  18053, // 2010  Nurse Jackie
  32406, // 2010  The Big C
  33234, // 2010  The Pillars of the Earth
  1413, // 2011  American Horror Story
  1420, // 2011  New Girl
  31841, // 2011  Episodes
  34594, // 2011  Enlightened
  38922, // 2011  Boss
  39468, // 2011  Mildred Pierce
  39718, // 2011  The Hour
  15621, // 2012  The Newsroom
  39325, // 2012  Smash
  43016, // 2012  Hatfields & McCoys
  43121, // 2012  Political Animals
  1425, // 2013  House of Cards
  8592, // 2013  Parks and Recreation
  46638, // 2013  Top of the Lake
  46657, // 2013  Dancing on the Edge
  57092, // 2013  The White Queen
  58937, // 2013  Masters of Sex
  1424, // 2014  Orange Is the New Black
  46648, // 2014  True Detective
  61418, // 2014  Jane the Virgin
  61555, // 2014  The Missing
  61585, // 2014  Olive Kitteridge
  61733, // 2015  Empire
  61859, // 2016  The Night Manager
  69851, // 2017  Feud: Bette and Joan
  71769, // 2018  The Alienist
  80307, // 2018  Bodyguard
  91275, // 2019  Unbelievable
  96677, // 2021  Lupin
  113988, // 2022  Dahmer – Monster: The Jeffrey Dahmer Story
  95555, // 2023  Daisy Jones & the Six
  203857, // 2023  The Diplomat
  222023, // 2023  Jury Duty
  118642, // 2024  Mr. & Mrs. Smith
  236235, // 2024  The Gentlemen
  131142, // 2026  Love Story: John F. Kennedy Jr. & Carolyn Bessette
  206828, // 2026  DTF St. Louis
  220102, // 2026  Spider-Noir
  224372, // 2026  A Knight of the Seven Kingdoms
  245318, // 2026  Margo's Got Money Troubles
  257519, // 2026  Bait
  257994, // 2026  Half Man
  258165, // 2026  East of Eden
  270476, // 2026  Widow's Bay
  287238, // 2026  Furious
  288673, // 2026  Carrie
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
  // Storico 2026-12-24 (primo anno in elenco)
  4259, // 1951  Studio One
  15562, // 1951  Pulitzer Prize Playhouse
  2730, // 1952  I Love Lucy
  10534, // 1952  The Red Skelton Show
  14944, // 1952  Robert Montgomery Presents
  3716, // 1953  Dragnet
  12450, // 1954  The United States Steel Hour
  981, // 1955  Make Room for Daddy
  21560, // 1955  Stories of the Century
  3713, // 1956  Gunsmoke
  4231, // 1956  Disneyland
  10151, // 1956  The Jack Benny Show
  11389, // 1956  Caesar's Hour
  11747, // 1956  The Phil Silvers Show
  14668, // 1956  Producers' Showcase
  953, // 1958  Maverick
  4779, // 1958  Hallmark Hall of Fame
  11168, // 1958  Playhouse 90
  33281, // 1960  The Art Carney Special
  11515, // 1962  The Defenders
  35226, // 1962  The Bob Newhart Show
  2132, // 1963  The Dick Van Dyke Show
  4455, // 1966  Get Smart
  10083, // 1966  The Fugitive
  4357, // 1967  Mission: Impossible
  7626, // 1967  The Monkees
  15560, // 1968  NET Playhouse
  582, // 1970  My World and Welcome to It
  3213, // 1970  Marcus Welby, M.D.
  1922, // 1971  All in the Family
  2962, // 1971  The Mary Tyler Moore Show
  14346, // 1971  The Bold Ones: The Senator
  873, // 1972  Columbo
  1103, // 1972  Elizabeth R
  918, // 1973  MASH
  5021, // 1973  The Waltons
  15985, // 1973  Tom Brown's Schooldays
  492, // 1974  Upstairs, Downstairs
  9855, // 1974  Police Story
  3253, // 1976  Barney Miller
  13555, // 1977  Roots
  480, // 1978  Lou Grant
  954, // 1978  The Rockford Files
  15571, // 1978  Holocaust
  2251, // 1979  Taxi
  13436, // 1979  Roots: The Next Generations
  12209, // 1980  Edward & Mrs. Simpson
  3828, // 1981  Hill Street Blues
  13862, // 1981  Shōgun
  6479, // 1982  Marco Polo
  141, // 1983  Cheers
  4223, // 1983  Cagney & Lacey
  5866, // 1983  Nicholas Nickleby
  20765, // 1984  Concealed Enemies
  1759, // 1985  The Cosby Show
  3591, // 1985  The Jewel in the Crown
  1678, // 1986  The Golden Girls
  20753, // 1986  Peter the Great
  732, // 1987  L.A. Law
  77044, // 1987  A Year in the Life
  1448, // 1988  thirtysomething
  4500, // 1988  The Wonder Years
  47231, // 1988  The Murder of Mary Phagan
  3219, // 1989  Murphy Brown
  32675, // 1989  War and Remembrance
  16142, // 1990  Drug Wars: The Camarena Story
  4396, // 1991  Northern Exposure
  118691, // 1991  Separate but Equal
  549, // 1992  Law & Order
  1400, // 1992  Seinfeld
  19255, // 1992  A Woman Named Jackie
  206, // 1993  Picket Fences
  194, // 1994  NYPD Blue
  3452, // 1994  Frasier
  1668, // 1995  Friends
  4588, // 1995  ER
  78944, // 1995  Joseph
  13675, // 1996  Gulliver's Travels
  1480, // 1998  Ally McBeal
  3050, // 1998  The Practice
  3556, // 1998  From the Earth to the Moon
  105, // 1999  Sex and the City
  814, // 1999  Horatio Hornblower
  2140, // 1999  Everybody Loves Raymond
  688, // 2000  The West Wing
  4454, // 2000  Will & Grace
  14531, // 2000  The Corner
  21276, // 2001  Anne Frank: The Whole Story
  1973, // 2002  24
  4613, // 2002  Band of Brothers
  2432, // 2003  Taken
  4589, // 2004  Arrested Development
  11245, // 2004  Angels in America
  4607, // 2005  Lost
  13688, // 2005  The Lost Prince
  13291, // 2006  Elizabeth I
  13561, // 2009  Little Dorrit
  33907, // 2011  Downton Abbey
  249042, // 2025  Adolescence
  206828, // 2026  DTF St. Louis
  270476, // 2026  Widow's Bay
]);

/** Emmy — CANDIDATI (Dexter backfill 2008-2011 + collezionati 2026-12-18 da televisionacademy.com via scripts/collect-award-candidates.mjs, identità TMDB verificate per titolo+anno; commento: titolo [categoria anni-cerimonia]). */
const EMMY_NOMINEE_TV_IDS: ReadonlySet<number> = new Set([
  1405, // 2008-2011 Outstanding Drama nominee: Dexter (backfill autorizzato: televisionacademy.com/shows/dexter + year pages 2008-2011; MAI winner)
  186, // Weeds [tv 2009]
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
  4598, // Boston Legal [tv 2007,2008]
  4626, // Ugly Betty [tv 2007]
  4920, // Damages [tv 2008,2009]
  10545, // True Blood [tv 2010]
  12584, // Tin Man [tv 2008]
  17035, // Generation Kill [tv 2009]
  17967, // Treme [tv 2014]
  18053, // Nurse Jackie [tv 2010]
  19997, // The Andromeda Strain [tv 2008]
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
  // Storico 2026-12-24 (primo anno in elenco)
  10809, // 1951  The Philco Television Playhouse
  12218, // 1951  I Remember Mama
  4473, // 1952  You Bet Your Life
  11420, // 1952  The Herb Shriner Show
  18700, // 1952  Celanese Theatre
  30667, // 1952  The George Burns and Gracie Allen Show
  952, // 1953  The Adventures of Ozzie and Harriet
  5663, // 1953  Mister Peepers
  7021, // 1953  Foreign Intrigue
  11111, // 1953  Amos 'n' Andy
  11505, // 1953  Martin Kane, Private Eye
  14722, // 1953  Racket Squad
  15144, // 1953  Our Miss Brooks
  12145, // 1954  Topper
  18538, // 1954  Suspense
  39426, // 1954  The Web
  297971, // 1954  I Led 3 Lives
  1737, // 1955  Four Star Playhouse
  10213, // 1955  Waterfront
  10666, // 1955  Private Secretary
  11376, // 1955  Death Valley Days
  13568, // 1955  Medic
  13577, // 1955  Annie Oakley
  13658, // 1955  The Adventures of Wild Bill Hickok
  14530, // 1955  The Roy Rogers Show
  5273, // 1956  Alfred Hitchcock Presents
  11188, // 1956  The Bob Cummings Show
  12447, // 1956  Climax!
  12874, // 1956  The Lineup
  26027, // 1956  The George Gobel Show
  3768, // 1957  Omnibus
  5307, // 1957  The Ed Sullivan Show
  10118, // 1957  Father Knows Best
  13588, // 1957  Person to Person
  28230, // 1957  The Perry Como Show
  4177, // 1958  Perry Mason
  5368, // 1958  Lassie
  6081, // 1958  Wagon Train
  3782, // 1959  Naked City
  4520, // 1959  General Electric Theater
  10305, // 1959  Peter Gunn
  10980, // 1959  Have Gun – Will Travel
  13859, // 1959  The Rifleman
  2774, // 1960  The Untouchables
  21309, // 1960  DuPont Show of the Month
  106, // 1961  The Andy Griffith Show
  1996, // 1961  The Flintstones
  6357, // 1961  The Twilight Zone
  236147, // 1961  Candid Camera
  250, // 1962  The Dick Powell Show
  3727, // 1962  Car 54, Where Are You?
  10492, // 1962  Hazel
  13897, // 1962  Ben Casey
  21598, // 1962  Alcoa Premiere
  1930, // 1963  The Beverly Hillbillies
  8615, // 1963  The Eleventh Hour
  11258, // 1963  McHale's Navy
  12928, // 1963  The Danny Kaye Show with Lucille Ball
  10207, // 1964  The Farmer's Daughter
  10992, // 1964  East Side/West Side
  11336, // 1964  That Was the Week That Was
  11576, // 1964  Bob Hope Presents the Chrysler Theatre
  14086, // 1964  Mr. Novak
  14855, // 1964  The Bill Dana Show
  14980, // 1964  The Richard Boone Show
  210, // 1966  The Man from U.N.C.L.E.
  1018, // 1966  Bonanza
  2287, // 1966  Batman
  4068, // 1966  Hogan's Heroes
  4482, // 1966  Bewitched
  4899, // 1966  I Spy
  11652, // 1966  Slattery's People
  253, // 1967  Star Trek
  2473, // 1967  The Avengers
  11912, // 1967  Run for Your Life
  503, // 1968  Family Affair
  2144, // 1968  The Lucy Show
  2223, // 1969  The F.B.I.
  4582, // 1969  Ironside
  10094, // 1969  Julia
  11812, // 1969  Judd, for the Defense
  11978, // 1969  The Name of the Game
  12883, // 1969  The Ghost and Mrs. Muir
  1825, // 1970  Love, American Style
  3523, // 1970  The Bill Cosby Show
  3783, // 1970  Room 222
  4003, // 1970  The Mod Squad
  6137, // 1970  The Courtship of Eddie's Father
  31153, // 1970  The Forsyte Saga
  428, // 1971  Arnie
  1809, // 1971  The Odd Couple
  13814, // 1971  The First Churchills
  2586, // 1972  Sanford and Son
  2813, // 1972  Mannix
  13833, // 1972  The Six Wives of Henry VIII
  1472, // 1973  Kung Fu
  2184, // 1973  Maude
  2303, // 1973  Hawaii Five-O
  4529, // 1973  Cannon
  9458, // 1973  The Last of the Mohicans
  35212, // 1973  The Life of Leonardo da Vinci
  2468, // 1974  The Streets of San Francisco
  3572, // 1974  Kojak
  10309, // 1974  McCloud
  303604, // 1974  The Blue Knight
  645, // 1975  Rhoda
  738, // 1976  Welcome Back, Kotter
  3216, // 1976  Baretta
  14733, // 1976  Rich Man, Poor Man
  19005, // 1976  The Adams Chronicles
  22314, // 1976  Jennie: Lady Randolph Churchill
  1974, // 1977  The Bob Newhart Show
  10738, // 1977  Family
  25149, // 1977  Captains and the Kings
  26436, // 1977  The Moneychangers
  30427, // 1977  Madame Bovary
  2179, // 1978  Quincy, M.E.
  2686, // 1978  Three's Company
  3295, // 1978  Soap
  5487, // 1978  I, Claudius
  25552, // 1978  Anna Karenina
  27605, // 1978  Washington: Behind Closed Doors
  2552, // 1979  Mork & Mindy
  4930, // 1979  Backstairs at the White House
  14653, // 1979  The Paper Chase
  49651, // 1979  Blind Ambition
  40, // 1980  Dallas
  971, // 1980  WKRP in Cincinnati
  10050, // 1980  The White Shadow
  13753, // 1980  The Duchess of Duke Street
  4123, // 1981  Rumpole of the Bailey
  13397, // 1981  Masada
  27291, // 1981  East of Eden
  35430, // 1981  Tinker Tailor Soldier Spy
  734, // 1982  Magnum, P.I.
  1798, // 1982  Fame
  3769, // 1982  Dynasty
  4951, // 1982  Brideshead Revisited
  8771, // 1982  Oppenheimer
  10516, // 1982  Love, Sidney
  48645, // 1982  Flickers
  49123, // 1982  A Town Like Alice
  30, // 1983  St. Elsewhere
  3004, // 1983  Newhart
  9995, // 1983  Buffalo Bill
  13780, // 1983  The Thorn Birds
  20053, // 1983  Smiley's People
  30110, // 1983  To Serve Them All My Days
  42240, // 1983  The Winds of War
  496, // 1984  Family Ties
  917, // 1984  Kate & Allie
  12026, // 1984  Reilly, Ace of Spies
  21344, // 1984  George Washington
  34156, // 1984  Chiefs
  48587, // 1984  Nancy Astor
  162, // 1985  Night Court
  484, // 1985  Murder, She Wrote
  1908, // 1985  Miami Vice
  14362, // 1985  A Woman of Substance
  21986, // 1985  Ellis Island
  1998, // 1986  Moonlighting
  24574, // 1986  Dress Gray
  33985, // 1986  Lord Mountbatten: The Last Viceroy
  45475, // 1986  On Wings of Eagles
  48065, // 1986  The Long Hot Summer
  15733, // 1987  The Two Mrs. Grenvilles
  47243, // 1987  Anastasia: The Mystery of Anna
  47850, // 1987  Out on a Limb
  2397, // 1988  Beauty and the Beast
  2436, // 1988  Frank's Place
  17364, // 1988  Lincoln
  25397, // 1988  The Bourne Identity
  30994, // 1988  Baby M
  47236, // 1988  Billionaire Boys Club
  712, // 1989  Designing Women
  2294, // 1989  China Beach
  6550, // 1989  Wiseguy
  34344, // 1989  A Perfect Spy
  41692, // 1989  Lonesome Dove
  76558, // 1989  I Know My First Name Is Steven
  1920, // 1990  Twin Peaks
  4018, // 1990  Quantum Leap
  29289, // 1990  Blind Faith
  29989, // 1990  The Kennedys of Massachusetts
  40224, // 1990  Family of Spies
  210906, // 1990  Small Sacrifices
  303521, // 1991  Switched at Birth
  1558, // 1992  Home Improvement
  4565, // 1992  I'll Fly Away
  8807, // 1992  The Burden of Proof
  14266, // 1992  Brooklyn Bridge
  17228, // 1992  In a Child's Name
  47328, // 1992  Drug Wars: The Cocaine Cartel
  74265, // 1992  Cruel Doubt
  1915, // 1993  The Larry Sanders Show
  2722, // 1993  Homefront
  9323, // 1993  The Jacksons: An American Dream
  19802, // 1993  Alex Haley's Queen
  23540, // 1993  Sinatra
  303668, // 1993  Family Pictures
  500, // 1994  Mad About You
  655, // 1994  Star Trek: The Next Generation
  9045, // 1994  Stephen King's The Stand
  18745, // 1994  Armistead Maupin's Tales of the City
  47215, // 1994  Oldest Living Confederate Widow Tells All
  48164, // 1994  World War II: When Lions Roared
  4087, // 1995  The X-Files
  5479, // 1995  Children of the Dust
  6467, // 1995  Chicago Hope
  16793, // 1995  Martin Chuzzlewit
  43486, // 1995  A Woman of Independent Means
  1457, // 1996  Pride and Prejudice
  47177, // 1996  Moses
  47178, // 1996  Hiroshima
  242453, // 1996  Andersonville
  155, // 1997  3rd Rock from the Sun
  1867, // 1997  Stephen King's The Shining
  9687, // 1997  The Odyssey
  29853, // 1997  In Cold Blood
  31050, // 1997  The Last Don
  18898, // 1998  George Wallace
  31010, // 1998  Moby Dick
  41691, // 1998  Merlin
  9290, // 1999  The Temptations
  16133, // 1999  Joan of Arc
  303676, // 1999  The ’60s
  20658, // 2000  Arabian Nights
  37542, // 2000  The Beach Boys: An American Family
  47058, // 2000  P. T. Barnum
  47059, // 2000  Jesus
  2004, // 2001  Malcolm in the Middle
  7389, // 2001  Nuremberg
  46679, // 2001  Armistead Maupin's Further Tales of the City
  75577, // 2001  Life with Judy Garland: Me and My Shadows
  1274, // 2002  Six Feet Under
  1431, // 2002  CSI: Crime Scene Investigation
  5256, // 2002  The Mists of Avalon
  13729, // 2002  Shackleton
  2701, // 2003  Napoléon
  46976, // 2003  Hitler: The Rise of Evil
  1593, // 2004  Joan of Arcadia
  13261, // 2004  Traffic
  22859, // 2004  American Family
  693, // 2005  Desperate Housewives
  1406, // 2005  Deadwood
  1481, // 2005  The 4400
  14968, // 2005  Empire Falls
  15026, // 2005  Elvis
  1408, // 2006  House
  2489, // 2006  Bleak House
  2691, // 2006  Two and a Half Men
  11099, // 2006  Into the West
  1639, // 2007  Heroes
  1940, // 2007  Entourage
  5900, // 2007  The Starter Wife
  14264, // 2008  Cranford
  1100, // 2009  How I Met Your Mother
  2742, // 2009  Flight of the Conchords
  1435, // 2010  The Good Wife
  8592, // 2011  Parks and Recreation
  33234, // 2011  The Pillars of the Earth
  34531, // 2011  The Kennedys
  39468, // 2011  Mildred Pierce
  1413, // 2012  American Horror Story
  1426, // 2012  Luther
  19885, // 2012  Sherlock: A Scandal in Belgravia
  42282, // 2012  Girls
  43016, // 2012  Hatfields & McCoys
  1425, // 2013  House of Cards
  32962, // 2013  Louie
  43121, // 2013  Political Animals
  43899, // 2013  The Bible
  46638, // 2013  Top of the Lake
  1424, // 2014  Orange Is the New Black
  61123, // 2015  The Honourable Woman
  61697, // 2015  Wolf Hall
  46533, // 2016  The Americans
  61859, // 2016  The Night Manager
  64254, // 2016  Master of None
  66606, // 2016  Roots
  69851, // 2017  Feud: Bette and Joan
  70128, // 2017  Genius
  70573, // 2018  GLOW
  71769, // 2018  The Alienist
  66573, // 2019  The Good Place
  69740, // 2019  Ozark
  70453, // 2019  Sharp Objects
  72039, // 2019  Escape at Dannemora
  79084, // 2019  Pose
  80307, // 2019  Bodyguard
  81131, // 2019  Fosse/Verdon
  81355, // 2019  When They See Us
  84977, // 2019  Russian Doll
  67883, // 2020  Insecure
  81290, // 2020  The Kominsky Method
  81357, // 2020  Dead to Me
  82856, // 2020  The Mandalorian
  83605, // 2020  Mrs. America
  83631, // 2020  What We Do in the Shadows
  90257, // 2020  Little Fires Everywhere
  91275, // 2020  Unbelievable
  99581, // 2020  Unorthodox
  76479, // 2021  The Boys
  77169, // 2021  Cobra Kai
  80039, // 2021  The Underground Railroad
  82596, // 2021  Emily in Paris
  82816, // 2021  Lovecraft Country
  85271, // 2021  WandaVision
  85702, // 2021  Pen15
  91239, // 2021  Bridgerton
  93287, // 2021  The Flight Attendant
  102619, // 2021  I May Destroy You
  115004, // 2021  Mare of Easttown
  85552, // 2022  Euphoria
  93405, // 2022  Squid Game
  95665, // 2022  Inventing Anna
  107113, // 2022  Only Murders in the Building
  110695, // 2022  Dopesick
  114925, // 2022  Pam & Tommy
  122066, // 2022  The Dropout
  100088, // 2023  The Last of Us
  113988, // 2023  Dahmer – Monster: The Jeffrey Dahmer Story
  156401, // 2023  Fleishman Is in Trouble
  222023, // 2023  Jury Duty
  106379, // 2024  Fallout
  118642, // 2024  Mr. & Mrs. Smith
  194764, // 2025  The Penguin
  203857, // 2025  The Diplomat
  225634, // 2025  Monsters: The Lyle and Erik Menendez Story
  241405, // 2025  Dying for Sex
  245927, // 2025  Paradise
  131142, // 2026  Love Story: John F. Kennedy Jr. & Carolyn Bessette
  241609, // 2026  Your Friends & Neighbors
  245318, // 2026  Margo's Got Money Troubles
  246386, // 2026  All Her Fault
  250504, // 2026  The Beast in Me
]);

/** Palma d'Oro (Cannes) — VINCITORI. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  307, // 1946  Rome, Open City
  851, // 1946  Brief Encounter
  28580, // 1946  The Lost Weekend
  51144, // 1946  Torment
  60225, // 1946  María Candelaria
  99272, // 1946  The Red Meadows
  101772, // 1946  The Last Chance
  117500, // 1946  Pastoral Symphony
  154620, // 1946  The Turning Point
  154623, // 1946  Men Without Wings
  154879, // 1946  Neecha Nagar
  1092, // 1949  The Third Man
  18650, // 1951  Miss Julie
  43379, // 1951  Miracle in Milan
  47697, // 1952  Othello
  117478, // 1952  Two Cents Worth of Hope
  204, // 1953  The Wages of Fear
  43349, // 1954  Gate of Hell
  15919, // 1955  Marty
  60234, // 1956  The Silent World
  43258, // 1957  Friendly Persuasion
  38360, // 1958  The Cranes Are Flying
  40423, // 1959  Black Orpheus
  439, // 1960  La dolce vita
  4497, // 1961  Viridiana
  131836, // 1961  The Long Absence
  59990, // 1962  O Pagador de Promessas
  1040, // 1963  The Leopard
  5967, // 1964  The Umbrellas of Cherbourg
  42744, // 1965  The Knack ...and How to Get It
  17974, // 1966  The Birds, the Bees and the Italians
  42726, // 1966  A Man and a Woman
  1052, // 1967  Blowup
  14794, // 1969  If....
  651, // 1970  MASH
  36194, // 1971  The Go-Between
  56231, // 1972  The Working Class Goes to Heaven
  62382, // 1972  The Mattei Affair
  31587, // 1973  Scarecrow
  80382, // 1973  The Hireling
  592, // 1974  The Conversation
  52555, // 1975  Chronicle of the Years of Fire
  103, // 1976  Taxi Driver
  42225, // 1977  Padre Padrone
  31542, // 1978  The Tree of Wooden Clogs
  28, // 1979  Apocalypse Now
  659, // 1979  The Tin Drum
  11953, // 1980  Kagemusha
  16858, // 1980  All That Jazz
  225, // 1981  Man of Iron
  15600, // 1982  Missing
  52556, // 1982  Yol
  42113, // 1983  The Ballad of Narayama
  655, // 1984  Paris, Texas
  21042, // 1985  When Father Was Away on Business
  11416, // 1986  The Mission
  31300, // 1987  Under the Sun of Satan
  11174, // 1988  Pelle the Conqueror
  1412, // 1989  Sex, Lies, and Videotape
  483, // 1990  Wild at Heart
  290, // 1991  Barton Fink
  41764, // 1992  The Best Intentions
  713, // 1993  The Piano
  10997, // 1993  Farewell My Concubine
  680, // 1994  Pulp Fiction
  11902, // 1995  Underground
  11159, // 1996  Secrets & Lies
  20506, // 1997  The Eel
  30020, // 1997  Taste of Cherry
  24858, // 1998  Eternity and a Day
  11489, // 1999  Rosetta
  16, // 2000  Dancer in the Dark
  11447, // 2001  The Son's Room
  423, // 2002  The Pianist
  1807, // 2003  Elephant
  1777, // 2004  Fahrenheit 9/11
  11490, // 2005  L'Enfant
  1116, // 2006  The Wind That Shakes the Barley
  2009, // 2007  4 Months, 3 Weeks and 2 Days
  8841, // 2008  The Class
  37903, // 2009  The White Ribbon
  38368, // 2010  Uncle Boonmee Who Can Recall His Past Lives
  8967, // 2011  The Tree of Life
  86837, // 2012  Amour
  152584, // 2013  Blue Is the Warmest Colour
  265169, // 2014  Winter Sleep
  1456349, // 2025  It Was Just an Accident
  1401459, // 2026  Fjord
]);

/** Leone d'Oro (Venezia) — VINCITORI. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  45219, // 1946  The Southerner
  204721, // 1947  The Strike
  23383, // 1948  Hamlet
  132332, // 1949  Manon
  67731, // 1950  Justice Is Done
  548, // 1951  Rashomon
  5000, // 1952  Forbidden Games
  92784, // 1954  Romeo and Juliet
  48035, // 1955  Ordet
  897, // 1957  Aparajito
  43121, // 1958  Rickshaw Man
  43100, // 1959  General Della Rovere
  55823, // 1959  The Great War
  154578, // 1960  Tomorrow Is My Turn
  4024, // 1961  Last Year at Marienbad
  31442, // 1962  Ivan's Childhood
  80557, // 1962  Family Diary
  58383, // 1963  Hands over the City
  26638, // 1964  Red Desert
  92432, // 1965  Sandra
  17295, // 1966  The Battle of Algiers
  649, // 1967  Belle de Jour
  154582, // 1968  Artists Under the Big Top: Perplexed
  10889, // 1980  Gloria
  23954, // 1980  Atlantic City
  42142, // 1981  Marianne and Juliane
  30363, // 1982  The State of Things
  32689, // 1983  First Name: Carmen
  42096, // 1984  A Year of the Quiet Sun
  44018, // 1985  Vagabond
  54898, // 1986  The Green Ray
  1786, // 1987  Au revoir les enfants
  54990, // 1988  The Legend of the Holy Drinker
  49982, // 1989  A City of Sadness
  18971, // 1990  Rosencrantz & Guildenstern Are Dead
  36346, // 1991  Close to Eden
  38143, // 1992  The Story of Qiu Ju
  108, // 1993  Three Colours: Blue
  695, // 1993  Short Cuts
  11985, // 1994  Vive L'Amour
  19155, // 1994  Before the Rain
  36266, // 1995  Cyclo
  1770, // 1996  Michael Collins
  5910, // 1997  Hana-bi
  58098, // 1998  The Way We Laughed
  36210, // 1999  Not One Less
  13898, // 2000  The Circle
  480, // 2001  Monsoon Wedding
  8094, // 2002  The Magdalene Sisters
  11190, // 2003  The Return
  11109, // 2004  Vera Drake
  142, // 2005  Brokeback Mountain
  2346, // 2006  Still Life
  4588, // 2007  Lust, Caution
  12163, // 2008  The Wrestler
  32084, // 2009  Lebanon
  39210, // 2010  Somewhere
  77560, // 2011  Faust
  123377, // 2012  Pietà
  216790, // 2013  Sacro GRA
  110390, // 2014  A Pigeon Sat on a Branch Reflecting on Existence
  1159206, // 2025  Father Mother Sister Brother
  1511780, // 2026  Woman Unknown
]);

/** BAFTA miglior film — VINCITORI. */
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
  // Storico 2026-12-24 (primo anno in elenco)
  887, // 1947  The Best Years of Our Lives
  23383, // 1948  Hamlet
  5156, // 1949  Bicycle Thieves
  705, // 1950  All About Eve
  50030, // 1951  La Ronde
  51619, // 1952  The Sound Barrier
  5000, // 1953  Forbidden Games
  204, // 1954  The Wages of Fear
  43323, // 1955  Richard III
  52726, // 1956  Gervaise
  826, // 1957  The Bridge on the River Kwai
  43103, // 1958  Room at the Top
  665, // 1959  Ben-Hur
  284, // 1960  The Apartment
  990, // 1961  The Hustler
  46592, // 1961  Ballad of a Soldier
  947, // 1962  Lawrence of Arabia
  5769, // 1963  Tom Jones
  935, // 1964  Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb
  11113, // 1965  My Fair Lady
  396, // 1966  Who's Afraid of Virginia Woolf?
  874, // 1967  A Man For All Seasons
  37247, // 1968  The Graduate
  3116, // 1969  Midnight Cowboy
  642, // 1970  Butch Cassidy and the Sundance Kid
  45938, // 1971  Sunday Bloody Sunday
  10784, // 1972  Cabaret
  1675, // 1973  Day for Night
  55368, // 1974  Lacombe, Lucien
  16153, // 1975  Alice Doesn't Live Here Anymore
  510, // 1976  One Flew Over the Cuckoo's Nest
  703, // 1977  Annie Hall
  42222, // 1978  Julia
  696, // 1979  Manhattan
  1955, // 1980  The Elephant Man
  9443, // 1981  Chariots of Fire
  783, // 1982  Gandhi
  38291, // 1983  Educating Rita
  625, // 1984  The Killing Fields
  10849, // 1985  The Purple Rose of Cairo
  11257, // 1986  A Room with a View
  4480, // 1987  Jean de Florette
  746, // 1988  The Last Emperor
  207, // 1989  Dead Poets Society
  769, // 1990  Goodfellas
  11663, // 1991  The Commitments
  8293, // 1992  Howards End
  424, // 1993  Schindler's List
  712, // 1994  Four Weddings and a Funeral
  4584, // 1995  Sense and Sensibility
  409, // 1996  The English Patient
  9427, // 1997  The Full Monty
  1934, // 1998  Shakespeare in Love
  14, // 1999  American Beauty
  98, // 2000  Gladiator
  120, // 2001  The Lord of the Rings: The Fellowship of the Ring
  423, // 2002  The Pianist
  122, // 2003  The Lord of the Rings: The Return of the King
  2567, // 2004  The Aviator
  142, // 2005  Brokeback Mountain
  1165, // 2006  The Queen
  4347, // 2007  Atonement
  12405, // 2008  Slumdog Millionaire
  12162, // 2009  The Hurt Locker
  45269, // 2010  The King's Speech
  74643, // 2011  The Artist
  68734, // 2012  Argo
  76203, // 2013  12 Years a Slave
  85350, // 2014  Boyhood
  1054867, // 2025  One Battle After Another
]);

/** BAFTA miglior film — CANDIDATI non vincitori. */
const BAFTA_NOMINEE_MOVIE_IDS: ReadonlySet<number> = new Set([
  // Storico 2026-12-24 (primo anno in elenco)
  8429, // 1948  Paisan
  20482, // 1948  The Naked City
  21631, // 1948  The Fallen Idol
  28120, // 1948  Crossfire
  43460, // 1948  Monsieur Vincent
  65477, // 1948  Four Steps in the Clouds
  1092, // 1949  The Third Man
  3090, // 1949  The Treasure of the Sierra Madre
  17218, // 1949  The Set-Up
  32684, // 1949  The Window
  121141, // 1949  The Last Stage
  204622, // 1949  The Berliner
  1882, // 1950  The Men
  4558, // 1950  Orphée
  16958, // 1950  The Asphalt Jungle
  31516, // 1950  On the Town
  58513, // 1950  Beauty and the Devil
  80572, // 1950  Intruder in the Dust
  2769, // 1951  An American in Paris
  18650, // 1951  Miss Julie
  20853, // 1951  Detective Story
  27543, // 1951  The Sound of Fury
  32568, // 1951  The Man in the White Suit
  32961, // 1951  The Lavender Hill Mob
  39946, // 1951  The Browning Version
  43488, // 1951  A Walk in the Sun
  54139, // 1951  Fourteen Hours
  59401, // 1951  The Red Badge of Courage
  80596, // 1951  The Magic Box
  85747, // 1951  Sunday in August
  122035, // 1951  The Magic Garden
  189996, // 1951  Edward and Caroline
  317676, // 1951  No Resting Place
  317677, // 1951  White Corridors
  329419, // 1951  The Small Miracle
  488, // 1952  The African Queen
  548, // 1952  Rashomon
  702, // 1952  A Streetcar Named Desire
  800, // 1952  The Young and the Damned
  872, // 1952  Singin' in the Rain
  1810, // 1952  Viva Zapata!
  28971, // 1952  Limelight
  41312, // 1952  Angels One Five
  43358, // 1952  Carrie
  43379, // 1952  Miracle in Milan
  45218, // 1952  The River
  47026, // 1952  Mandy
  68822, // 1952  Casque d'Or
  87349, // 1952  Outcast of the Islands
  104394, // 1952  Death of a Salesman
  173893, // 1952  Cry, the Beloved Country
  269325, // 1952  The Boy Kumasenu
  804, // 1953  Roman Holiday
  3110, // 1953  Shane
  10910, // 1953  Moulin Rouge
  11426, // 1953  From Here to Eternity
  11972, // 1953  Little World of Don Camillo
  16914, // 1953  The Cruel Sea
  18019, // 1953  Julius Caesar
  25009, // 1953  Mogambo
  32499, // 1953  The Bad and the Beautiful
  43346, // 1953  Genevieve
  43350, // 1953  Lili
  47675, // 1953  The Kidnappers
  84214, // 1953  Come Back, Little Sheba
  109539, // 1953  The Sun Shines Bright
  117478, // 1953  Two Cents Worth of Hope
  119904, // 1953  The Heart of the Matter
  194290, // 1953  The Medium
  199503, // 1953  Are We All Murderers?
  567, // 1954  Rear Window
  654, // 1954  On the Waterfront
  10178, // 1954  The Caine Mutiny
  10297, // 1954  How to Marry a Millionaire
  16410, // 1954  Hobson's Choice
  16563, // 1954  Seven Brides for Seven Brothers
  28023, // 1954  Riot in Cell Block 11
  43198, // 1954  Carrington V.C.
  43336, // 1954  Executive Suite
  43349, // 1954  Gate of Hell
  48954, // 1954  The Maggie
  54979, // 1954  Robinson Crusoe
  56402, // 1954  Bread, Love and Dreams
  61002, // 1954  For Better, for Worse
  68242, // 1954  Doctor in the House
  71839, // 1954  The Moon Is Blue
  73907, // 1954  The Purple Plain
  92784, // 1954  Romeo and Juliet
  209308, // 1954  The Divided Heart
  220, // 1955  East of Eden
  346, // 1955  Seven Samurai
  405, // 1955  La Strada
  5506, // 1955  The Ladykillers
  13210, // 1955  The Dam Busters
  14554, // 1955  Bad Day at Black Rock
  15919, // 1955  Marty
  16912, // 1955  The Colditz Story
  50363, // 1955  Summertime
  51044, // 1955  Carmen Jones
  52857, // 1955  The Prisoner
  55380, // 1955  The Night My Number Came Up
  76119, // 1955  Simba
  221, // 1956  Rebel Without a Cause
  247, // 1956  The Killing
  541, // 1956  The Man with the Golden Arm
  4825, // 1956  Guys and Dolls
  11219, // 1956  The Trouble with Harry
  11700, // 1956  Smiles of a Summer Night
  11706, // 1956  War and Peace
  17591, // 1956  The Battle of the River Plate
  20806, // 1956  Yield to the Night
  22350, // 1956  Reach for the Sky
  39940, // 1956  Picnic
  40478, // 1956  Baby Doll
  43791, // 1956  The Man Who Never Was
  88558, // 1956  A Town Like Alice
  199219, // 1956  Shadow
  204219, // 1956  Friends for Life
  204224, // 1956  The Grasshopper
  269316, // 1956  The Unfrocked One
  389, // 1957  12 Angry Men
  975, // 1957  Paths of Glory
  5801, // 1957  Pather Panchali
  14168, // 1957  3:10 to Yuma
  15244, // 1957  A Man Escaped
  24012, // 1957  The Prince and the Showgirl
  30054, // 1957  The Tin Star
  35129, // 1957  Edge of the City
  37103, // 1957  Heaven Knows, Mr. Allison
  67555, // 1957  Gates of Paris
  119637, // 1957  He Who Must Die
  185263, // 1957  The Bachelor Party
  234868, // 1957  The Shiralee
  268554, // 1957  Windom's Way
  329421, // 1957  That Night!
  261, // 1958  Cat on a Hot Tin Roof
  614, // 1958  Wild Strawberries
  897, // 1958  Aparajito
  11414, // 1958  The Defiant Ones
  16284, // 1958  Ice Cold in Alex
  19426, // 1958  Nights of Cabiria
  22874, // 1958  Indiscreet
  27261, // 1958  Orders to Kill
  30104, // 1958  Sea of Sand
  38360, // 1958  The Cranes Are Flying
  40739, // 1958  The Young Lions
  76568, // 1958  The Sheepman
  110671, // 1958  No Down Payment
  93, // 1959  Anatomy of a Murder
  239, // 1959  Some Like It Hot
  5055, // 1959  Ashes and Diamonds
  12501, // 1959  The Big Country
  17281, // 1959  Gigi
  27029, // 1959  The Nun's Story
  29453, // 1959  The Magician
  35921, // 1959  Compulsion
  37454, // 1959  Maigret Sets a Trap
  43112, // 1959  Tiger Bay
  50011, // 1959  Look Back in Anger
  58902, // 1959  North West Frontier
  64291, // 1959  Sapphire
  94135, // 1959  Yesterday's Enemy
  147, // 1960  The 400 Blows
  439, // 1960  La Dolce Vita
  967, // 1960  Spartacus
  1908, // 1960  Inherit the Wind
  5165, // 1960  The Adventure
  5544, // 1960  Hiroshima mon amour
  15484, // 1960  Shadows
  22013, // 1960  Elmer Gantry
  24014, // 1960  Let's Make Love
  36878, // 1960  The Testament of Orpheus
  37230, // 1960  Saturday Night and Sunday Morning
  40423, // 1960  Black Orpheus
  43039, // 1960  Never on Sunday
  43048, // 1960  Tunes of Glory
  83995, // 1960  The Angry Silence
  172535, // 1960  The Trials of Oscar Wilde
  821, // 1961  Judgment at Nuremberg
  896, // 1961  The World of Apu
  8422, // 1961  Rocco and His Brothers
  16372, // 1961  The Innocents
  25062, // 1961  A Taste of Honey
  29259, // 1961  Le Trou
  34282, // 1961  Whistle Down the Wind
  43047, // 1961  The Sundowners
  68198, // 1961  The Long and the Short and the Tall
  982, // 1962  The Manchurian Candidate
  1162, // 1962  The Miracle Worker
  1628, // 1962  Jules and Jim
  1725, // 1962  West Side Story
  3764, // 1962  The Naked Island
  4024, // 1962  Last Year at Marienbad
  5334, // 1962  Billy Budd
  11602, // 1962  Through a Glass Darkly
  33765, // 1962  A Kind of Loving
  38831, // 1962  The Lady with the Dog
  40641, // 1962  Lola
  43000, // 1962  The Elusive Corporal
  48110, // 1962  Phaedra
  54723, // 1962  Only Two Can Play
  76000, // 1962  The L-Shaped Room
  131836, // 1962  The Long Absence
  204198, // 1962  Thou Shalt Not Kill
  422, // 1963  8½
  595, // 1963  To Kill a Mockingbird
  11502, // 1963  Knife in the Water
  18774, // 1963  This Sporting Life
  20271, // 1963  Divorce Italian Style
  24748, // 1963  Hud
  26535, // 1963  Billy Liar
  32488, // 1963  Days of Wine and Roses
  42987, // 1963  The Servant
  65048, // 1963  The Four Days of Naples
  109667, // 1963  David and Lisa
  3482, // 1964  The Train
  15421, // 1964  Becket
  69557, // 1964  The Pumpkin Eater
  10604, // 1965  Zorba the Greek
  24395, // 1965  The Hill
  42744, // 1965  The Knack ...and How to Get It
  71317, // 1965  Hamlet
  907, // 1966  Doctor Zhivago
  13580, // 1966  The Spy Who Came in From The Cold
  42724, // 1966  Morgan – A Suitable Case for Treatment
  475, // 1967  Bonnie and Clyde
  10633, // 1967  In the Heat of the Night
  42726, // 1967  A Man and a Woman
  62, // 1968  2001: A Space Odyssey
  789, // 1968  Closely Observed Trains
  17917, // 1968  Oliver!
  2721, // 1969  Z
  21335, // 1969  Oh! What a Lovely War
  66027, // 1969  Women in Love
  651, // 1970  MASH
  13384, // 1970  Kes
  38953, // 1970  Ryan's Daughter
  6619, // 1971  Death in Venice
  36194, // 1971  The Go-Between
  59881, // 1971  Taking Off
  185, // 1972  A Clockwork Orange
  1051, // 1972  The French Connection
  25188, // 1972  The Last Picture Show
  931, // 1973  Don't Look Now
  4593, // 1973  The Discreet Charm of the Bourgeoisie
  4909, // 1973  The Day of the Jackal
  829, // 1974  Chinatown
  4176, // 1974  Murder on the Orient Express
  14886, // 1974  The Last Detail
  578, // 1975  Jaws
  968, // 1975  Dog Day Afternoon
  3175, // 1975  Barry Lyndon
  103, // 1976  Taxi Driver
  891, // 1976  All the President's Men
  8446, // 1976  Bugsy Malone
  1366, // 1977  Rocky
  5902, // 1977  A Bridge Too Far
  10774, // 1977  Network
  11, // 1978  Star Wars
  840, // 1978  Close Encounters of the Third Kind
  11327, // 1978  Midnight Express
  28, // 1979  Apocalypse Now
  988, // 1979  The China Syndrome
  11778, // 1979  The Deer Hunter
  10322, // 1980  Being There
  11953, // 1980  Kagemusha
  12102, // 1980  Kramer vs. Kramer
  85, // 1981  Raiders of the Lost Ark
  12537, // 1981  The French Lieutenant's Woman
  21764, // 1981  Gregory's Girl
  23954, // 1981  Atlantic City
  601, // 1982  E.T. the Extra-Terrestrial
  11816, // 1982  On Golden Pond
  15600, // 1982  Missing
  9576, // 1983  Tootsie
  11235, // 1983  Local Hero
  67794, // 1983  Heat and Dust
  655, // 1984  Paris, Texas
  42122, // 1984  The Dresser
  57565, // 1984  A Private Function
  105, // 1985  Back to the Future
  279, // 1985  Amadeus
  9281, // 1985  Witness
  15927, // 1985  A Passage to India
  5143, // 1986  Hannah and Her Sisters
  10002, // 1986  Mona Lisa
  11416, // 1986  The Mission
  12506, // 1987  Cry Freedom
  30890, // 1987  Radio Days
  32054, // 1987  Hope and Glory
  623, // 1988  A Fish Called Wanda
  1786, // 1988  Au revoir les enfants
  11832, // 1988  Babette's Feast
  639, // 1989  When Harry Met Sally...
  10161, // 1989  My Left Foot
  18683, // 1989  Shirley Valentine
  114, // 1990  Pretty Woman
  403, // 1990  Driving Miss Daisy
  11562, // 1990  Crimes and Misdemeanors
  274, // 1991  The Silence of the Lambs
  581, // 1991  Dances with Wolves
  1541, // 1991  Thelma & Louise
  33, // 1992  Unforgiven
  10403, // 1992  The Player
  10409, // 1992  Strictly Ballroom
  11386, // 1992  The Crying Game
  713, // 1993  The Piano
  1245, // 1993  The Remains of the Day
  10445, // 1993  Shadowlands
  13, // 1994  Forrest Gump
  680, // 1994  Pulp Fiction
  11450, // 1994  Quiz Show
  629, // 1995  The Usual Suspects
  9598, // 1995  Babe
  11318, // 1995  The Madness of King George
  275, // 1996  Fargo
  7863, // 1996  Shine
  11159, // 1996  Secrets & Lies
  597, // 1997  Titanic
  2118, // 1997  L.A. Confidential
  17589, // 1997  Mrs Brown
  857, // 1998  Saving Private Ryan
  4518, // 1998  Elizabeth
  37165, // 1998  The Truman Show
  745, // 1999  The Sixth Sense
  1213, // 1999  The Talented Mr. Ripley
  10557, // 1999  East is East
  20024, // 1999  The End of the Affair
  71, // 2000  Billy Elliot
  146, // 2000  Crouching Tiger, Hidden Dragon
  462, // 2000  Erin Brockovich
  786, // 2000  Almost Famous
  194, // 2001  Amélie
  453, // 2001  A Beautiful Mind
  808, // 2001  Shrek
  824, // 2001  Moulin Rouge!
  121, // 2002  The Lord of the Rings: The Two Towers
  590, // 2002  The Hours
  1574, // 2002  Chicago
  3131, // 2002  Gangs of New York
  153, // 2003  Lost in Translation
  587, // 2003  Big Fish
  2289, // 2003  Cold Mountain
  8619, // 2003  Master and Commander: The Far Side of the World
  38, // 2004  Eternal Sunshine of the Spotless Mind
  866, // 2004  Finding Neverland
  1653, // 2004  The Motorcycle Diaries
  11109, // 2004  Vera Drake
  398, // 2005  Capote
  1640, // 2005  Crash
  1985, // 2005  The Constant Gardener
  3291, // 2005  Good Night, and Good Luck
  773, // 2006  Little Miss Sunshine
  1164, // 2006  Babel
  1422, // 2006  The Departed
  1523, // 2006  The Last King of Scotland
  582, // 2007  The Lives of Others (Das Leben der Anderen)
  4982, // 2007  American Gangster
  6977, // 2007  No Country for Old Men
  7345, // 2007  There Will Be Blood
  4922, // 2008  The Curious Case of Benjamin Button
  8055, // 2008  The Reader
  10139, // 2008  Milk
  11499, // 2008  Frost/Nixon
  19995, // 2009  Avatar
  22947, // 2009  Up in the Air
  24684, // 2009  An Education
  25793, // 2009  Precious
  27205, // 2010  Inception
  37799, // 2010  The Social Network
  44214, // 2010  Black Swan
  44264, // 2010  True Grit
  49517, // 2011  Tinker Tailor Soldier Spy
  50014, // 2011  The Help
  64690, // 2011  Drive
  65057, // 2011  The Descendants
  72976, // 2012  Lincoln
  82695, // 2012  Les Misérables
  87827, // 2012  Life of Pi
  97630, // 2012  Zero Dark Thirty
  49047, // 2013  Gravity
  109424, // 2013  Captain Phillips
  168672, // 2013  American Hustle
  205220, // 2013  Philomena
  120467, // 2014  The Grand Budapest Hotel
  194662, // 2014  Birdman or (The Unexpected Virtue of Ignorance)
  205596, // 2014  The Imitation Game
  266856, // 2014  The Theory of Everything
  258480, // 2015  Carol
  296098, // 2015  Bridge of Spies
  314365, // 2015  Spotlight
  318846, // 2015  The Big Short
  329865, // 2016  Arrival
  334541, // 2016  Manchester by the Sea
  374473, // 2016  I, Daniel Blake
  376867, // 2016  Moonlight
  374720, // 2017  Dunkirk
  398818, // 2017  Call Me by Your Name
  399055, // 2017  The Shape of Water
  399404, // 2017  Darkest Hour
  332562, // 2018  A Star is Born
  375262, // 2018  The Favourite
  487558, // 2018  BlacKkKlansman
  490132, // 2018  Green Book
  398978, // 2019  The Irishman
  466272, // 2019  Once Upon a Time in Hollywood
  475557, // 2019  Joker
  496243, // 2019  Parasite
  556984, // 2020  The Trial of the Chicago 7
  582014, // 2020  Promising Young Woman
  600354, // 2020  The Father
  644583, // 2020  The Mauritanian
  438631, // 2021  Dune
  646380, // 2021  Don't Look Up
  718032, // 2021  Licorice Pizza
  777270, // 2021  Belfast
  545611, // 2022  Everything Everywhere All at Once
  614934, // 2022  Elvis
  674324, // 2022  The Banshees of Inisherin
  817758, // 2022  Tár
  466420, // 2023  Killers of the Flower Moon
  792307, // 2023  Poor Things
  840430, // 2023  The Holdovers
  915935, // 2023  Anatomy of a Fall (Anatomie d'une chute)
  549509, // 2024  The Brutalist
  661539, // 2024  A Complete Unknown
  974950, // 2024  Emilia Pérez
  1064213, // 2024  Anora
  858024, // 2025  Hamnet
  1124566, // 2025  Sentimental Value
  1233413, // 2025  Sinners
  1317288, // 2025  Marty Supreme
]);

/** David di Donatello miglior film — VINCITORI. */
const DAVID_WINNER_MOVIE_IDS: ReadonlySet<number> = new Set([
  // Storico 2026-12-24 (primo anno in elenco)
  26451, // 1969  Investigation of a Citizen Above Suspicion
  198661, // 1969  Metello
  4789, // 1970  The Garden of the Finzi-Continis
  8416, // 1970  The Conformist
  33157, // 1970  Waterloo
  56231, // 1971  The Working Class Goes to Heaven
  242264, // 1971  This Kind of Love
  3478, // 1972  Ludwig
  59855, // 1972  Alfredo, Alfredo
  7857, // 1973  Amarcord
  51242, // 1973  Bread and Chocolate
  56142, // 1974  Conversation Piece
  81004, // 1974  The Murri Affair
  62789, // 1975  Illustrious Corpses
  48203, // 1976  The Desert of the Tartars
  54561, // 1976  An Average Little Man
  42220, // 1977  In the Name of the Pope King
  150191, // 1977  I Am the Law
  31542, // 1978  The Tree of Wooden Clogs
  42169, // 1978  Christ Stopped at Eboli
  75748, // 1978  To Forget Venice
  13386, // 1980  I'm Starting from Three
  37768, // 1981  Talcum Powder
  42130, // 1982  The Night of the Shooting Stars
  5622, // 1983  And the Ship Sails On
  60612, // 1983  Le Bal
  21193, // 1984  Carmen
  58011, // 1985  Let's Hope It's a Girl
  746, // 1987  The Last Emperor
  54990, // 1988  The Legend of the Holy Drinker
  60067, // 1989  Open Doors
  38251, // 1990  Mediterraneo
  82116, // 1990  Towards Evening
  47714, // 1991  The Stolen Children
  56381, // 1992  The Great Pumpkin
  25403, // 1993  Caro diario
  58703, // 1994  La scuola
  56399, // 1995  August Vacation
  30529, // 1996  The Truce
  637, // 1997  Life Is Beautiful
  63263, // 1998  Not of this World
  552, // 1999  Bread and Tulips
  11447, // 2000  The Son's Room
  56798, // 2001  The Profession of Arms
  29987, // 2002  Facing Windows
  11659, // 2003  The Best of Youth
  24653, // 2004  The Consequences of Love
  31289, // 2005  The Caiman
  10886, // 2006  The Unknown Woman
  42411, // 2007  The Girl by the Lake
  8882, // 2008  Gomorrah
  42808, // 2009  The Man Who Will Come
  56853, // 2010  We Believed
  96821, // 2011  Caesar Must Die
  152742, // 2012  The Best Offer
  244088, // 2013  Human Capital
  283707, // 2014  Black Souls
  381341, // 2015  Perfect Strangers
  380225, // 2016  Like Crazy
  468302, // 2017  Love and Bullets
  483184, // 2018  Dogman
  575452, // 2019  The Traitor
  608317, // 2020  Hidden Away
  722778, // 2021  The Hand of God
  803700, // 2022  The Eight Mountains
  937746, // 2023  Io capitano
  1151244, // 2024  Vermiglio
  1462322, // 2025  The Last One for the Road
]);

/** David di Donatello miglior film — CANDIDATI non vincitori. */
const DAVID_NOMINEE_MOVIE_IDS: ReadonlySet<number> = new Set([
  // Storico 2026-12-24 (primo anno in elenco)
  42147, // 1980  Passion of Love
  42150, // 1980  Three Brothers
  32480, // 1981  Il marchese del Grillo
  69014, // 1981  Tales of Ordinary Madness
  42131, // 1982  That Night in Varennes
  57966, // 1982  Blow to the Heart
  58070, // 1983  Where's Picone?
  38164, // 1984  Kaos
  42021, // 1985  Ginger and Fred
  60732, // 1985  The Mass Is Ended
  42008, // 1986  The Family
  61218, // 1986  Christmas Present
  204130, // 1986  A Tale of Love
  44658, // 1987  Dark Eyes
  47715, // 1987  Intervista
  11216, // 1988  Cinema Paradiso
  84981, // 1988  Francesco
  56166, // 1989  The Story of Boys & Girls
  56521, // 1989  Red Wood Pigeon
  59050, // 1989  The Voice of the Moon
  197203, // 1989  Dark Illness
  57110, // 1990  The Yes Man
  72979, // 1990  The Station
  148757, // 1990  The House of Smiles
  56551, // 1991  Damned the Day I Met You
  58407, // 1991  The Invisible Wall
  57250, // 1992  Jonah Who Lived in the Whale
  68806, // 1992  The Escort
  64965, // 1993  For Love, Only for Love
  11010, // 1994  Il Postino
  49726, // 1994  Nasty Love
  14553, // 1995  Stealing Beauty
  37975, // 1995  The Star Maker
  108530, // 1995  Celluloide
  8765, // 1996  Nirvana
  38366, // 1996  The Cyclone
  105700, // 1996  My Generation
  110312, // 1996  Marianna Ucrìa
  32117, // 1997  April
  48254, // 1997  Ovosodo
  10376, // 1998  The Legend of 1900
  44297, // 1998  Besieged
  29866, // 1999  Canone inverso
  41115, // 1999  Garage Olimpo
  12308, // 2000  The Last Kiss
  29458, // 2000  One Hundred Steps
  3983, // 2001  Burning in the Wind
  46098, // 2001  Light of My Eyes
  12544, // 2002  Respiro
  35265, // 2002  The Embalmer
  38970, // 2002  Remember Me, My Love
  65045, // 2002  My Mother's Smile
  16729, // 2003  Don't Move
  24164, // 2003  Good Morning, Night
  25300, // 2003  I'm Not Scared
  38328, // 2003  What Will Happen to Us?
  20068, // 2004  Manual of Love
  42420, // 2004  The Keys to the House
  43584, // 2004  Sacred Heart
  58014, // 2004  A Children's Story
  14375, // 2005  Romanzo criminale
  33365, // 2005  Notte prima degli esami
  38327, // 2005  My Best Enemy
  56980, // 2005  Our Land
  1993, // 2006  Nuovomondo
  9789, // 2006  My Brother is an Only Child
  24165, // 2006  One Hundred Nails
  30535, // 2006  Along the Ridge
  12823, // 2007  Days and Clouds
  22274, // 2007  Quiet Chaos
  55717, // 2007  The Wind Blows Round
  57052, // 2007  The Right Distance
  8832, // 2008  Il Divo
  23619, // 2008  We Can Do That
  51917, // 2008  Your Whole Life Ahead of You
  25846, // 2009  Baarìa
  30239, // 2009  Vincere
  36940, // 2009  The First Beautiful Thing
  40794, // 2009  Loose Cannons
  43200, // 2010  Basilicata Coast to Coast
  46920, // 2010  La nostra vita
  48415, // 2010  Benvenuti al Sud
  49850, // 2010  A Quiet Life
  53487, // 2011  This Must Be the Place
  61667, // 2011  We Have a Pope
  73872, // 2011  Terraferma
  98120, // 2011  Piazza Fontana: The Italian Conspiracy
  96714, // 2012  Diaz – Don't Clean Up This Blood
  119360, // 2012  Me and You
  167221, // 2012  Long Live Freedom
  171337, // 2012  Siberian Education
  179144, // 2013  The Great Beauty
  239877, // 2013  The Mafia Kills Only in Summer
  242262, // 2013  The Chair of Happiness
  250219, // 2013  I Can Quit Whenever I Want
  283698, // 2014  Hungry Hearts
  283704, // 2014  Leopardi
  298986, // 2014  Greenery Will Bloom Again
  315872, // 2014  Mia madre
  310593, // 2015  Youth
  314405, // 2015  Tale of Tales
  359156, // 2015  Don't Be Bad
  377151, // 2015  Fire at Sea
  375572, // 2016  Italian Race
  394260, // 2016  Sweet Dreams
  394412, // 2016  Fiore
  408438, // 2016  Indivisible
  439552, // 2017  Tenderness
  453270, // 2017  A Ciambra
  471880, // 2017  Cinderella the Cat
  473262, // 2017  Nico, 1988
  398818, // 2018  Call Me By Your Name
  481432, // 2018  Happy as Lazzaro
  517940, // 2018  Euphoria
  538362, // 2018  On My Skin
  413518, // 2019  Pinocchio
  565179, // 2019  The First King
  574436, // 2019  Piranhas
  582873, // 2019  Martin Eden
  590869, // 2020  Hammamet
  606865, // 2020  The Macaluso Sisters
  614292, // 2020  Bad Tales
  714099, // 2020  Miss Marx
  396194, // 2021  Ennio
  571468, // 2021  Freaks Out
  668408, // 2021  The King of Laughter
  768331, // 2021  The Inner Cage
  541724, // 2022  Nostalgia
  840098, // 2022  Lord of the Ants
  930921, // 2022  Strangeness
  801112, // 2023  Kidnapped
  837335, // 2023  La chimera
  925263, // 2023  A Brighter Tomorrow
  1026227, // 2023  There's Still Tomorrow
  1103750, // 2024  The Time It Takes
  1109255, // 2024  Parthenope
  1193421, // 2024  The Great Ambition
  1291712, // 2025  The Tasters
  1310830, // 2025  Fuori
  1368519, // 2025  Five Seconds
  1397364, // 2025  La grazia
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
    else if (BAFTA_NOMINEE_MOVIE_IDS.has(tmdbId)) noms.push("BAFTA")
    if (DAVID_WINNER_MOVIE_IDS.has(tmdbId)) wins.push("David")
    else if (DAVID_NOMINEE_MOVIE_IDS.has(tmdbId)) noms.push("David")
    if (GLOBE_WINNER_MOVIE_IDS.has(tmdbId)) wins.push("Golden Globe")
    else if (GLOBE_NOMINEE_MOVIE_IDS.has(tmdbId)) noms.push("Golden Globe")
  }
  // Cannes/Venezia/BAFTA prima di Golden Globe: stesso ordine di getAwardBadgeLabel.
  return { wins: sortAwards(wins), noms: sortAwards(noms) }
}

/** Premi (vincitori e candidati) inclusi nell'app, per la pagina stato. */
export const BUNDLED_AWARD_COUNT = [
  OSCAR_WINNER_MOVIE_IDS,
  OSCAR_NOMINEE_MOVIE_IDS,
  GLOBE_WINNER_MOVIE_IDS,
  GLOBE_NOMINEE_MOVIE_IDS,
  GLOBE_WINNER_TV_IDS,
  GLOBE_NOMINEE_TV_IDS,
  EMMY_WINNER_TV_IDS,
  EMMY_NOMINEE_TV_IDS,
  CANNES_TOP_IDS,
  VENICE_TOP_IDS,
  BAFTA_WINNER_MOVIE_IDS,
  BAFTA_NOMINEE_MOVIE_IDS,
  DAVID_WINNER_MOVIE_IDS,
  DAVID_NOMINEE_MOVIE_IDS,
].reduce((total, ids) => total + ids.size, 0)

/** Ordine di priorità dei badge premio (nuova lista). */
export function sortAwards(names: readonly AwardCanonicalName[]): AwardCanonicalName[] {
  return [...names].sort((a, b) => awardPriority(a) - awardPriority(b))
}

function awardPriority(name: AwardCanonicalName): number {
  switch (name) {
    case "Oscar": return 0
    case "Cannes": return 1
    case "Venezia": return 2
    case "BAFTA": return 3
    case "Emmy": return 4
    case "Golden Globe": return 5
    case "David": return 6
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
