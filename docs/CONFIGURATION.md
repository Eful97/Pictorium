# Pictorium — Configuration

[← Back to README](../README.md) · [🇮🇹 Italiano](CONFIGURATION.it.md)

## 🔑 Configuration

All variables use the `PICTORIUM_*` prefix. The legacy `POSTERIUM_*` names are still accepted as a fallback (with a one-time deprecation warning); `PICTORIUM_*` always wins. Values are read at module level, so changing them requires a restart. `?u=`-scoped requests never fall back to instance-wide keys.

### Essential

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_ADMIN_TOKEN` | *(optional)* | Secret for private instances: paste it in Settings → General → Security (session only, dies with the tab) to enable warmup, cache clear and saves from the UI. Without it (and without a PIN session) admin routes return 401. |
| `PICTORIUM_TMDB_KEY` | *(optional)* | Server-side TMDB v3 key for posters and catalogs. Alternatively save instance keys in the app: they live in an encrypted store (AES-256-GCM, `0600`) that anonymous Stremio requests resolve with no env set. |
| `PICTORIUM_REGION` | `IT` | Default country for streaming charts and availability (`IT`, `US`, `GB`, `FR`, `DE`, `ES`, …). |
| `PICTORIUM_DATA_DIR` | `./data` | Directory for settings, saved posters and local caches. In Docker it must point at the persistent volume (`/data`, writable by uid 1000). The data file is created on first save, so "not found" with 0 posters on a fresh install is normal. |
| `PICTORIUM_REDIS_URL` | *(empty)* | Native Redis (TCP) for multi-replica HA without a `/data` volume. Wins over Upstash REST when both are set (no automatic migration). On Kubernetes plain `REDIS_URL` is also read. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | *(empty)* | Canonical Upstash REST credentials for serverless deployments. The legacy Vercel names `KV_REST_API_URL` / `KV_REST_API_TOKEN` carry the same credentials and are accepted with a deprecation warning. |
| `PICTORIUM_KV_CACHE` | *(on with KV)* | With Redis/KV, set `0` to keep the response cache in memory only (state stays in KV). Useful on public instances; not recommended on serverless. |
| `PICTORIUM_IMAGE_FORMAT` | `webp` | Poster format for clients that declare no preference: `webp` (~25–30% lighter at equal quality) or `jpeg` (universal, for dated clients). `?fmt=` overrides per request both ways. Requires restart; switching invalidates the cache once. |
| `PICTORIUM_AV_SPECS_URL` / `PICTORIUM_AV_SPECS_REFRESH_HOURS` | GitHub raw / `24` | Remote A/V specs snapshot (4K, HDR, Dolby Vision, Atmos, IMAX per IMDb id) refreshed in the background over the bundled seed; fail-closed. URL `off` disables it; hours `0` = once per process. |
| `PICTORIUM_THEATRICAL_URL` / `PICTORIUM_THEATRICAL_REFRESH_HOURS` | GitHub raw / `6` | Remote daily snapshot of movies in theaters or upcoming but not yet digital, per region (feeds the "In theaters" / "Coming soon" badges and the hide-unreleased filter), refreshed in the background; fail-closed, ignored when older than 3 days (live TMDB/JustWatch detection takes over). URL `off` disables it; hours `0` = once per process. |
| `PICTORIUM_AWARDS_URL` / `PICTORIUM_AWARDS_REFRESH_HOURS` | GitHub raw / `24` | Remote weekly snapshot of award winners and nominees and of the IMDb Top 250, refreshed in the background over the bundled lists; it can only add awards; fail-closed. URL `off` disables it; hours `0` = once per process. |
| `PICTORIUM_HOSTED_BY` | *(empty)* | Public hosting sponsor: `elfhosted` shows the ElfHosted banner (auto-detected from an `elfhosted.com` host). Empty = no banner. |
| ~~`PICTORIUM_PUBLIC_INSTANCE`~~ | *(removed)* | Legacy switch, no longer read: if still set it is ignored and opens nothing. Admin routes are always fail-closed without a token or PIN session. |

### API keys & metadata providers

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_TVDB_API_KEY` | *(optional)* | TheTVDB key for alternate season ordering, episode descriptions and TheTVDB custom lists (BYOK: request header, `tvdb_key` query, or user profile key win over this). |
| `PICTORIUM_MDBLIST_KEY` | *(optional)* | MDBList key for custom lists, anime catalogs and aggregated ratings. |
| `PICTORIUM_FANART_KEY` | *(optional)* | Fanart.tv project key for the vertical-posters section in the editor (server-only, never exposed to the browser). Without it the section explains it is not configured. |
| `PICTORIUM_OMDB_KEY` | *(optional)* | OMDb key (also read from `OMDB_API_KEY`). Fills in IMDb, Rotten Tomatoes and Metacritic ratings that the other sources did not return, and enables IMDb as a plot source (English only). Users can save their own in their space. |
| `PICTORIUM_MDBLIST_BATCH_WINDOW_MS` | `75` | How long (ms, max 500) MDBList rating lookups are collected into one batched request (up to 200 titles, counted as one request). `0` disables batching and the catalog pre-fetch. |
| `PICTORIUM_RATING_MIN_VOTES` | `10` | Per-source minimum vote count for MDBList aggregated ratings: sources with a known `votes` count below this are excluded; `0` disables the filter. Missing/malformed counts are always kept, RogerEbert is exempt. |
| `PICTORIUM_TRAKT_CLIENT_ID` | *(optional)* | Trakt API client ID (single Pictorium app registration) for public Trakt lists as custom catalogs, per-space OAuth (PKCE, no secret) and IMDb ratings read through Trakt (primary episode ★ source). |
| `PICTORIUM_TRAKT_REDIRECT_URI` | *(optional)* | Exact HTTPS OAuth redirect URI registered in the Trakt dashboard (path is always `/api/trakt/callback`, e.g. `https://your-instance/api/trakt/callback`). Never derived from the request. |
| `PICTORIUM_CUSTOM_RATING_*` | *(unset)* | Custom rating provider (`_ENABLED`, `_ENDPOINT`, `_API_KEY`, `_API_KEY_HEADER`) plus `PICTORIUM_CUSTOM_RATINGS` for the default row. Endpoint and header can also be set from the editor; the key is env-only. See [docs/custom-rating.md](custom-rating.md). |
| `PICTORIUM_IMDB_DATASETS_URL` | `https://datasets.imdbws.com` | IMDb title and episode ratings from the [non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/), downloaded by each instance (about 65 MB per day, daily at 03:00 UTC) and stored as `imdb-ratings.bin` in the data dir; on Vercel the file is built at deploy time and refreshes only on redeploy. Without persistent storage every restart downloads again. `off` disables it. IMDb allows personal, non-commercial use only. |
| `PICTORIUM_EPISODE_RATINGS_PROVIDER` | `trakt` | Per-episode ★ source for TV episode thumbnails: `trakt` (Trakt IMDb rating, then the IMDb datasets, then the TMDB episode vote), `imdb-datasets` (datasets, then TMDB) or `tmdb`/`off` (TMDB episode vote only). Without `PICTORIUM_TRAKT_CLIENT_ID` the datasets lead. Legacy `cinemeta`/`imdb`/`showgrid` values are aliases of the default; unknown values log a warning and use it. |
| `PICTORIUM_SERIESGRAPH_API_KEY` | *(optional)* | Free [Series Graph](https://seriesgraph.com/developers) API key (one per instance, server side only). Enables the **Series Graph** vote source for episode thumbnails: ratings from the Series Graph community, not official IMDb or TMDB ratings. Without it the option is visible but disabled; episodes without votes use the source above. |
| `TMDB_API_KEY` / `MDBLIST_API_KEY` / `TVDB_API_KEY` | *(optional)* | Unprefixed names accepted as a fallback for the matching `PICTORIUM_TMDB_KEY`, `_MDBLIST_KEY` and `_TVDB_API_KEY`. |
| `PICTORIUM_SIMKL_CLIENT_ID` | *(optional)* | Simkl client ID for Simkl lists (also read from `SIMKL_CLIENT_ID` / `SIMKL_API_KEY`). |
| `PICTORIUM_MULTI_USER_ALLOW_ENV_FALLBACK` | `0` | Multi-user only: set `1` to let requests scoped to a user space fall back to the instance env keys (off by default: each space spends its own quota). |

> [!NOTE]
> **IMDb ratings.** Episodes: Trakt (`/shows/{id}/seasons/{s}/episodes/{e}/ratings`, instance client ID, no user login), then the IMDb datasets, then the TMDB vote. Titles: IMDb datasets, Cinemeta, Trakt, JustWatch, then MDBList. Trakt requests pause on a 429 until `Retry-After` and fail open to the next source. Trakt is credited in the README.
>
> **MDBList quota.** The daily quota is per account, shared across keys and apps; keyless ratings calls are skipped (Cinemeta/native fallbacks remain).
>
> **Trakt OAuth.** One Trakt app registration per instance (client ID + redirect URI, no client secret: new Trakt apps use PKCE and receive no secret — a leftover `PICTORIUM_TRAKT_CLIENT_SECRET` is ignored, remove it). Users connect their own account from Settings → Space; Pictorium imports only the watchlist and private standard lists, read-only (no writes, no history, Smart Lists unsupported). Tokens are encrypted with `PROFILE_ENCRYPTION_KEY` on persistent storage; without persistence, connections are lost on restart. Disconnect deletes local tokens (verified, fenced) but the upstream revocation call is best-effort, so to fully revoke access also remove the app under https://trakt.tv/settings/apps.

> **Your space ID is the addon's key.** The space UUID in the Stremio addon URL works like a password for reading: anyone who has the link can browse every catalog the addon serves (private Trakt lists included) and spends your space's API keys while doing so. Share the addon link only with people you trust. Editing the space still needs its secret.

### Shared hosting hardening

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_POSTER_PARAMS` | *(auto)* | `presets` restricts non-preview requests to a finite render set (cache-key allowlist, coarse 5/10/5px steps, palette-only `ac`, no anonymous free-text/keyless overrides); `free` is the historic behavior. Auto-`presets` on shared hosting (`HOSTED_BY=elfhosted` or `MULTI_USER=1`); the WYSIWYG preview stays live for user spaces and unlocked sessions. |
| `PICTORIUM_PREVIEW_AUTH` | *(auto)* | On shared hosting, anonymous previews (`preview=1` without a space or session) are downgraded and cached like normal requests (no bot bypass). User spaces and unlocked sessions stay live. `0` forces OFF, `1` forces ON; no effect on private instances. |
| `PICTORIUM_IMAGE_QUALITY_OPTION` | `0` | Set `1` to show an **Image quality** selector (low / medium / high) under the settings preview, chosen separately for portrait posters, landscape posters and episode thumbnails. Posters change compression (WebP 72/85/92, JPEG 70/82/92); episode thumbnails in `/meta` change resolution too (320/640/1280 px wide, badge offsets scaled to match the 320 px preview). Without the option thumbnails are 640 px on private instances and 320 px on shared ones. Private instances only: ignored with `HOSTED_BY=elfhosted` or `MULTI_USER=1`, where quality stays medium. Episode thumbnails are delivered as WebP (JPEG with `PICTORIUM_IMAGE_FORMAT=jpeg` or `?fmt=jpeg`; `?fmt=png` returns the lossless render). |
| `PICTORIUM_PROXY_ALLOW_DOMAINS` | *(private: open; shared: deny)* | Comma-separated host allowlist (subdomains included) the addon proxy may fetch. On shared instances an unset list is default-deny: a public instance must not be an open relay. Private self-hosted instances keep the historic open behavior. An explicit list also applies to addon catalogs carried by config tokens (`/c/<token>`), which anyone can create. |
| `PICTORIUM_PROXY_ALLOW_ANY` | `0` | **Dangerous, never on a public instance**: reopens the addon proxy to any host when no allowlist is set (open relay / SSRF-by-proxy for anonymous callers). Prefer `PICTORIUM_PROXY_ALLOW_DOMAINS`. |
| `PICTORIUM_PROXY_ALLOW_UNSIGNED` | `0` | Since 1.29.1 the addon proxy only serves links created from Pictorium (Proxy dialog), which carry a signature of the target. Set `1` to keep accepting proxy links made before 1.29.1; hosts in an explicit `PROXY_ALLOW_DOMAINS` list are always accepted unsigned. |
| `PICTORIUM_PROXY_SIGNING_SECRET` | *(generated)* | Secret that signs proxy links. Empty: 32 random bytes generated on first use and kept in KV or `DATA_DIR`. Set it on stateless deploys (no KV, no persistent disk) so links survive restarts. |
| `PICTORIUM_TRUST_PROXY` | `0` | Set `1` **only** behind a reverse proxy/Cloudflare: rate-limit keys then come from `x-forwarded-for` counted from the **right** (the address appended by your proxy, see `TRUST_PROXY_HOPS`), then `x-real-ip`. Internal hops (private addresses of an ingress or load balancer) and Cloudflare edges are skipped automatically; when the hop your proxy saw is a Cloudflare edge, `cf-connecting-ip` is used (Cloudflare wrote it). Outside Cloudflare `cf-connecting-ip` is ignored, since any client can send it. Without a trusted proxy those headers are spoofable, so by default none is read and anonymous callers share one bucket (`local`). |
| `PICTORIUM_TRUST_PROXY_HOPS` | `1` | With `TRUST_PROXY=1` and no `CLIENT_IP_HEADER`: number of trusted proxies that append to `x-forwarded-for` (1-5). Cloudflare and private-network hops are already skipped, so this is only needed for other public proxies chained in front of yours. |
| `PICTORIUM_CLIENT_IP_HEADER` | *(empty)* | With `TRUST_PROXY=1`, trust exactly one header (e.g. `cf-connecting-ip` behind Cloudflare). It must carry a single proxy-set value: comma-separated or invalid names are refused with a one-time warning. |
| `PICTORIUM_ALLOWED_HOSTS` | *(empty)* | Comma-separated public hostnames trusted as `X-Forwarded-Host` by the same-origin (CSRF) check. Leave empty unless a proxy forwards a host different from the request `Host`. |
| `PICTORIUM_RATELIMIT_POSTER_MAX` | `200` | Burst budget of the poster rate-limit bucket (accepted 10–10000, invalid values fall back to `200`). |
| `PICTORIUM_FRAME_ANCESTORS` | `'self'` (on HF Spaces: `'self' https://huggingface.co https://*.huggingface.co`) | Overrides the CSP `frame-ancestors`. By default only the instance itself may frame the app; on HF Spaces (detected via `SPACE_ID`/`SPACE_HOST`) the Space page on huggingface.co is allowed too. Other `*.hf.space` apps are never allowed by default. |
| `PICTORIUM_CSP_ALLOW_INLINE` | *(empty)* | Set to `1` to allow every inline script again. By default the pages run only the scripts they were built with. Use it only if a proxy in front of Pictorium rewrites the HTML and pages stay blank. |

### Multi-user mode

| Variable | Default | Description |
|---|:---:|---|
| `CONFIG_HMAC_SECRET` | *(empty)* | HMAC key that signs `?config=`/`/c/<config>/` share and install links. Required in production: without it unsigned tokens are rejected (fail-closed). Also accepted as `ENCRYPTION_KEY_SECRET`. |
| `PICTORIUM_MULTI_USER` | `0` | Set `1` to enable isolated user spaces on `/u/<uuid>/configure`. The instance PIN card and instance API-key store are then hidden: each space uses its own session password and keys, while instance-wide settings unlock with `PICTORIUM_ADMIN_TOKEN`. |
| `PROFILE_ENCRYPTION_KEY` | *(empty)* | **Required** with `MULTI_USER=1`. 64-character hex key (AES-256-GCM, generate via `openssl rand -hex 32`). Set once and keep it: rotating it makes stored API keys and Trakt tokens unreadable until re-entered. |
| `PICTORIUM_MAX_MAPPINGS_PER_USER` | `500` | Maximum number of saved posters allowed per user space. |
| `PICTORIUM_MAX_USERS` | *(unlimited)* | Maximum number of user spaces that can be created. The unlimited default is kept for backwards compatibility (existing instances may already exceed any fixed cap); **set an explicit value on public instances** to bound name space creation. |
| `PICTORIUM_PUBLIC_STATS` | `1` | Set `0` to return user counts from `/api/status` only to admins (the home "spaces" strip is then hidden for visitors). |
| `PICTORIUM_USER_RETENTION_DAYS` | `180` | Admin cleanup removes spaces inactive for longer than this; `0` = never. |
| `PICTORIUM_UNUSED_USER_GRACE_DAYS` | `14` | Cleanup removes spaces never used (no addon activity, no saved keys) after this grace period; `0` = never. |

<details>
<summary><strong>Rendering defaults</strong></summary>

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_BADGE_STYLE` | `shadow` | Genre & rating badge style: `shadow`, `pill`, `bar`, `colored`, `bordo` (Border), `vetro` (Glass), `minimal`, `ink`. |
| `PICTORIUM_RANKING_BADGE_STYLE` | `default` | Ranking badge style (`default`, `bar`, `colored`, `pill`, `netflix`). |
| `PICTORIUM_RIBBON_SIDE` | `left` | Netflix Top 10 ribbon side (`left` / `right`). |
| `PICTORIUM_RIBBON_ENABLED` | `1` | `1` = corner ribbon, `0` = centered rank badge. |
| `PICTORIUM_BLUR_ENABLED` | `1` | Enable or disable cinematic background blur. |
| `PICTORIUM_TINT_STRENGTH` | `20` | Scene tint strength for background blur (0–100). |
| `PICTORIUM_TOP_SHADE` | `50` | Top linear shade strength (0–100, `0` = off). |
| `PICTORIUM_TOP_SHADE_HEIGHT` | `25` | Top linear shade height as % of the poster canvas (0–100, `0` = off). |
| `PICTORIUM_BADGE_QUALITY` | `1` | Show or hide video streaming resolution badges (4K/FHD). |
| `PICTORIUM_AGE_BADGE` | `0` | Show or hide the regional age-certification badge below the quality stack (original country label, no conversion). |
| `PICTORIUM_AGE_COUNTRY` | `IT` | Certification country for the age badge (ISO-2, e.g. `US`, `FR`; `GLOBAL` is rejected). Independent from UI language and streaming region. |
| `PICTORIUM_QUALITY_SOURCE` | `justwatch` | Live streaming quality source: `justwatch` (JustWatch only: tier plus Dolby Vision/Atmos formats from offer `videoTechnology`/`audioTechnology`) or `none` (no live provider; the local DB still applies). The legacy value `torrentio` and unknown values are normalized to `justwatch` and never trigger a live Torrentio call. Torrentio data is used only to expand/update the local `av-specs.json` DB through the offline operator scripts. Poster chain: explicit `quality` param > local DB > live source. |
| `PICTORIUM_NETWORK_LOGO` | `1` | Show or hide production network/studio logos. |
| `PICTORIUM_PRE_RELEASE` | `0` | Presentation of the pre-release state for movies not yet streaming: ON = red corner ribbon (upcoming cinema or digital date / "Coming Soon" / "In theaters") plus a dark veil until the movie is out; OFF = the same labels as plain beige extra badges (no ribbon, no veil). Detection always runs for recent/upcoming movies. |
| `PICTORIUM_GRADIENT_HEIGHT` | `65` | Percentage height of the bottom dark gradient. |
| `PICTORIUM_GLOBAL_BADGES` / `PICTORIUM_RANKING_BADGES` | `1` | Master switch for poster badges / ranking badges. |
| `PICTORIUM_BADGE_GENRE` / `_BADGE_YEAR` / `_BADGE_RATING` | `1` | Show genre, year and rating in the bottom badge. |
| `PICTORIUM_RATING_SOURCES` / `PICTORIUM_SEPARATE_RATINGS` | *(built-in)* | Comma-separated rating sources; `SEPARATE_RATINGS=1` draws one badge per source. |
| `PICTORIUM_BLUR_INTENSITY` / `_BLUR_FADE` / `_BLUR_DARKNESS` | *(built-in)* | Background blur tuning, same scale as the editor sliders. |
| `PICTORIUM_TOP_BADGE_SCALE` / `_OFFSET_X` / `_OFFSET_Y` | *(built-in)* | Scale and position of the top badge. Same pattern for `GENRE_BADGE_*`, `QUALITY_BADGE_*` and `NETWORK_LOGO_*`; `SEPARATE_BADGE_SCALE` has scale only. |
| `PICTORIUM_QUALITY_BADGE_STYLE` / `PICTORIUM_AWARD_BADGE_STYLE` / `PICTORIUM_BADGE_FONT` | *(built-in)* | Quality badge style; award presentation (`badge`, `logo`, `logo-bare`, `laurel`); badge font (`inter`, `barlow-condensed`, `oswald`). |
| `PICTORIUM_VIDEO_FORMATS` / `PICTORIUM_QUALITY_MIN` | *(built-in)* | Comma-separated format marks to show; minimum quality that earns a badge (`SD`, `HD`, `FHD`, `4K`). |
| `PICTORIUM_SASH_ORDER` | *(built-in)* | Priority of the top badge: comma-separated `upcoming`, `rank`, `new`, `award`, `extra`. |
| `PICTORIUM_POSTER_SHAPE` / `PICTORIUM_LOGO_ALIGN` | `poster` / *(built-in)* | Default shape (`poster`, `landscape`) and logo alignment (`left`, `center`). |
| `PICTORIUM_LOGO_FIT_ENABLED` / `PICTORIUM_AUTO_ROTATE_CLEAN` | *(built-in)* | Logo auto-fit and rotation among clean posters. |
| `PICTORIUM_DISABLE_CLEAN_POSTERS` | `0` | Skip clean TMDB images during automatic **vertical** poster selection. |
| `PICTORIUM_DISABLE_CLEAN_BACKDROPS` | `0` | Prefer TMDB backdrops with printed titles during automatic **horizontal** selection. Use a clean backdrop if a titled one is unavailable. Set this independently when upgrading from a configuration that used `PICTORIUM_DISABLE_CLEAN_POSTERS`. |
| `PICTORIUM_EPISODE_METADATA_SOURCE` | *(built-in)* | Episode metadata provider: `tmdb` or `tvdb`. |

</details>

<details>
<summary><strong>Concurrency & performance</strong></summary>

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_MAX_CONCURRENT_RENDERS` | CPU-scaled `2`–`8` (`4` in docker-compose) | Max concurrent Sharp renders to prevent OOM. Unset = `min(8, max(2, availableParallelism()))`; an explicit value (1–32) always wins, garbage falls back to `4`. |
| `PICTORIUM_MAX_CONCURRENT_FETCHES` | `12` | Max concurrent upstream/image fetches inside the render pipeline (1–32). Waiters hold no image buffers, so this budget is deliberately larger than the render one. |
| `PICTORIUM_RENDER_SLOT_WAIT_MS` | `15000` | Max wait for a render slot before the caller gets a bounded 503 (500–60000 ms). On Vercel without an explicit value it defaults to `7500`. |
| `PICTORIUM_RENDER_QUEUE` | `0` | Bounded render queue (0–128). `0` = waiters queue up to `PICTORIUM_RENDER_SLOT_WAIT_MS`; `N` > 0 = waiters beyond `N` get an immediate 503 (backpressure instead of an unbounded queue). |
| `PICTORIUM_ZOMBIE_GRACE_MS` | `10000` | How long a render abandoned by the deadline watchdog keeps occupying a render slot before it is force-released (1000–120000 ms). The zombie keeps running in the background until it settles. |
| `PICTORIUM_RENDER_TIMEOUT_MS` | `30000` | Max render deadline before the original caller gets a bounded 503 with `Retry-After` (1000–40000 ms). Past the deadline the late job never caches a poster and never double-counts the 503. |
| `PICTORIUM_NEGATIVE_CACHE_TTL_MS` | `5000` | How long a failed render (500/503/404) is remembered so a broken upstream is not hammered (1000–60000 ms). |
| `PICTORIUM_DYNAMIC_POSTER_TTL_MS` | `21600000` (6 h) | Storage TTL for on-demand (unmapped) posters, which also drives their `Cache-Control`/Surrogate headers (clamped 5 min–24 h, ±10% deterministic jitter per cache key). Mapped posters follow the scheduled daily refresh policy. |
| `PICTORIUM_IMG_CACHE_MB` | `32` | RAM budget for the in-process downloaded-image byte cache (0–512 MB, `0` disables it). |
| `PICTORIUM_IMG_DISK_CACHE_MB` | `512` (off on Vercel) | Size cap of the original artwork cache in `DATA_DIR/image-cache` (16–10240 MB, `0` disables it). TMDB/TVDB images only, kept up to 60 days, so a re-rendered poster does not download its sources again; least recently used files are evicted first. |
| `PICTORIUM_CACHE_MAX` | `4000` | Max entries in the in-memory metadata cache (must be > 100, otherwise `4000`). A rendered poster takes 2 entries (~60-110KB webp + headers), so 4000 lets the `PICTORIUM_CACHE_MAX_MB` byte cap bind first. This is the entry-cap knob: `PICTORIUM_CACHE_MAX_ENTRIES` is not read. |
| `PICTORIUM_CACHE_MAX_MB` | `150` | Maximum RAM allocated for the in-memory metadata cache (must be > 10 MB, otherwise `150`). |
| `PICTORIUM_POSTER_DISK_CACHE` | on (off on Vercel) | Persist rendered posters to `DATA_DIR/poster-cache` so a restart/deploy serves them from disk (~0.4 ms) instead of re-rendering cold. After an app update the previous look is served as stale while each poster re-renders in the background. Same TTL/SWR as memory; wiped on cache clear / global defaults save. `0`/`false`/`off`/`no` disables. |
| `PICTORIUM_POSTER_DISK_CACHE_MB` | `512` | Size cap of the poster disk cache (16–10240 MB); least recently used files are evicted first. |
| `PICTORIUM_AUTO_FIT_TIMEOUT_MS` | `1200` | Cap on clean-poster scoring (300–10000 ms). |
| `PICTORIUM_AUTO_FIT_FETCH_TIMEOUT_MS` | `5000` | Cap on the best-fit image downloads (1000–15000 ms). |
| `PICTORIUM_AUTO_FIT_CANDIDATE_COUNT` | `8` | TMDB candidates scored by best-fit (1–32). |
| `PICTORIUM_BEST_FIT_ENABLED` | *(auto)* | Unset = per-request and saved settings decide; `1` forces best-fit on, `0` forces it off. |
| `PICTORIUM_RATING_WAIT_MS` | `1500` | How long a render waits for ratings (300–10000 ms). |
| `PICTORIUM_MDBLIST_TIMEOUT_MS` | `1500` | MDBList request timeout (300–10000 ms). |
| `PICTORIUM_CINEMETA_TIMEOUT_MS` | `1500` | Cinemeta request timeout (300–10000 ms). |
| `PICTORIUM_ANIME_RATINGS_TIMEOUT_MS` | `1200` | Anime rating providers timeout (300–10000 ms). |
| `PICTORIUM_JUSTWATCH_TIMEOUT_MS` | `2500` | JustWatch request timeout (500–10000 ms). |
| `PICTORIUM_CATALOG_TMDB_TIMEOUT_MS` | `2500` | TMDB timeout inside catalogs (500–15000 ms). |
| `PICTORIUM_TVDB_TIMEOUT_MS` | `5000` | TheTVDB request timeout (1000–15000 ms). |
| `PICTORIUM_TVDB_EPISODES_BUDGET_MS` | `20000` | Total budget for TheTVDB episode paging (5000–60000 ms). |
| `PICTORIUM_TVMAZE_TIMEOUT_MS` | `1500` | TVmaze request timeout (300–10000 ms). |
| `PICTORIUM_SIMKL_TIMEOUT_MS` | `1500` | Simkl request timeout (300–10000 ms). |
| `PICTORIUM_TRAKT_TIMEOUT_MS` | `8000` | Trakt token exchange timeout (100–30000 ms). |
| `PICTORIUM_PROXY_DEADLINE_MS` | `20000` | Addon proxy deadline (5000–120000 ms). |
| `PICTORIUM_KV_COMMAND_TIMEOUT_MS` | `2000` | Cap on a single Redis/KV command (500–10000 ms). |
| `PICTORIUM_CACHE_REFRESH_HOUR` | `3` | Hour (0–23) of the daily refresh for mapped posters. |
| `SHARP_CACHE_ITEMS` | `50` | libvips operation cache size. |

</details>

<details>
<summary><strong>Operations & diagnostics</strong></summary>

| Variable | Default | Description |
|---|:---:|---|
| `PICTORIUM_SELF_WARMUP` | `1` | Pre-warm core catalogs on server start (Docker entrypoint). |
| `PICTORIUM_TANISH` | *(unset)* | Set to `1`: the "genre badge on top when free" setting (Settings → Poster → Genre, rating and year) becomes "top only": when on, the genre/rating badge is hidden (instead of falling back to the bottom) when the top slot is occupied; when off, behavior is unchanged. Portrait Standard only. |
| `PICTORIUM_WARMUP_TOKEN` | *(unset)* | Optional second factor for `POST /api/warmup`: when set, a matching `x-warmup-token` header is accepted alongside a valid admin token. |
| `PICTORIUM_WARMUP_ORIGIN` | *(derived)* | Origin used by the warmup self-fetch. Default: `VERCEL_URL` when present, else `http://127.0.0.1:<PORT>`. |
| `CRON_SECRET` | *(unset)* | Secret Vercel Cron attaches as `Authorization: Bearer …` when calling `GET /api/warmup`; without it that call is fail-closed. |
| `PICTORIUM_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. Invalid values fall back to `info`. |
| `PICTORIUM_LOG_FORMAT` | `human` | `human` for readable lines, `json` for structured logs. |
| `PICTORIUM_ALLOW_DEV_ADMIN` | `0` | Development only: opens admin routes on non-loopback hosts. Never set it on a deployed instance. |
| `PICTORIUM_ALLOWED_HOSTS` | *(empty)* | See [Shared hosting hardening](#shared-hosting-hardening). |
| `PICTORIUM_BIND_IP` | `0.0.0.0` | Docker Compose only: host interface the published port binds to. |
| `PICTORIUM_HOST_PORT` | `8080` | Docker Compose only: published host port (the container keeps `8080`). |
| `PICTORIUM_NODE_OLD_SPACE` | `384` | Docker Compose only: `--max-old-space-size` for the container (raise it for large shared instances). |
| `SHARP_CONCURRENCY` / `SHARP_CACHE_MEMORY_MB` | `2` / `64` | Also the app defaults for concurrency (`2`) when unset; without env the cache memory is `32`. The Dockerfile sets both, overridable in Compose. |
| `UV_THREADPOOL_SIZE` | `8` | libuv thread pool shared by sharp, resvg, file I/O and DNS lookups. Set by the Dockerfile and overridable in Compose; raise to 16 on hosts with many cores. |
| `NODE_MAX_OLD_SPACE` | `384` | Docker **build arg** for the image (`docker build --build-arg NODE_MAX_OLD_SPACE=1024 …`). `scripts/tune-env.mjs` can suggest tuned values. |
| `PICTORIUM_CONTACT_EMAIL` | *(empty)* | Operator contact shown by Stremio's Report button. |
| `PICTORIUM_RATELIMIT_KV` | *(on with KV)* | `0` keeps rate-limit counters in memory. |
| `PICTORIUM_DEBUG` | `0` | `1` logs the data directory at start (file storage). |
| `PICTORIUM_FILLER_OWN_URL` / `PICTORIUM_FILLER_OWN_REFRESH_HOURS` | GitHub raw / `24` | Remote anime filler snapshot; URL `off` disables it, hours `0` = once per process. |
| `PICTORIUM_KOFI_VPS_CURRENT` / `PICTORIUM_KOFI_VPS_TARGET` | *(unset)* | Values of the donation goal bar. |
| `NEXT_PUBLIC_SITE_URL` | *(placeholder)* | Public origin used by the sitemap. |
| `NEXT_PUBLIC_POSTER_CDN_URL` / `POSTER_CDN_URL` | *(unset)* | CDN origin for public poster URLs. |
| `NEXT_PUBLIC_PICTORIUM_FILLER_CORRECTION` | *(off)* | Build time: `1` enables the filler-correction prototype. |
| `TMDB_BASE_URL` / `TMDB_IMG_URL` / `JUSTWATCH_API_URL` / `MDBLIST_API_URL` / `CINEMETA_API_URL` / `TVDB_API_URL` / `TVMAZE_API_URL` / `TRAKT_API_URL` / `SIMKL_API_URL` / `FANART_API_URL` / `KITSU_API_URL` / `ANILIST_API_URL` / `ANIZIP_API_URL` / `IMDB_CHART_URL` | *(official)* | Upstream base URL overrides, for tests and mirrors. Leave unset in normal use. |

</details>

---

## ⚠ Known limitations

Deliberate architectural choices, not bugs:

* **In-process poster cache** (RAM/disk, 32 MB default via `PICTORIUM_IMG_CACHE_MB`): never in Redis/KV, which holds only lightweight metadata and catalogs. Pushing image binaries into KV would bloat RAM and saturate internal bandwidth.
* **Award lists**: winner and nominee badges come from the lists bundled with the app (`src/lib/award-ids.ts`) plus the weekly snapshot (`PICTORIUM_AWARDS_URL`), with no lookup per title. The movie director comes from TMDB and is cached for 7 days.
* **MDBList raw ratings persistence** (48h recent releases / 7d titles released over two weeks ago; unknown-title misses 24h / 7d; disk or KV): successful raw provider responses — keyed by IMDb ID plus API-key hash, never plaintext — are additionally stored (`DATA_DIR/mdblist-raw`, one JSON per identity, ≤10000 entries / ≤16MiB enforced per process by a write-triggered background prune, or the existing shared KV L2 envelope when a Redis/KV backend is configured), so restarts serve recent ratings without refetching. Disk records repopulate the in-memory cache with their remaining lifetime (never extended); genuine misses (title or ratings unknown to MDBList) are persisted too, errors and aborted requests never are; writes are fire-and-forget off the hot path with bounded concurrency (excess writes drop fail-open), reads are single-file async probes owned by the shared fetch operation (a slow read with no remaining callers never starts an upstream fetch), and all I/O is fail-open. Retention converges per process; concurrent writers can transiently exceed the caps until each process's next prune. Disk persistence requires explicitly configured durable storage (`PICTORIUM_DATA_DIR` set — always true in Docker via the entrypoint default `/data`); with the bare `./data` default or in KV mode the disk is never read, written or scanned.
* **JustWatch pagination**: the upstream GraphQL only pages via `$first` — the server overfetches (max 60) and slices locally. Deep `skip` may cost more than one upstream fetch.
* **Chromium-only visual E2E suite**: deterministic snapshots on a single browser; Firefox/WebKit intentionally out of scope.
* **HSTS at the reverse proxy**: the container does not force `Strict-Transport-Security` with preload (it would break LAN/Docker over HTTP). TLS+HSTS belong to Caddy / Cloudflare / Nginx — see the Caddy deploy above.
* **Limited warmup**: only 8 core catalogs are pre-warmed at boot (`WARMUP_CATALOG_IDS`). Warming everything would trigger TMDB 429s and push boot past liveness probes.
* **Hebrew RTL layout**: `he` is selectable as a UI language, but the layout does not apply right-to-left direction (`dir="ltr"` is fixed in `src/app/layout.tsx`): Hebrew strings are translated, while the page layout stays left-to-right. Label composition accounts for RTL strings (e.g. the season number sits *inside* the translated string, so each language decides where it goes), but the page is not mirrored.
* **App version in container artifacts**: `APP_VERSION` is automatic and counts commits from the `package.json` version, so it requires git history. The repo `Dockerfile` excludes `.git` from the build context: without the `APP_VERSION` build-arg the image reports the base `package.json` version. CI builds from tags pass the build-arg and report the release version.
