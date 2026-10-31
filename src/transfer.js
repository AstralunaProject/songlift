import { best, MAYBE, SURE } from "./match.js";

/**
 * @typedef {import("./spotify.js").Track} Track
 * @typedef {import("./spotify.js").Playlist} Playlist
 * @typedef {import("./sources.js").Source} Source
 * @typedef {import("./match.js").Scored} Scored
 * @typedef {{ track: Track, match: Scored | null, status: "sure" | "maybe" | "missing" }} Result
 * @typedef {{ playlist: Playlist, results: Result[] }} Matched
 */

const PARALLEL = 4;

/** @param {Track} track */
const keyOf = (track) => `${track.title}\u0000${track.artist}\u0000${track.album}`;

/** @param {Scored | null} match @returns {Result["status"]} */
function statusOf(match) {
  if (!match || match.score < MAYBE) return "missing";
  return match.score >= SURE ? "sure" : "maybe";
}

/**
 * Matches every track of the chosen playlists. Songs repeated across playlists (common with liked
 * songs) are looked up once.
 * @param {Playlist[]} playlists @param {Source} source
 * @param {(done: number, total: number) => void} [progress]
 * @returns {Promise<Matched[]>}
 */
export async function matchPlaylists(playlists, source, progress = () => {}) {
  /** @type {Map<string, Track>} */
  const unique = new Map();
  for (const playlist of playlists) for (const track of playlist.tracks) unique.set(keyOf(track), track);

  /** @type {Map<string, Scored | null>} */
  const found = new Map();
  const queue = [...unique.entries()];
  let done = 0;
  progress(0, queue.length);
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, track] = next;
      found.set(key, best(track, await source.find(track)));
      progress(++done, unique.size);
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));

  return playlists.map((playlist) => ({
    playlist,
    results: playlist.tracks.map((track) => {
      const match = found.get(keyOf(track)) ?? null;
      return { track, match, status: statusOf(match) };
    }),
  }));
}

/**
 * Ids to put in the new playlist, in the original order, without repeating a song.
 * @param {Result[]} results @param {boolean} includeMaybe
 */
export function chosenIds(results, includeMaybe) {
  const ids = results.flatMap((r) => (r.match && (r.status === "sure" || (includeMaybe && r.status === "maybe")) ? [r.match.candidate.id] : []));
  return [...new Set(ids)];
}
