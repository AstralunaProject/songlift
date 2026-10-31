import { md5 } from "../src/md5.js";
import { normalize } from "../src/match.js";

/**
 * @typedef {{ id: string, title: string, artist: string, album: string, path: string }} Song
 */

export const LIBRARY = /** @type {Song[]} */ ([
  { id: "s1", title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera", path: "Queen/A Night at the Opera/11 - Bohemian Rhapsody.flac" },
  { id: "s2", title: "Get Lucky", artist: "Daft Punk feat. Pharrell Williams", album: "Random Access Memories", path: "Daft Punk/Random Access Memories/08 - Get Lucky.flac" },
  { id: "s3", title: "Garota de Ipanema", artist: "João Gilberto", album: "Getz/Gilberto", path: "João Gilberto/Getz Gilberto/01 - Garota de Ipanema.mp3" },
  { id: "s4", title: "Hurt", artist: "Nine Inch Nails", album: "The Downward Spiral", path: "Nine Inch Nails/The Downward Spiral/14 - Hurt.mp3" },
  { id: "s5", title: "Wish You Were Here", artist: "Pink Floyd", album: "Wish You Were Here", path: "Pink Floyd/Wish You Were Here/04 - Wish You Were Here.flac" },
]);

/** A Spotify export Playlist1.json, as written in 2025. */
export const PLAYLIST_JSON = {
  playlists: [
    {
      name: "Road trip",
      lastModifiedDate: "2025-07-31",
      collaborators: [],
      items: [
        { track: { trackName: "Bohemian Rhapsody - Remastered 2011", artistName: "Queen", albumName: "A Night At The Opera (2011 Remaster)", trackUri: "spotify:track:1" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
        { track: { trackName: "Get Lucky (feat. Pharrell Williams & Nile Rodgers)", artistName: "Daft Punk", albumName: "Random Access Memories", trackUri: "spotify:track:2" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
        { track: { trackName: "Hurt", artistName: "Johnny Cash", albumName: "American IV", trackUri: "spotify:track:3" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
        { track: { trackName: "Never Gonna Give You Up", artistName: "Rick Astley", albumName: "Whenever You Need Somebody", trackUri: "spotify:track:4" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
        { track: null, episode: { episodeName: "Ep. 1", showName: "Some Podcast" }, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
      ],
      description: null,
      numberOfFollowers: 0,
    },
    {
      name: "Bossa",
      lastModifiedDate: "2025-07-31",
      collaborators: [],
      items: [
        { track: { trackName: "Garota de Ipanema", artistName: "João Gilberto", albumName: "Getz/Gilberto", trackUri: "spotify:track:5" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
        { track: { trackName: "Bohemian Rhapsody - Remastered 2011", artistName: "Queen", albumName: "A Night At The Opera (2011 Remaster)", trackUri: "spotify:track:1" }, episode: null, audiobook: null, localTrack: null, addedDate: "2024-08-17" },
      ],
      description: null,
      numberOfFollowers: 0,
    },
  ],
};

export const LIBRARY_JSON = {
  tracks: [{ artist: "Pink Floyd", album: "Wish You Were Here", track: "Wish You Were Here", uri: "spotify:track:6" }],
  albums: [],
  shows: [],
};

/**
 * Navidrome-like Subsonic server: token auth, search3 requiring every word to appear in title,
 * artist or album (as Navidrome's FTS5 search does), createPlaylist and updatePlaylist.
 * @param {{ user: string, password: string }} account
 */
export function fakeSubsonic(account) {
  /** @type {Map<string, string[]>} */
  const playlists = new Map();
  /** @type {string[]} */
  const calls = [];
  /** @type {typeof fetch} */
  const fetcher = async (input) => {
    const url = new URL(String(input));
    const method = url.pathname.split("/").pop() ?? "";
    calls.push(method);
    const p = url.searchParams;
    /** @param {object} body */
    const reply = (body) => new Response(JSON.stringify({ "subsonic-response": { status: "ok", version: "1.16.1", ...body } }));
    if (!url.pathname.startsWith("/rest/")) return new Response("not found", { status: 404 });
    if (p.get("u") !== account.user || p.get("t") !== md5(account.password + p.get("s"))) {
      return new Response(JSON.stringify({ "subsonic-response": { status: "failed", error: { code: 40, message: "Wrong username or password" } } }));
    }
    if (method === "ping") return reply({});
    if (method === "search3") {
      const words = normalize(p.get("query") ?? "").split(" ").filter(Boolean);
      const song = LIBRARY.filter((s) => {
        const hay = ` ${normalize(`${s.title} ${s.artist} ${s.album}`)} `;
        return words.every((w) => hay.includes(` ${w}`));
      });
      return reply({ searchResult3: { song } });
    }
    if (method === "createPlaylist") {
      const id = `pl${playlists.size + 1}`;
      playlists.set(id, p.getAll("songId"));
      return reply({ playlist: { id, name: p.get("name"), songCount: p.getAll("songId").length } });
    }
    if (method === "updatePlaylist") {
      playlists.get(p.get("playlistId") ?? "")?.push(...p.getAll("songIdToAdd"));
      return reply({});
    }
    return new Response("unknown", { status: 404 });
  };
  return { fetcher, playlists, calls };
}

/**
 * Jellyfin-like server: AuthenticateByName, /Items searching by name only, /Playlists.
 * @param {{ user: string, password: string }} account
 */
export function fakeJellyfin(account) {
  /** @type {Map<string, { name: string, ids: string[] }>} */
  const playlists = new Map();
  /** @type {typeof fetch} */
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    const auth = String(/** @type {Record<string, string>} */ (init.headers ?? {}).Authorization ?? "");
    if (url.pathname === "/Users/AuthenticateByName") {
      const body = JSON.parse(String(init.body));
      if (body.Username !== account.user || body.Pw !== account.password) return new Response("", { status: 401 });
      return Response.json({ AccessToken: "tok", User: { Id: "u1" } });
    }
    if (!auth.includes('Token="tok"')) return new Response("", { status: 401 });
    if (url.pathname === "/Items") {
      const term = normalize(url.searchParams.get("searchTerm") ?? "");
      const Items = LIBRARY.filter((s) => normalize(s.title).includes(term)).map((s) => ({
        Id: s.id, Name: s.title, Artists: s.artist.split(" feat. "), AlbumArtist: s.artist, Album: s.album, Path: `/music/${s.path}`,
      }));
      return Response.json({ Items, TotalRecordCount: Items.length });
    }
    if (url.pathname === "/Playlists" && init.method === "POST") {
      const body = JSON.parse(String(init.body));
      const Id = `jp${playlists.size + 1}`;
      playlists.set(Id, { name: body.Name, ids: body.Ids });
      return Response.json({ Id });
    }
    return new Response("", { status: 404 });
  };
  return { fetcher, playlists };
}
