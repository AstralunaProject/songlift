import { readExport } from "./spotify.js";
import { openZip } from "./zip.js";

/** @typedef {import("./spotify.js").Playlist} Playlist */

const WANTED = /(^|\/)(Playlist\d*|YourLibrary)\.json$/i;

/**
 * Accepts the my_spotify_data.zip Spotify emails, or the JSON files already extracted from it.
 * @param {File[] | Blob[]} files
 * @returns {Promise<Playlist[]>}
 */
export async function loadSpotify(files) {
  /** @type {{ name: string, text: string }[]} */
  const found = [];
  const decoder = new TextDecoder();
  for (const file of files) {
    const name = "name" in file ? String(file.name) : "";
    if (/\.json$/i.test(name)) {
      if (WANTED.test(name)) found.push({ name, text: await file.text() });
      continue;
    }
    const zip = await openZip(file);
    for (const entry of zip.entries.filter((e) => WANTED.test(e.name))) {
      found.push({ name: entry.name, text: decoder.decode(await zip.read(entry)) });
    }
  }
  if (found.length === 0) {
    throw new Error("No playlists found. Use the ZIP from Spotify's \"Download your data\" (Account data), or its Playlist1.json.");
  }
  const playlists = readExport(found);
  if (playlists.length === 0) throw new Error("The export has no playlists or liked songs.");
  return playlists;
}
