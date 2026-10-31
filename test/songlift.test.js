import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { describe, test } from "node:test";
import { fileName, m3u8, missingCsv, playlistsCsv } from "../src/export.js";
import { loadSpotify } from "../src/load.js";
import { md5 } from "../src/md5.js";
import { candidateFromPath, folder, jellyfin, SourceError, subsonic } from "../src/sources.js";
import { LIKED_SONGS, parsePlaylists, readExport } from "../src/spotify.js";
import { chosenIds, matchPlaylists } from "../src/transfer.js";
import { openZip } from "../src/zip.js";
import { crc32, zipStore } from "../src/zipwrite.js";
import { fakeJellyfin, fakeSubsonic, LIBRARY, LIBRARY_JSON, PLAYLIST_JSON } from "./fixtures.js";

const exportFiles = [
  { name: "Spotify Account Data/Playlist1.json", text: JSON.stringify(PLAYLIST_JSON) },
  { name: "Spotify Account Data/YourLibrary.json", text: JSON.stringify(LIBRARY_JSON) },
  { name: "Spotify Account Data/StreamingHistory_music_0.json", text: "[]" },
];

describe("spotify export", () => {
  test("reads playlists, counts episodes as skipped and puts liked songs first", () => {
    const playlists = readExport(exportFiles);
    assert.deepEqual(playlists.map((p) => [p.name, p.tracks.length, p.skipped]), [[LIKED_SONGS, 1, 0], ["Road trip", 4, 1], ["Bossa", 2, 0]]);
    assert.equal(playlists[1].tracks[0].uri, "spotify:track:1");
  });

  test("ignores malformed content instead of crashing", () => {
    assert.deepEqual(parsePlaylists({ playlists: [{ name: "x" }, null, { items: [] }] }), []);
    assert.deepEqual(parsePlaylists("nope"), []);
  });

  test("loads from the ZIP Spotify sends, and from loose JSON files", async () => {
    const zip = await openZip(zipStore(exportFiles));
    assert.equal(zip.entries.length, 3);
    const fromZip = await loadSpotify([new File([zipStore(exportFiles)], "my_spotify_data.zip")]);
    assert.equal(fromZip.length, 3);
    const fromJson = await loadSpotify([new File([JSON.stringify(PLAYLIST_JSON)], "Playlist1.json")]);
    assert.equal(fromJson.length, 2);
    await assert.rejects(loadSpotify([new File(["{}"], "Userdata.json")]), /No playlists found/);
  });

  test("also reads a deflated ZIP", async () => {
    const data = new TextEncoder().encode(JSON.stringify(PLAYLIST_JSON));
    const packed = new Uint8Array(deflateRawSync(data));
    const name = new TextEncoder().encode("Playlist1.json");
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(8, 8, true); local.setUint32(18, packed.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(10, 8, true); central.setUint32(20, packed.length, true); central.setUint32(24, data.length, true); central.setUint16(28, name.length, true);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + name.length, true); end.setUint32(16, 30 + name.length + packed.length, true);
    const blob = new File([local.buffer, name, packed, central.buffer, name, end.buffer], "export.zip");
    assert.equal((await loadSpotify([blob])).length, 2);
  });
});

describe("subsonic", () => {
  const account = { user: "ana", password: "sesame" };

  test("token auth follows the spec example", () => {
    assert.equal(md5("sesamec19b2d"), "26719a1196d2a940705a59634eb18eab");
  });

  test("matches, then creates a playlist in batches", async () => {
    const server = fakeSubsonic(account);
    const source = subsonic({ url: "http://music.local:4533/", ...account, fetch: server.fetcher });
    await source.ping();
    const [road] = await matchPlaylists([readExport(exportFiles)[1]], source);
    assert.deepEqual(road.results.map((r) => r.status), ["sure", "sure", "maybe", "missing"]);
    assert.equal(road.results[0].match?.candidate.id, "s1");

    const ids = [...chosenIds(road.results, false), ...Array.from({ length: 150 }, (_, i) => `x${i}`)];
    const id = await /** @type {NonNullable<typeof source.createPlaylist>} */ (source.createPlaylist)("Road trip", ids);
    assert.deepEqual(server.playlists.get(id)?.slice(0, 2), ["s1", "s2"]);
    assert.equal(server.playlists.get(id)?.length, 152);
    assert.deepEqual(server.calls.filter((c) => c !== "search3"), ["ping", "createPlaylist", "updatePlaylist"]);
  });

  test("explains wrong passwords and wrong addresses", async () => {
    const server = fakeSubsonic(account);
    await assert.rejects(subsonic({ url: "http://music.local", user: "ana", password: "nope", fetch: server.fetcher }).ping(), /Wrong username or password/);
    await assert.rejects(subsonic({ url: "http://music.local/x", ...account, fetch: async () => Response.json({}) }).ping(), /does not look like a Subsonic/);
    await assert.rejects(subsonic({ url: "http://down.local", ...account, fetch: async () => { throw new TypeError("Failed to fetch"); } }).ping(), SourceError);
    assert.throws(() => subsonic({ url: "music.local", ...account }), /must start with http/);
  });
});

