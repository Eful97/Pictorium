export function cinematicVignetteSVG(pw: number, ph: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}">
  <defs>
    <radialGradient id="vig" cx="50%" cy="50%" r="72%">
      <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.22"/>
    </radialGradient>
  </defs>
  <rect width="${pw}" height="${ph}" fill="url(#vig)"/>
</svg>`
}

/**
 * Ombra lineare superiore (top scrim, `ts=0..100`, default di catena 50).
 * Gradiente nero dal bordo alto all'altezza data (`tsh`, percentuale del
 * canvas, default 25 = look di riferimento), poi trasparente: incornicia
 * il poster e fa risaltare badge/testi superiori (look di riferimento). A 0
 * non cambia un pixel (il chiamante salta il composite); a 100 il bordo alto
 * è velato al 75% come il riferimento. Sotto logo e badge (restano luminosi).
 * `tsh=0` disattiva l'ombra qualunque sia `ts` (rettangolo ad altezza zero).
 */
export function topShadeSVG(pw: number, ph: number, strength: number, heightPct = 25): string {
  const s = Math.min(Math.max(Math.round(strength), 0), 100)
  const h = Number.isFinite(heightPct) ? Math.min(Math.max(heightPct, 0), 100) : 25
  const sh = Math.max(0, Math.round(ph * h / 100))
  const a = ((0.75 * s) / 100).toFixed(3)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}">
  <defs>
    <linearGradient id="tsh" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="${a}"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${pw}" height="${sh}" fill="url(#tsh)"/>
</svg>`
}

/**
 * Scrim d'angolo per il layout landscape "Cinematic Left": gradiente radiale
 * concentrato in basso a sinistra (logo + metadati), destra limpida.
 * Sostituisce la fascia blur/gradiente bassa quando non esplicitata.
 * Composto solo con `blurEnabled` (`be=0` lo spegne).
 */
