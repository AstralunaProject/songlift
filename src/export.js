/**
 * @typedef {import("./transfer.js").Matched} Matched
 * @typedef {import("./spotify.js").Playlist} Playlist
 */

/** @param {string} value */
function csvField(value) {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** @param {string[][]} rows */
function csv(rows) {
  return `${rows.map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`;
}

/** Every track of every playlist, for other converters or a spreadsheet. @param {Playlist[]} playlists */
export function playlistsCsv(playlists) {
  return csv([
    ["playlist", "title", "artist", "album", "spotify_uri"],
    ...playlists.flatMap((p) => p.tracks.map((t) => [p.name, t.title, t.artist, t.album, t.uri])),
  ]);
}

/** What the library is missing: a shopping list. @param {Matched[]} matched */
export function missingCsv(matched) {
  const seen = new Set();
  /** @type {string[][]} */
  const rows = [["title", "artist", "album", "playlists"]];
  /** @type {Map<string, Set<string>>} */
  const where = new Map();
  for (const { playlist, results } of matched) {
    for (const r of results) {
      if (r.status !== "missing") continue;
      const key = `${r.track.title}|${r.track.artist}|${r.track.album}`;
      where.set(key, (where.get(key) ?? new Set()).add(playlist.name));
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push([r.track.title, r.track.artist, r.track.album, ""]);
    }
  }
  for (const row of rows.slice(1)) row[3] = [...(where.get(`${row[0]}|${row[1]}|${row[2]}`) ?? [])].join("; ");
  return csv(rows);
}

/**
 * M3U8 with paths relative to the chosen music folder (or as the server reports them). Songs that
 * were not found stay in the file as comments, so the playlist order and gaps are visible.
 * @param {Matched} matched @param {boolean} includeMaybe
 */
export function m3u8({ playlist, results }, includeMaybe) {
  const lines = ["#EXTM3U", `#PLAYLIST:${playlist.name}`];
  for (const r of results) {
    const label = `${r.track.artist} - ${r.track.title}`;
    const use = r.match?.candidate.path && (r.status === "sure" || (includeMaybe && r.status === "maybe"));
    if (use) lines.push(`#EXTINF:-1,${label}`, /** @type {string} */ (r.match?.candidate.path));
    else lines.push(`# not found: ${label}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Safe file name across Windows, macOS and Linux. @param {string} name */
export function fileName(name) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^[. ]+|[. ]+$/g, "").slice(0, 120) || "playlist";
}
