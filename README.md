# songlift

[![CI](https://github.com/AstralunaProject/songlift/actions/workflows/ci.yml/badge.svg)](https://github.com/AstralunaProject/songlift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Move your Spotify playlists to Navidrome, Jellyfin or plain M3U files from your data export. No Spotify API, no login, 100% in your browser.**

**[Open songlift →](https://astralunaproject.github.io/songlift/)** · no export yet? Try the sample data button.

![songlift matching two playlists against a music folder: found, maybe and missing songs](docs/screenshot.png)

## Why the export and not the API

In February 2026 Spotify limited new developer apps to five users and made them depend on the owner's Premium subscription ([migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)). Free transfer tools built on the API stopped working for most people. The data export is available to every account and has every playlist and liked song in it.

## Where the playlists can go

| Destination | How songs are found | Result |
| --- | --- | --- |
| Navidrome, Gonic, Airsonic and other Subsonic servers | `search3` on your server | Playlists created on the server |
| Jellyfin | `/Items` search on your server | Playlists created on the server |
| A music folder | File and folder names only, nothing is read or uploaded | `.m3u8` files with paths relative to the folder |
| Anywhere | — | A CSV of every playlist, and a CSV of the songs your library is missing |

## How songs are matched

The export has title, artist and album for each song, but no duration or ISRC. songlift compares titles without the decorations Spotify adds and local tags rarely have (`- Remastered 2011`, `(feat. …)`, `[Live]`), then checks the main artist and the album:

- **Found:** same title and artist. Added to the playlist.
- **Maybe:** same title by another artist, or a partial title. You decide whether to include them.
- **Missing:** not in your library. They stay in the M3U8 as comments and go into the missing-songs CSV.

Podcast episodes, audiobooks and local files in a Spotify playlist are counted and skipped.

## Privacy and connections

- The export is read in the browser. songlift has no server, no account and no analytics.
- Your music server's password goes straight from the browser to that server and is not stored. Subsonic servers get a salted MD5 token, not the password.
- The page is served over HTTPS, so browsers block requests to an `http://` server. Reach the server over HTTPS (reverse proxy, Tailscale, Cloudflare Tunnel) or use the music folder option. Navidrome and Jellyfin both allow cross-origin requests by default.

## Getting your Spotify export

On spotify.com: *Account → Privacy settings → Download your data*, tick **Account data** and confirm the email. The ZIP arrives within a few days; drop it in as is, or just `Playlist1.json` and `YourLibrary.json` from inside it.

## Development

No build step and no runtime dependencies: plain ES modules, typed with JSDoc and checked by TypeScript.

```sh
npm install
npm run check   # TypeScript
npm test        # node:test, with Navidrome- and Jellyfin-like fake servers
npm run serve   # http://localhost:8000
```

```
src/
  spotify.js, load.js, zip.js   reading the export
  match.js                      title cleanup and scoring
  sources.js, md5.js            Subsonic, Jellyfin and folder sources
  transfer.js                   matching playlists, deduplicated lookups
  export.js, zipwrite.js        M3U8, CSV and the download ZIP
  app.js, demo.js               page
```

## License

[MIT](LICENSE). Not affiliated with Spotify, Navidrome or Jellyfin.
