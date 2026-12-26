# Security Policy

## Supported Versions

Only the latest `master` branch is supported with security updates.
Tagged releases receive fixes exclusively through an update to `master`
— we do not backport patches to older tags.

## Reporting a Vulnerability

**Do not open a public issue** for security reports.

Report privately via
[GitHub Security Advisories](https://github.com/Eful97/Pictorium/security/advisories/new)
(`Security` tab → `Report a vulnerability`).

Please include:

- affected endpoint or component and version/commit;
- steps to reproduce or a minimal proof of concept;
- impact assessment (what an attacker can achieve).

## Response SLA (indicative)

- Acknowledgement within **7 days**;
- fix or mitigation on `master` within **30 days** for confirmed
  high-severity issues, best-effort otherwise.

No bug bounty is offered.

## Scope

In scope: admin-token and PIN/session authentication, rate limiting,
SSRF allowlists (`PROXY_ALLOW_DOMAINS`, addon proxy), path traversal
in storage, cache-key isolation between user namespaces (`?u=`).

Out of scope:

- user-supplied third-party API keys (TMDB, MDBList, TVDB) leaked by
  the instance operator themselves;
- vulnerabilities in upstream dependencies without a working exploit
  against this project (report those upstream);
- denial of service requiring large-scale botnets against default
  rate limits;
- reports generated solely by automated scanners without a manual
  impact analysis.

## Hardening for public instances

See [docs/FEATURES.md](docs/FEATURES.md) → Security and [docs/CONFIGURATION.md](docs/CONFIGURATION.md)
(`PICTORIUM_ADMIN_TOKEN` — admin routes are fail-closed without it or a PIN session;
`PICTORIUM_TRUST_PROXY=1` + pinned `PICTORIUM_CLIENT_IP_HEADER` behind Cloudflare,
`PICTORIUM_PUBLIC_STATS=0`, `PICTORIUM_FRAME_ANCESTORS`, `PICTORIUM_PREVIEW_AUTH`,
`PICTORIUM_PROXY_ALLOW_DOMAINS` — the addon proxy is
default-deny on shared instances and `PICTORIUM_PROXY_ALLOW_ANY=1` reopens it as an open
relay). The legacy `PUBLIC_INSTANCE` switch was
removed: it is no longer read and no longer opens admin routes.
