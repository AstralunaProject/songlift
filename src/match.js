/**
 * Matching a Spotify track (title, primary artist, album; no duration in the export) against
 * what a music server or a folder holds. Spotify titles carry suffixes that local tags rarely
 * have ("- Remastered 2011", "(feat. X)"), so comparisons run on a cleaned base title.
 *
 * @typedef {import("./spotify.js").Track} Track
 * @typedef {{ id: string, title: string, artist: string, album: string, path?: string }} Candidate
 * @typedef {{ candidate: Candidate, score: number }} Scored
 */

/** Score at or above which a candidate is taken without asking. */
export const SURE = 85;
/** Score at or above which a candidate is shown for review. */
export const MAYBE = 60;

const SUFFIX = /\s+-\s+(.*\b(remaster(ed)?|live|version|edit|mix|mono|stereo|demo|acoustic|single|deluxe|bonus|instrumental|recorded|from|radio)\b.*)$/i;
// Only brackets after the title are decoration: "(I Can't Get No) Satisfaction" keeps its own.
const BRACKETS = /(\S)\s*[([][^)\]]*[)\]]/g;
const FEATURING = /\s+(feat\.?|ft\.?|featuring|with)\s+.*$/i;

/** @param {string} value */
export function normalize(value) {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** "Bohemian Rhapsody - Remastered 2011" and "Song (feat. X) [Live]" lose the decoration. @param {string} title */
export function baseTitle(title) {
  let stripped = title.replace(SUFFIX, "");
  for (let previous = ""; previous !== stripped; ) {
    previous = stripped;
    stripped = stripped.replace(BRACKETS, "$1");
  }
  stripped = stripped.replace(FEATURING, "");
  return normalize(stripped) || normalize(title);
}

/** "A feat. B", "A; B", "A / B", "A, B" all start with A. @param {string} artist */
export function mainArtist(artist) {
  return normalize(artist.split(/\s*(?:;|\/|,|\bfeat\.?|\bft\.?|\bfeaturing\b|&| x |\bvs\.?)\s*/i)[0] ?? artist);
}

/** @param {string} haystack @param {string} needle */
function containsWords(haystack, needle) {
  if (!needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

/** @param {Track} track @param {Candidate} candidate */
export function score(track, candidate) {
  const wanted = baseTitle(track.title);
  const got = baseTitle(candidate.title);
  let points = 0;
  if (normalize(track.title) === normalize(candidate.title)) points += 65;
  else if (wanted === got) points += 60;
  else if (containsWords(got, wanted) || containsWords(wanted, got)) points += 35;
  else return 0;

  const artist = mainArtist(track.artist);
  const candidateArtist = normalize(candidate.artist);
  if (artist && candidateArtist === artist) points += 30;
  else if (artist && containsWords(candidateArtist, artist)) points += 25;
  else if (artist && containsWords(normalize(candidate.path ?? ""), artist)) points += 20;

  if (track.album && normalize(candidate.album) === normalize(track.album)) points += 10;
  return Math.min(points, 100);
}

/** @param {Track} track @param {Candidate[]} candidates @returns {Scored | null} */
export function best(track, candidates) {
  /** @type {Scored | null} */
  let top = null;
  for (const candidate of candidates) {
    const points = score(track, candidate);
    if (points > (top?.score ?? 0)) top = { candidate, score: points };
  }
  return top;
}

/**
 * Searches to try, most specific first. Navidrome requires every word to appear in title, artist
 * or album, so decorations are dropped before they can sink the match.
 * @param {Track} track
 */
export function queries(track) {
  const title = baseTitle(track.title);
  const artist = mainArtist(track.artist);
  return [...new Set([artist ? `${title} ${artist}` : title, title].filter(Boolean))];
}
