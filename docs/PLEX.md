# Plex metadata provider

> 🇮🇹 Versione italiana: [`PLEX.it.md`](./PLEX.it.md)

Pictorium can act as a **Plex Custom Metadata Provider** (Plex Media Server
1.43.0 or later). Plex then asks Pictorium for the posters of your Movie and
TV libraries, with the style of your Pictorium space.

Pictorium never asks for your Plex token, never stores one and never connects
to your Plex server: Plex calls Pictorium, not the other way round.

## Provider URLs

| Library | URL to add in Plex |
|---|---|
| Movies | `https://<your-instance>/api/plex/movie` |
| TV shows | `https://<your-instance>/api/plex/tv` |

On a multi-user instance (`PICTORIUM_MULTI_USER=1`) the URL carries the
**media server token** of your space instead of its UUID:

```text
https://<your-instance>/api/plex/t/<token>/movie
https://<your-instance>/api/plex/t/<token>/tv
```

Create it in **Settings → Space → Plex (media server)**. The two URLs are shown
once, right after creation: Pictorium stores only a hash of the token. The
token is random (it does not contain the space UUID or any key), and the
poster and episode URLs that Plex receives carry the same token (`mst=`)
instead of the UUID. **Regenerate** replaces it and **Revoke** deletes it:
from then on every provider, poster and thumbnail URL with the old token
answers `404` (other replicas follow within 30 seconds). Deleting the space
deletes its token too.

Anyone who knows the token can render posters with your style and your saved
API keys until you revoke it. On a Plex server shared with other
administrators, they can see the URL.

Never put `api_key` or any other key in these URLs. The provider ignores keys
sent with the request and only uses the keys saved in your space (or, on a
personal instance, the instance keys).

## Setup in Plex

1. Plex Web → **Settings → Metadata Agents → Add Provider**, paste the
   Movies URL. Repeat for the TV URL.
2. **Add Agent** "Pictorium Movies": primary provider **Pictorium Movies**,
   then add **Plex Movie** as an additional provider (it supplies cast,
   reviews and the rest). Same for "Pictorium Series" with **Pictorium
   Series** + **Plex Series**.
3. Library → **Edit → Advanced → Agent**: pick the new agent.
4. Run **Refresh All Metadata** on the library.

Plex downloads each poster once and keeps it. Posters with live badges
(rankings, Top 10) update only when Plex refreshes that item's metadata.

## What the provider returns

| Item | Default image | Other images offered |
|---|---|---|
| Movie, show | Pictorium poster (portrait, space style and per-title edits) | Plain TMDB poster, TMDB backdrop |
| Season | TMDB season poster | — |
| Episode | TMDB still, or the Pictorium episode thumbnail when **Episode thumbnails** is on in the space | Plain TMDB still |

The plain TMDB poster is always listed as a second choice, so if Pictorium
cannot render a poster (rate limit, upstream outage) you can still pick a
normal one in Plex.

Matching uses, in order: the external id Plex sends (`tmdb://`, `imdb://`,
`tvdb://`), an id tag in the file or folder name (`{tmdb-550}`,
`{imdb-tt0137523}`, `{tvdb-81189}`), then a TMDB title search ranked by title
and year. Metadata texts follow the library language sent by Plex; the poster
language follows the space setting.

## Endpoints

All paths are relative to the provider URL.

| Method | Path | Answer |
|---|---|---|
| `GET` | *(root)* | `MediaProvider` definition |
| `POST` | `/library/metadata/matches` | Best match, or up to 10 candidates with `manual=1` |
| `GET` | `/library/metadata/{ratingKey}` | One item (`includeChildren=1` for shows and seasons) |
| `GET` | `/library/metadata/{ratingKey}/images` | Image list |
| `GET` | `/library/metadata/{ratingKey}/children` | Seasons of a show, episodes of a season (paged) |
| `GET` | `/library/metadata/{ratingKey}/grandchildren` | Every episode of a show (paged, first 60 seasons) |

Paging uses `X-Plex-Container-Start` (1-based) and `X-Plex-Container-Size`
(default 20, max 500), as headers or query parameters.

### Stable identifiers

These values are stored by Plex and must never change:

- provider identifiers: `tv.plex.agents.custom.pictorium.movie`,
  `tv.plex.agents.custom.pictorium.tv`;
- rating keys: `tmdb-movie-{id}`, `tmdb-show-{id}`, `tmdb-season-{id}-{n}`,
  `tmdb-episode-{id}-{s}-{e}`;
- guids: `{identifier}://{type}/{ratingKey}`.

### Status codes

| Status | Meaning |
|---|---|
| `200` | Item or match (an empty match list is a valid "no match") |
| `400` | Malformed request, or no token in the URL on a multi-user instance |
| `404` | Unknown item, unknown or revoked token, or provider disabled on this instance |
| `413` | Match body over 16 KB |
| `429` | Rate limited (`plex` bucket), see `Retry-After` |
| `502` / `503` | TMDB unavailable, timeout, or no TMDB key for the space |

## Operators

| Variable | Default | Effect |
|---|:---:|---|
| `PICTORIUM_PLEX_PROVIDER` | on for personal instances, **off** with `MULTI_USER=1` or `HOSTED_BY=elfhosted` | `1` turns the provider on, `0` off. Shared hosting must opt in once the scan load is acceptable. |
| `PICTORIUM_RATELIMIT_PLEX_MAX` | `300` | Burst of the `plex` rate-limit bucket (10–10000), refilled at 10 requests/s per client IP and space. |

Token management API (owner only, secret or password, `no-store`):
`GET /api/users/{uuid}/media-server-token` → `{ active, createdAt, providerEnabled }`,
`POST` → `{ token, createdAt }` (the only time the clear token is returned),
`DELETE` → `{ revoked }`. Storage: `user:{uuid}:mst` and `mst:{sha256}` in KV,
or `users/{uuid}/media-server-token.json` and `media-server-tokens.json` in
`DATA_DIR`.

A library scan is one match plus one metadata request per title from the Plex
server's IP, then one poster download per title (the existing `poster`
bucket). A first scan of 2,000 titles renders 2,000 cold posters: size the
render budget (`PICTORIUM_MAX_CONCURRENT_RENDERS`) and the limits above
before opening the provider on a public instance.
