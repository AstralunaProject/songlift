/**
 * Reads the playlists out of Spotify's "Account data" export: Playlist1.json (Playlist2.json and
 * so on for large libraries) and YourLibrary.json for liked songs. Field names follow the files
 * as Spotify writes them: `trackName`, `artistName`, `albumName`, `trackUri`.
 *
 * @typedef {{ title: string, artist: string, album: string, uri: string }} Track
 * @typedef {{ name: string, tracks: Track[], skipped: number }} Playlist
 */

export const LIKED_SONGS = "Liked Songs";

/** @param {unknown} value */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/** @param {any} item @returns {Track | null} */
function trackOf(item) {
  const track = item?.track;
  if (!track) return null;
  const title = text(track.trackName);
  if (!title) return null;
  return { title, artist: text(track.artistName), album: text(track.albumName), uri: text(track.trackUri) };
}

/**
 * Podcast episodes, audiobooks and local files have no catalogue match, so they are counted
 * instead of listed.
 * @param {unknown} data parsed Playlist*.json
 * @returns {Playlist[]}
 */
export function parsePlaylists(data) {
  const list = Array.isArray(data) ? data : /** @type {any} */ (data)?.playlists;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const name = text(entry?.name);
    if (!name || !Array.isArray(entry.items)) return [];
    /** @type {Track[]} */
    const tracks = [];
    let skipped = 0;
    for (const item of entry.items) {
      const track = trackOf(item);
      if (track) tracks.push(track);
      else skipped++;
    }
    return [{ name, tracks, skipped }];
  });
}

/** @param {unknown} data parsed YourLibrary.json @returns {Playlist | null} */
export function parseLibrary(data) {
  const saved = /** @type {any} */ (data)?.tracks;
  if (!Array.isArray(saved) || saved.length === 0) return null;
  const tracks = saved.flatMap((item) => {
    const title = text(item?.track);
    return title ? [{ title, artist: text(item.artist), album: text(item.album), uri: text(item.uri) }] : [];
  });
  return { name: LIKED_SONGS, tracks, skipped: saved.length - tracks.length };
}

/**
 * @param {{ name: string, text: string }[]} files JSON files from the export, any folder
 * @returns {Playlist[]}
 */
export function readExport(files) {
  /** @type {Playlist[]} */
  const playlists = [];
  /** @type {Playlist | null} */
  let liked = null;
  for (const file of files) {
    const base = file.name.split("/").pop() ?? "";
    if (/^Playlist\d*\.json$/i.test(base)) playlists.push(...parsePlaylists(JSON.parse(file.text)));
    else if (/^YourLibrary\.json$/i.test(base)) liked = parseLibrary(JSON.parse(file.text));
  }
  return liked ? [liked, ...playlists] : playlists;
}
