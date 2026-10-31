import { baseTitle, queries } from "./match.js";
import { md5 } from "./md5.js";

/**
 * Where songs can be found: a Subsonic-compatible server (Navidrome, Gonic, Airsonic), Jellyfin,
 * or a local music folder. Each one turns a Spotify track into candidates; scoring is shared.
 *
 * @typedef {import("./match.js").Candidate} Candidate
 * @typedef {import("./spotify.js").Track} Track
 * @typedef {{
 *   name: string,
 *   find: (track: Track) => Promise<Candidate[]>,
 *   createPlaylist?: (name: string, ids: string[]) => Promise<string>,
 * }} Source
 * @typedef {typeof globalThis.fetch} Fetch
 */

export class SourceError extends Error {}

/** @param {string} url */
function baseUrl(url) {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) throw new SourceError("The server address must start with http:// or https://.");
  return trimmed;
}

/** @param {Fetch} fetcher @param {string} url @param {RequestInit} [init] */
async function json(fetcher, url, init) {
  let response;
  try {
    response = await fetcher(url, init);
  } catch {
    throw new SourceError("The server did not answer. Check the address, and that it is reachable from this browser.");
  }
  if (response.status === 401 || response.status === 403) throw new SourceError("The server refused the username or password.");
  if (!response.ok) throw new SourceError(`The server answered with HTTP ${response.status}.`);
  return response.json();
}

const SUBSONIC_VERSION = "1.16.1";
const BATCH = 100;

/**
 * Token auth (t = md5(password + salt)) keeps the password itself out of the URLs.
 * @param {{ url: string, user: string, password: string, fetch?: Fetch, salt?: string }} options
 * @returns {Source & { ping: () => Promise<void> }}
 */
export function subsonic({ url, user, password, fetch: fetcher = globalThis.fetch.bind(globalThis), salt }) {
  const root = `${baseUrl(url)}/rest/`;
  const nonce = salt ?? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  const token = md5(password + nonce);

  /** @param {string} method @param {[string, string][]} [extra] */
  async function call(method, extra = []) {
    const params = new URLSearchParams([["u", user], ["t", token], ["s", nonce], ["v", SUBSONIC_VERSION], ["c", "songlift"], ["f", "json"], ...extra]);
    const body = (await json(fetcher, `${root}${method}?${params}`))?.["subsonic-response"];
    if (!body) throw new SourceError("This address does not look like a Subsonic or Navidrome server.");
    if (body.status !== "ok") {
      const code = body.error?.code;
      throw new SourceError(code === 40 || code === 41 ? "Wrong username or password." : (body.error?.message ?? "The server reported an error."));
    }
    return body;
  }

  return {
    name: "Subsonic",
    async ping() {
      await call("ping");
    },
    async find(track) {
      for (const query of queries(track)) {
        const body = await call("search3", [["query", query], ["songCount", "20"], ["artistCount", "0"], ["albumCount", "0"]]);
        /** @type {any[]} */
        const songs = body.searchResult3?.song ?? [];
        if (songs.length) {
          return songs.map((s) => ({ id: String(s.id), title: String(s.title ?? ""), artist: String(s.artist ?? ""), album: String(s.album ?? ""), path: s.path }));
        }
      }
      return [];
    },
    async createPlaylist(name, ids) {
      const created = await call("createPlaylist", [["name", name], ...ids.slice(0, BATCH).map((id) => /** @type {[string, string]} */ (["songId", id]))]);
      const id = created.playlist?.id;
      if (!id) throw new SourceError("The server created the playlist but did not return it. It needs Subsonic API 1.14 or newer.");
      for (let start = BATCH; start < ids.length; start += BATCH) {
        await call("updatePlaylist", [["playlistId", String(id)], ...ids.slice(start, start + BATCH).map((s) => /** @type {[string, string]} */ (["songIdToAdd", s]))]);
      }
      return String(id);
    },
  };
}

