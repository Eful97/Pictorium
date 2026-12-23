# Icone network curate

Un file per network, usato solo dalla resa "Icona" al posto di quella generata.
Nome = chiave di `src/lib/network-files.ts` (es. `netflix.png`, `hbo.svg`, `warner.webp`).
Per un network senza file nostro (logo TMDB): nome TMDB minuscolo, spazi come `_` (es. `raiplay.png`, `tv8.png`).

- Formati: `.svg`, `.png`, `.webp`. Quadrato, raster da almeno 512x512.
- Icona piena (sfondo incluso): riempie il riquadro, gli angoli li arrotonda il server.
- Sfondo trasparente: il marchio resta a colori originali sul riquadro colorato.

Dopo aver aggiunto un file: `node scripts/write-render-version.mjs` e riavvio del server.