export function cinematicCornerGradientSVG(pw: number, ph: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}">
  <defs>
    <radialGradient id="cornerGrad" cx="0%" cy="100%" r="85%" fx="0%" fy="100%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.82"/>
      <stop offset="45%" stop-color="#000000" stop-opacity="0.55"/>
      <stop offset="75%" stop-color="#000000" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${pw}" height="${ph}" fill="url(#cornerGrad)"/>
</svg>`
}

/**
 * Colore d'accento per nome di genere. La chiave è il nome COME LO RESTITUISCE
 * TMDB nella lingua richiesta, quindi ogni lingua supportata va elencata: una
 * chiave mancante non è un errore visibile, degrada a #555555 (grigio) sia sul
 * badge genere sia sull'accento del poster quando la locandina è piatta.
 * Le voci ebraiche vengono da /genre/{movie,tv}/list?language=he-IL, quelle
 * arabe da ...?language=ar (verificate su TMDB ar-SA il 2026-09-29), quelle
 * turche/olandesi/svedesi da ...?language=tr-TR/nl-NL/sv-SE (verificate il
 * 2026-09-29; dove TMDB non traduce — es. Documentary, o Action/Music in
 * svedese — vale il fallback inglese, coperto dalle chiavi inglesi).
 */
export const GENRE_FALLBACK: Record<string, string> = {
  Action: '#D4A574', Azione: '#D4A574', 'אקשן': '#D4A574', 'حركة': '#D4A574', 'Aksiyon': '#D4A574', 'Actie': '#D4A574',
  Horror: '#8B0000', Horreur: '#8B0000', 'אימה': '#8B0000', 'رعب': '#8B0000', 'Korku': '#8B0000', 'Skräck': '#8B0000',
  Comedy: '#F4D03F', Commedia: '#F4D03F', Comédie: '#F4D03F', 'קומדיה': '#F4D03F', 'كوميديا': '#F4D03F', 'Komedi': '#F4D03F', 'Komedie': '#F4D03F',
  Drama: '#5D6D7E', Dramma: '#5D6D7E', Drame: '#5D6D7E', 'דרמה': '#5D6D7E', 'دراما': '#5D6D7E', 'Dram': '#5D6D7E',
  Thriller: '#4A4A4A', 'מותחן': '#4A4A4A', 'إثارة': '#4A4A4A', 'Gerilim': '#4A4A4A',
  Adventure: '#2E86AB', Avventura: '#2E86AB', Aventure: '#2E86AB', 'הרפתקאות': '#2E86AB', 'مغامرة': '#2E86AB', 'Macera': '#2E86AB', 'Avontuur': '#2E86AB', 'Äventyr': '#2E86AB',
  Animation: '#E67E22', Animazione: '#E67E22', 'אנימציה': '#E67E22', 'رسوم متحركة': '#E67E22', 'Animasyon': '#E67E22', 'Animatie': '#E67E22', 'Animerat': '#E67E22',
  'Science Fiction': '#3498DB', 'Science-Fiction': '#3498DB', Fantascienza: '#3498DB', 'Sci-Fi': '#3498DB', 'מדע בדיוני': '#3498DB', 'خيال علمي': '#3498DB', 'Bilim-Kurgu': '#3498DB', 'Sciencefiction': '#3498DB',
  Romance: '#E74C3C', Romantico: '#E74C3C', 'רומנטיקה': '#E74C3C', 'رومنسية': '#E74C3C', 'Romantik': '#E74C3C', 'Romantiek': '#E74C3C',
  Documentary: '#7F8C8D', Documentario: '#7F8C8D', 'תיעודי': '#7F8C8D', 'وثائقي': '#7F8C8D',
  Mystery: '#6C3483', Mistero: '#6C3483', 'מסתורין': '#6C3483', 'غموض': '#6C3483', 'Gizem': '#6C3483', 'Mysterie': '#6C3483', 'Mystik': '#6C3483',
  Fantasy: '#8E44AD', Fantasia: '#8E44AD', 'פנטזיה': '#8E44AD', 'فانتازيا': '#8E44AD', 'Fantastik': '#8E44AD', 'Fantasie': '#8E44AD',
  War: '#6B4226', Guerra: '#6B4226', 'מלחמה': '#6B4226', 'حرب': '#6B4226', 'Savaş': '#6B4226', 'Oorlog': '#6B4226', 'Krig': '#6B4226',
  Western: '#A0522D', 'מערבון': '#A0522D', 'غربي': '#A0522D', 'Vahşi Batı': '#A0522D', 'Västern': '#A0522D',
  Music: '#1ABC9C', Musica: '#1ABC9C', 'מוזיקה': '#1ABC9C', 'موسيقى': '#1ABC9C', 'Müzik': '#1ABC9C', 'Muziek': '#1ABC9C',
  Family: '#2ECC71', Famiglia: '#2ECC71', 'משפחה': '#2ECC71', 'عائلي': '#2ECC71', 'Aile': '#2ECC71', 'Familie': '#2ECC71', 'Familj': '#2ECC71',
  History: '#A67B5B', Storico: '#A67B5B', Storia: '#A67B5B', 'היסטוריה': '#A67B5B', 'تاريخ': '#A67B5B', 'Tarih': '#A67B5B', 'Historisch': '#A67B5B', 'Historisk': '#A67B5B',
  Crime: '#2C3E50', Crimine: '#2C3E50', 'פשע': '#2C3E50', 'جريمة': '#2C3E50', 'Suç': '#2C3E50', 'Misdaad': '#2C3E50', 'Kriminal': '#2C3E50',
  // Compositi TV (Action & Adventure / Sci-Fi & Fantasy / War & Politics) accorciati in genre-normalize.ts per lingua.
  'Akční': '#D4A574', 'Akcja': '#D4A574', 'Acción': '#D4A574', 'Ação': '#D4A574', 'アクション': '#D4A574', '액션': '#D4A574',
  'Sci-fi': '#3498DB', 'Science fiction': '#3498DB', 'Ciencia ficción': '#3498DB', 'Ficção científica': '#3498DB', 'SF': '#3498DB',
  'Science-fiction': '#3498DB',
  'Válečný': '#6B4226', 'Wojna': '#6B4226', 'Krieg': '#6B4226', 'Guerre': '#6B4226', '戦争': '#6B4226', '전쟁': '#6B4226',
  // Vietnamita (TMDB vi-VN usa il prefisso "Phim " per i film; JustWatch/forme nude incluse).
  'Phim hành động': '#D4A574', 'Phim Hành Động': '#D4A574', 'Phiêu lưu': '#2E86AB', 'Phim phiêu lưu': '#2E86AB', 'Phim Phiêu Lưu': '#2E86AB', 'Hoạt hình': '#E67E22',
  'Phim hoạt hình': '#E67E22', 'Phim Hoạt Hình': '#E67E22', 'Hài': '#F4D03F', 'Phim hài': '#F4D03F', 'Phim Hài': '#F4D03F', 'Hình sự': '#2C3E50',
  'Phim hình sự': '#2C3E50', 'Phim Hình Sự': '#2C3E50', 'Tội phạm': '#2C3E50', 'Phim tội phạm': '#2C3E50', 'Phim Tội Phạm': '#2C3E50', 'Tài liệu': '#7F8C8D',
  'Phim tài liệu': '#7F8C8D', 'Phim Tài Liệu': '#7F8C8D', 'Chính kịch': '#5D6D7E', 'Phim chính kịch': '#5D6D7E', 'Phim Chính Kịch': '#5D6D7E', 'Gia đình': '#2ECC71',
  'Phim gia đình': '#2ECC71', 'Phim Gia Đình': '#2ECC71', 'Giả tưởng': '#8E44AD', 'Phim giả tưởng': '#8E44AD', 'Phim Giả Tưởng': '#8E44AD', 'Giả tượng': '#8E44AD',
  'Phim giả tượng': '#8E44AD', 'Phim Giả Tượng': '#8E44AD', 'Lịch sử': '#A67B5B', 'Phim lịch sử': '#A67B5B', 'Phim Lịch Sử': '#A67B5B', 'Kinh dị': '#8B0000',
  'Phim kinh dị': '#8B0000', 'Phim Kinh Dị': '#8B0000', 'Nhạc': '#1ABC9C', 'Phim nhạc': '#1ABC9C', 'Phim Nhạc': '#1ABC9C', 'Âm nhạc': '#1ABC9C',
  'Phim âm nhạc': '#1ABC9C', 'Phim Âm Nhạc': '#1ABC9C', 'Bí ẩn': '#6C3483', 'Phim bí ẩn': '#6C3483', 'Phim Bí Ẩn': '#6C3483', 'Lãng mạn': '#E74C3C',
  'Phim lãng mạn': '#E74C3C', 'Phim Lãng Mạn': '#E74C3C', 'Khoa học viễn tưởng': '#3498DB', 'Phim khoa học viễn tưởng': '#3498DB', 'Phim Khoa Học Viễn Tưởng': '#3498DB', 'Gây cấn': '#4A4A4A',
  'Phim gây cấn': '#4A4A4A', 'Phim Gây Cấn': '#4A4A4A', 'Giật gân': '#4A4A4A', 'Phim giật gân': '#4A4A4A', 'Phim Giật Gân': '#4A4A4A', 'Phim chiến tranh': '#6B4226',
  'Phim Chiến Tranh': '#6B4226', 'Miền Tây': '#A0522D', 'Phim miền tây': '#A0522D', 'Phim Miền Tây': '#A0522D', 'Cao bồi': '#A0522D', 'Phim cao bồi': '#A0522D',
  'Phim Cao Bồi': '#A0522D', 'Chương trình truyền hình': '#5D6D7E', 'Chương Trình Truyền Hình': '#5D6D7E',
  // Generi composti TV grezzi (sicurezza: il badge normalizza a monte, ma un
  // valore grezzo da mapping storici/cache non deve mai degradare a grigio).
  'Sci-Fi & Fantasy': '#3498DB', 'Action & Adventure': '#D4A574', 'War & Politics': '#6B4226', 'Viễn tưởng': '#3498DB', 'Hành động': '#D4A574', 'Chiến tranh': '#6B4226', 'حركة ومغامرة': '#D4A574', 'خيال علمي وفانتازيا': '#3498DB', 'حرب وسياسة': '#6B4226', 'Aksiyon & Macera': '#D4A574', 'Bilim Kurgu & Fantazi': '#3498DB',
  'Pembe Dizi': '#5D6D7E', 'Gerçeklik': '#7F8C8D', 'Haber': '#7F8C8D', 'TV film': '#5D6D7E', 'TV Film': '#5D6D7E', 'TV-film': '#5D6D7E', 'TV Movie': '#5D6D7E',
  'Kids': '#2ECC71', 'News': '#7F8C8D', 'Reality': '#7F8C8D', 'Soap': '#5D6D7E', 'Talk': '#7F8C8D',
  'فيلم تلفازي': '#5D6D7E', 'أطفال': '#2ECC71', 'أخبار': '#7F8C8D', 'واقع': '#7F8C8D', 'حوار': '#7F8C8D', 'أوبرا صابونية': '#5D6D7E',
  // Malese (TMDB ms-MY; dove TMDB non traduce vale il fallback inglese).
  // Komedi/Drama/Romantik/Thriller sono già coperti da altre lingue.
  'Aksi': '#D4A574', 'Pengembaraan': '#2E86AB', 'Animasi': '#E67E22', 'Jenayah': '#2C3E50', 'Dokumentari': '#7F8C8D',
  'Keluarga': '#2ECC71', 'Fantasi': '#8E44AD', 'Sejarah': '#A67B5B', 'Seram': '#8B0000', 'Muzik': '#1ABC9C',
  'Misteri': '#6C3483', 'Percintaan': '#E74C3C', 'Cinta': '#E74C3C', 'Fiksyen Sains': '#3498DB', 'Cereka Sains': '#3498DB',
  '動作': '#D4A574', '冒險': '#2E86AB', '動畫': '#E67E22', '喜劇': '#F4D03F', '犯罪': '#2C3E50',
  '紀錄片': '#7F8C8D', '劇情': '#5D6D7E', '家庭': '#2ECC71', '奇幻': '#8E44AD', '歷史': '#A67B5B',
  '恐怖': '#8B0000', '音樂': '#1ABC9C', '懸疑': '#6C3483', '愛情': '#E74C3C', '科幻': '#3498DB',
  '電視電影': '#5D6D7E', '驚悚': '#4A4A4A', '戰爭': '#6B4226', '西部': '#A0522D', '兒童': '#2ECC71',
  '新聞': '#7F8C8D', '實境': '#7F8C8D', '連續劇': '#5D6D7E', '談話節目': '#7F8C8D',
  'Filem TV': '#5D6D7E', 'Cemas': '#4A4A4A', 'Perang': '#6B4226', 'Barat': '#A0522D', 'Koboi': '#A0522D',
  'Kanak-kanak': '#2ECC71', 'Berita': '#7F8C8D', 'Realiti': '#7F8C8D', 'Bual Bicara': '#7F8C8D', 'Opera Sabun': '#5D6D7E',
}
