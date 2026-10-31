import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { baseTitle, best, MAYBE, mainArtist, normalize, queries, score, SURE } from "../src/match.js";

/** @param {string} title @param {string} artist @param {string} [album] */
const track = (title, artist, album = "") => ({ title, artist, album, uri: "" });
/** @param {string} id @param {string} title @param {string} artist @param {string} [album] */
const song = (id, title, artist, album = "") => ({ id, title, artist, album });

describe("normalize", () => {
  test("drops accents, case and punctuation", () => {
    assert.equal(normalize("Ação & Reação!"), "acao and reacao");
    assert.equal(normalize("Don’t Stop Me Now"), "dont stop me now");
    assert.equal(normalize("ＡＢＣ"), "abc");
  });

  test("base titles lose remaster, live and featuring decorations", () => {
    assert.equal(baseTitle("Bohemian Rhapsody - Remastered 2011"), "bohemian rhapsody");
    assert.equal(baseTitle("Get Lucky (feat. Pharrell Williams & Nile Rodgers)"), "get lucky");
    assert.equal(baseTitle("Garota de Ipanema [Ao Vivo]"), "garota de ipanema");
    assert.equal(baseTitle("Song 2 - 2012 Remaster"), "song 2");
    assert.equal(baseTitle("Anti-Hero"), "anti hero");
    assert.equal(baseTitle("(I Can't Get No) Satisfaction"), "i cant get no satisfaction");
    assert.equal(baseTitle("Smells Like Teen Spirit - Live At Reading"), "smells like teen spirit");
    assert.equal(baseTitle("Song (Live) [2011 Remaster]"), "song");
  });

  test("main artist is the first credited one", () => {
    assert.equal(mainArtist("Daft Punk feat. Pharrell Williams"), "daft punk");
    assert.equal(mainArtist("Simon & Garfunkel"), "simon");
    assert.equal(mainArtist("Anitta; Cardi B"), "anitta");
    assert.equal(mainArtist("Caetano Veloso"), "caetano veloso");
  });
});

describe("score", () => {
  test("same song, different decoration, is sure", () => {
    const wanted = track("Bohemian Rhapsody - Remastered 2011", "Queen", "A Night At The Opera (2011 Remaster)");
    assert.ok(score(wanted, song("1", "Bohemian Rhapsody", "Queen", "A Night at the Opera")) >= SURE);
  });

  test("featured artists in the server tag still match", () => {
    const wanted = track("Get Lucky (feat. Pharrell Williams & Nile Rodgers)", "Daft Punk");
    assert.ok(score(wanted, song("1", "Get Lucky", "Daft Punk feat. Pharrell Williams & Nile Rodgers")) >= SURE);
  });

  test("same title by another artist is only a maybe", () => {
    const points = score(track("Hurt", "Johnny Cash"), song("1", "Hurt", "Nine Inch Nails"));
    assert.ok(points >= MAYBE && points < SURE, String(points));
  });

  test("different titles never match", () => {
    assert.equal(score(track("Yesterday", "The Beatles"), song("1", "Let It Be", "The Beatles")), 0);
  });

  test("best picks the studio album copy over a partial title hit", () => {
    const wanted = track("Wish You Were Here", "Pink Floyd", "Wish You Were Here");
    const top = best(wanted, [
      song("a", "Wish You Were Here (Live)", "Pink Floyd", "Pulse"),
      song("b", "Wish You Were Here", "Pink Floyd", "Wish You Were Here"),
      song("c", "Wish", "Pink Floyd"),
    ]);
    assert.equal(top?.candidate.id, "b");
  });
});

describe("queries", () => {
  test("cleaned title with artist first, then title alone", () => {
    assert.deepEqual(queries(track("Bohemian Rhapsody - Remastered 2011", "Queen")), ["bohemian rhapsody queen", "bohemian rhapsody"]);
    assert.deepEqual(queries(track("Intro", "")), ["intro"]);
  });
});