describe("jellyfin", () => {
  const account = { user: "ana", password: "pw" };

  test("logs in, matches by title and scores the artist, then creates the playlist", async () => {
    const server = fakeJellyfin(account);
    const source = jellyfin({ url: "https://jelly.example.com", ...account, fetch: server.fetcher });
    await source.login();
    const [bossa] = await matchPlaylists([readExport(exportFiles)[2]], source);
    assert.deepEqual(bossa.results.map((r) => r.status), ["sure", "sure"]);
    const id = await /** @type {NonNullable<typeof source.createPlaylist>} */ (source.createPlaylist)("Bossa", chosenIds(bossa.results, false));
    assert.deepEqual(server.playlists.get(id), { name: "Bossa", ids: ["s3", "s1"] });
  });

  test("rejects a wrong password", async () => {
    const server = fakeJellyfin(account);
    await assert.rejects(jellyfin({ url: "https://jelly.example.com", user: "ana", password: "x", fetch: server.fetcher }).login(), /refused/);
  });
});

describe("folder", () => {
  test("infers title, artist and album from common layouts", () => {
    assert.deepEqual(candidateFromPath("Queen/A Night at the Opera/11 - Bohemian Rhapsody.flac"), {
      id: "Queen/A Night at the Opera/11 - Bohemian Rhapsody.flac", title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera", path: "Queen/A Night at the Opera/11 - Bohemian Rhapsody.flac",
    });
    assert.equal(candidateFromPath("Misc/Daft Punk - Get Lucky.mp3")?.artist, "Daft Punk");
    assert.equal(candidateFromPath("Album/1-03 Track Name.m4a")?.title, "Track Name");
    assert.equal(candidateFromPath("Album/cover.jpg"), null);
  });

  test("matches a playlist against file names and writes an M3U8 with relative paths", async () => {
    const source = folder([...LIBRARY.map((s) => s.path), "Queen/A Night at the Opera/folder.jpg"]);
    assert.equal(source.size, 5);
    const [road] = await matchPlaylists([readExport(exportFiles)[1]], source);
    assert.equal(road.results[0].status, "sure");
    const file = m3u8(road, false);
    assert.match(file, /^#EXTM3U\n#PLAYLIST:Road trip\n#EXTINF:-1,Queen - Bohemian Rhapsody - Remastered 2011\nQueen\/A Night at the Opera\/11 - Bohemian Rhapsody\.flac\n/);
    assert.match(file, /# not found: Rick Astley - Never Gonna Give You Up/);
  });
});

describe("exports", () => {
  test("songs found in several playlists are looked up once", async () => {
    let lookups = 0;
    const source = { name: "count", find: async () => { lookups++; return []; } };
    await matchPlaylists(readExport(exportFiles).slice(1), source);
    assert.equal(lookups, 5);
  });

  test("CSV of playlists and of missing songs, quoting where needed", async () => {
    const playlists = readExport(exportFiles);
    assert.match(playlistsCsv(playlists), /^playlist,title,artist,album,spotify_uri\r\nLiked Songs,Wish You Were Here,Pink Floyd/);
    assert.match(playlistsCsv(playlists), /"Get Lucky \(feat\. Pharrell Williams & Nile Rodgers\)"|Get Lucky \(feat\. Pharrell Williams & Nile Rodgers\)/);
    const matched = await matchPlaylists(playlists.slice(1), { name: "empty", find: async () => [] });
    const missing = missingCsv(matched);
    assert.match(missing, /Bohemian Rhapsody - Remastered 2011,Queen,A Night At The Opera \(2011 Remaster\),Road trip; Bossa/);
    assert.equal(missing.trim().split("\r\n").length, 6);
  });

  test("safe file names and CRC32", () => {
    assert.equal(fileName('AC/DC: "Best" of?'), "AC_DC_ _Best_ of_");
    assert.equal(fileName("..."), "playlist");
    assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  });
});