/**
 * Jellyfin searches names only, so the query is the cleaned title and the artist is checked by score.
 * @param {{ url: string, user: string, password: string, fetch?: Fetch, deviceId?: string }} options
 * @returns {Source & { login: () => Promise<void> }}
 */
export function jellyfin({ url, user, password, fetch: fetcher = globalThis.fetch.bind(globalThis), deviceId = "songlift-browser" }) {
  const root = baseUrl(url);
  const client = `MediaBrowser Client="songlift", Device="Browser", DeviceId="${deviceId}", Version="0.1.0"`;
  let token = "";
  let userId = "";

  /** @param {string} path @param {RequestInit} [init] */
  function request(path, init = {}) {
    const auth = token ? `${client}, Token="${token}"` : client;
    return json(fetcher, `${root}${path}`, { ...init, headers: { "Content-Type": "application/json", Authorization: auth, ...init.headers } });
  }

  return {
    name: "Jellyfin",
    async login() {
      const session = await request("/Users/AuthenticateByName", { method: "POST", body: JSON.stringify({ Username: user, Pw: password }) });
      token = session?.AccessToken ?? "";
      userId = session?.User?.Id ?? "";
      if (!token || !userId) throw new SourceError("This address does not look like a Jellyfin server.");
    },
    async find(track) {
      const params = new URLSearchParams({
        userId,
        searchTerm: baseTitle(track.title),
        includeItemTypes: "Audio",
        recursive: "true",
        limit: "25",
        fields: "Path",
      });
      const result = await request(`/Items?${params}`);
      /** @type {any[]} */
      const items = result?.Items ?? [];
      return items.map((item) => ({
        id: String(item.Id),
        title: String(item.Name ?? ""),
        artist: (item.Artists ?? []).join(", ") || String(item.AlbumArtist ?? ""),
        album: String(item.Album ?? ""),
        path: item.Path,
      }));
    },
    async createPlaylist(name, ids) {
      const created = await request("/Playlists", { method: "POST", body: JSON.stringify({ Name: name, Ids: ids, UserId: userId, MediaType: "Audio" }) });
      if (!created?.Id) throw new SourceError("Jellyfin did not return the new playlist.");
      return String(created.Id);
    },
  };
}

const AUDIO = /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav|wma|alac|aiff?|ape|wv|mpc)$/i;

/**
 * Infers title, artist and album from the usual layouts: "Artist/Album/01 - Title.flac",
 * "Artist - Title.mp3", "Album/1-03 Title.m4a". Only names are read, never file contents.
 * @param {string} path relative path inside the chosen folder
 * @returns {Candidate | null}
 */
export function candidateFromPath(path) {
  const parts = path.split("/").filter(Boolean);
  const file = parts.pop() ?? "";
  if (!AUDIO.test(file)) return null;
  let title = file.replace(AUDIO, "").replace(/^\s*(\d+[-.]\s*)?\d+\s*([-.]|\s)\s*/, "");
  let artist = parts.at(-2) ?? "";
  const album = parts.at(-1) ?? "";
  const dash = title.indexOf(" - ");
  if (dash > 0) {
    artist = title.slice(0, dash);
    title = title.slice(dash + 3);
  }
  return { id: path, title, artist, album, path };
}

/**
 * @param {string[]} paths relative paths of every file in the folder
 * @returns {Source & { size: number }}
 */
export function folder(paths) {
  /** @type {Map<string, Candidate[]>} */
  const byWord = new Map();
  let size = 0;
  for (const path of paths) {
    const candidate = candidateFromPath(path);
    if (!candidate) continue;
    size++;
    const key = baseTitle(candidate.title).split(" ")[0] ?? "";
    byWord.set(key, [...(byWord.get(key) ?? []), candidate]);
  }
  return {
    name: "Folder",
    size,
    async find(track) {
      return byWord.get(baseTitle(track.title).split(" ")[0] ?? "") ?? [];
    },
  };
}
