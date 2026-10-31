/** Sample playlists and a sample music folder, so the page can be tried without an export. */

/** @param {string} title @param {string} artist @param {string} album */
const t = (title, artist, album) => ({ title, artist, album, uri: "" });

/** @type {import("./spotify.js").Playlist[]} */
export const DEMO_PLAYLISTS = [
  {
    name: "Liked Songs",
    skipped: 0,
    tracks: [
      t("Bohemian Rhapsody - Remastered 2011", "Queen", "A Night At The Opera (2011 Remaster)"),
      t("Get Lucky (feat. Pharrell Williams & Nile Rodgers)", "Daft Punk", "Random Access Memories"),
      t("Garota de Ipanema", "João Gilberto", "Getz/Gilberto"),
      t("Hurt", "Johnny Cash", "American IV: The Man Comes Around"),
      t("Clair de Lune", "Claude Debussy", "Suite bergamasque"),
    ],
  },
  {
    name: "Late night coding",
    skipped: 1,
    tracks: [
      t("Wish You Were Here", "Pink Floyd", "Wish You Were Here"),
      t("Teardrop", "Massive Attack", "Mezzanine"),
      t("Windowlicker", "Aphex Twin", "Windowlicker"),
      t("Get Lucky (feat. Pharrell Williams & Nile Rodgers)", "Daft Punk", "Random Access Memories"),
    ],
  },
];

export const DEMO_FOLDER = [
  "Queen/A Night at the Opera/11 - Bohemian Rhapsody.flac",
  "Daft Punk/Random Access Memories/08 - Get Lucky.flac",
  "João Gilberto/Getz Gilberto/01 - Garota de Ipanema.mp3",
  "Nine Inch Nails/The Downward Spiral/14 - Hurt.mp3",
  "Pink Floyd/Wish You Were Here/04 - Wish You Were Here.flac",
  "Massive Attack/Mezzanine/03 - Teardrop.mp3",
  "Massive Attack/Mezzanine/cover.jpg",
];
