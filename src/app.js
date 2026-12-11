import { fileName, m3u8, missingCsv, playlistsCsv } from "./export.js";
import { loadSpotify } from "./load.js";
import { folder, jellyfin, SourceError, subsonic } from "./sources.js";
import { chosenIds, matchPlaylists } from "./transfer.js";
import { zipStore } from "./zipwrite.js";

/**
 * @typedef {import("./spotify.js").Playlist} Playlist
 * @typedef {import("./sources.js").Source} Source
 * @typedef {import("./transfer.js").Matched} Matched
 * @typedef {"subsonic" | "jellyfin" | "folder" | "csv"} Target
 */

/**
 * @template {typeof HTMLElement} T
 * @param {string} id @param {T} type
 * @returns {InstanceType<T>}
 */
function element(id, type) {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing`);
  return /** @type {InstanceType<T>} */ (found);
}

const fileInput = element("file", HTMLInputElement);
const drop = element("drop", HTMLLabelElement);
const loadError = element("loadError", HTMLParagraphElement);
const picker = element("picker", HTMLDivElement);
const list = element("playlists", HTMLUListElement);
const summary = element("summary", HTMLParagraphElement);
const toggleAll = element("toggleAll", HTMLButtonElement);
const step2 = element("step2", HTMLElement);
const step3 = element("step3", HTMLElement);
const serverForm = element("serverForm", HTMLFormElement);
const urlInput = element("url", HTMLInputElement);
const mixed = element("mixed", HTMLParagraphElement);
const folderPanel = element("folderPanel", HTMLDivElement);
const folderInput = element("folderInput", HTMLInputElement);
const folderInfo = element("folderInfo", HTMLParagraphElement);
const matchFolder = element("matchFolder", HTMLButtonElement);
const csvPanel = element("csvPanel", HTMLDivElement);
const progress = element("progress", HTMLDivElement);
const bar = element("bar", HTMLProgressElement);
const progressText = element("progressText", HTMLParagraphElement);
const matchError = element("matchError", HTMLParagraphElement);
const includeMaybe = element("includeMaybe", HTMLInputElement);
const results = element("results", HTMLDivElement);
const finish = element("finish", HTMLButtonElement);
const finishStatus = element("finishStatus", HTMLParagraphElement);

/** @type {Playlist[]} */
let playlists = [];
/** @type {Target} */
let target = "subsonic";
/** @type {Source | null} */
let source = null;
/** @type {Matched[]} */
let matched = [];
/** The tab the current results were matched for; step 3 acts on it, not on the tab open now. */
/** @type {Target | null} */
let matchedTarget = null;
/** @type {(Source & { size: number }) | null} */
let folderSource = null;

/** @param {string} name @param {Blob} blob */
function download(name, blob) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** @param {HTMLElement} box @param {string} message */
function showError(box, message) {
  box.textContent = message;
  box.hidden = false;
}

function selected() {
  const boxes = [...list.querySelectorAll("input")];
  return playlists.filter((_, i) => boxes[i]?.checked);
}

function updateSummary() {
  const chosen = selected();
  const tracks = chosen.reduce((sum, p) => sum + p.tracks.length, 0);
  summary.textContent = `${chosen.length} of ${playlists.length} playlists selected, ${tracks.toLocaleString("en-US")} songs.`;
  toggleAll.textContent = chosen.length === playlists.length ? "Select none" : "Select all";
  for (const button of document.querySelectorAll("#matchServer, #matchFolder, #downloadCsv")) {
    /** @type {HTMLButtonElement} */ (button).disabled = chosen.length === 0 || (button.id === "matchFolder" && !folderSource);
  }
}

/** @param {Playlist[]} loaded */
function showPlaylists(loaded) {
  playlists = loaded;
  loadError.hidden = true;
  list.replaceChildren(
    ...loaded.map((playlist) => {
      const li = document.createElement("li");
      const label = document.createElement("label");
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: true });
      box.addEventListener("change", updateSummary);
      const extra = playlist.skipped ? `, ${playlist.skipped} podcast or local` : "";
      label.append(box, playlist.name, Object.assign(document.createElement("small"), { textContent: `${playlist.tracks.length} song${playlist.tracks.length === 1 ? "" : "s"}${extra}` }));
      li.append(label);
      return li;
    }),
  );
  picker.hidden = false;
  step2.hidden = false;
  step3.hidden = true;
  updateSummary();
}

/** @param {File[]} files */
async function load(files) {
  try {
    showPlaylists(await loadSpotify(files));
  } catch (error) {
    showError(loadError, error instanceof Error ? error.message : String(error));
  }
}

/** @param {Target} next */
function selectTarget(next) {
  target = next;
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const chosen = tab.getAttribute("data-target") === next;
    tab.setAttribute("aria-selected", String(chosen));
    tab.setAttribute("tabindex", chosen ? "0" : "-1"); // one tab stop; arrows move between tabs
  }
  serverForm.setAttribute("aria-labelledby", `tab-${next === "jellyfin" ? "jellyfin" : "subsonic"}`);
  serverForm.hidden = next !== "subsonic" && next !== "jellyfin";
  folderPanel.hidden = next !== "folder";
  csvPanel.hidden = next !== "csv";
  urlInput.placeholder = next === "jellyfin" ? "https://jellyfin.example.com" : "https://music.example.com";
  matchError.hidden = true;
  if (matchedTarget) step3.hidden = next !== matchedTarget;
  checkMixed();
}

function checkMixed() {
  mixed.hidden = !(location.protocol === "https:" && /^http:\/\//i.test(urlInput.value.trim()));
}

/** @param {Source} chosenSource */
async function runMatch(chosenSource) {
  matchError.hidden = true;
  progress.hidden = false;
  progressText.textContent = "Connecting…";
  const matchingFor = target;
  try {
    source = chosenSource;
    matched = await matchPlaylists(selected(), chosenSource, (done, total) => {
      bar.max = Math.max(1, total);
      bar.value = done;
      progressText.textContent = `Looking up songs: ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
    });
    progress.hidden = true;
    matchedTarget = matchingFor;
    renderResults();
    step3.hidden = target !== matchedTarget;
  } catch (error) {
    progress.hidden = true;
    showError(matchError, error instanceof SourceError || error instanceof Error ? error.message : String(error));
  }
}

function renderResults() {
  const includeMaybeTracks = includeMaybe.checked;
  results.replaceChildren(
    ...matched.map(({ playlist, results: rows }) => {
      const count = (/** @type {string} */ status) => rows.filter((r) => r.status === status).length;
      const details = document.createElement("details");
      details.className = "result";
      const head = document.createElement("summary");
      head.append(
        Object.assign(document.createElement("strong"), { textContent: playlist.name }),
        Object.assign(document.createElement("span"), { className: "sure", textContent: `${count("sure")} found` }),
        Object.assign(document.createElement("span"), { className: "maybe", textContent: `${count("maybe")} maybe` }),
        Object.assign(document.createElement("span"), { className: "missing", textContent: `${count("missing")} missing` }),
      );
      const items = document.createElement("ol");
      for (const row of rows) {
        const li = document.createElement("li");
        li.append(
          Object.assign(document.createElement("em"), { className: row.status, textContent: row.status === "sure" ? "Found" : row.status === "maybe" ? "Maybe" : "Missing" }),
          Object.assign(document.createElement("b"), { textContent: row.track.title }),
          ` · ${row.track.artist}`,
        );
        if (row.match && row.status !== "missing") {
          const { candidate } = row.match;
          li.append(Object.assign(document.createElement("small"), { textContent: `→ ${candidate.title} · ${candidate.artist}${candidate.album ? ` · ${candidate.album}` : ""}` }));
        }
        items.append(li);
      }
      details.append(head, items);
      return details;
    }),
  );
  const total = matched.reduce((sum, m) => sum + chosenIds(m.results, includeMaybeTracks).length, 0);
  finish.textContent = matchedTarget === "folder" ? `Download ${matched.length} M3U8 file${matched.length === 1 ? "" : "s"}` : `Create ${matched.length} playlist${matched.length === 1 ? "" : "s"} (${total} songs)`;
  finish.disabled = total === 0;
  finishStatus.textContent = "";
  step3.hidden = false;
  step3.scrollIntoView({ behavior: "smooth" });
}

async function finishTransfer() {
  const withMaybe = includeMaybe.checked;
  if (matchedTarget === "folder") {
    const files = matched.map((m) => ({ name: `${fileName(m.playlist.name)}.m3u8`, text: m3u8(m, withMaybe) }));
    if (files.length === 1) download(files[0].name, new Blob([files[0].text], { type: "audio/x-mpegurl" }));
    else download("songlift-playlists.zip", zipStore(files));
    finishStatus.textContent = "Saved. Put the files in your music folder (the paths are relative to it) or open them in your player.";
    return;
  }
  const create = source?.createPlaylist;
  if (!create) return;
  finish.disabled = true;
  let created = 0;
  try {
    for (const m of matched) {
      const ids = chosenIds(m.results, withMaybe);
      if (ids.length === 0) continue;
      finishStatus.textContent = `Creating “${m.playlist.name}”…`;
      await create(m.playlist.name, ids);
      created++;
    }
    finishStatus.textContent = `Done: ${created} playlist${created === 1 ? "" : "s"} created on your server.`;
  } catch (error) {
    finishStatus.textContent = `Stopped after ${created}: ${error instanceof Error ? error.message : String(error)}`;
    finish.disabled = false;
  }
}

fileInput.addEventListener("change", () => {
  if (fileInput.files?.length) load([...fileInput.files]);
});
drop.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("over");
});
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  if (event.dataTransfer?.files.length) load([...event.dataTransfer.files]);
});
toggleAll.addEventListener("click", () => {
  const all = selected().length !== playlists.length;
  for (const box of list.querySelectorAll("input")) box.checked = all;
  updateSummary();
});

element("demo", HTMLButtonElement).addEventListener("click", async () => {
  const { DEMO_FOLDER, DEMO_PLAYLISTS } = await import("./demo.js");
  showPlaylists(DEMO_PLAYLISTS);
  selectTarget("folder");
  folderSource = folder(DEMO_FOLDER);
  folderInfo.textContent = `Sample folder: ${folderSource.size} songs.`;
  updateSummary();
});

const tabs = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('[role="tab"]')]);
for (const tab of tabs) {
  tab.addEventListener("click", () => selectTarget(/** @type {Target} */ (tab.getAttribute("data-target"))));
  // Tab pattern from WAI-ARIA: arrows, Home and End move the selection along the row
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const at = tabs.indexOf(tab);
    const index =
      event.key === "Home" ? 0
      : event.key === "End" ? tabs.length - 1
      : (at + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs[index].focus();
    tabs[index].click();
  });
}
urlInput.addEventListener("input", checkMixed);

serverForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const credentials = { url: urlInput.value, user: element("user", HTMLInputElement).value, password: element("password", HTMLInputElement).value };
  try {
    if (target === "jellyfin") {
      const client = jellyfin(credentials);
      await client.login();
      await runMatch(client);
    } else {
      const client = subsonic(credentials);
      await client.ping();
      await runMatch(client);
    }
  } catch (error) {
    progress.hidden = true;
    showError(matchError, error instanceof Error ? error.message : String(error));
  }
});

folderInput.addEventListener("change", () => {
  const paths = [...(folderInput.files ?? [])].map((file) => file.webkitRelativePath.split("/").slice(1).join("/"));
  folderSource = folder(paths);
  folderInfo.textContent = `${folderSource.size.toLocaleString("en-US")} audio files found.`;
  updateSummary();
});
matchFolder.addEventListener("click", () => {
  if (folderSource) runMatch(folderSource);
});
element("downloadCsv", HTMLButtonElement).addEventListener("click", () => {
  download("spotify-playlists.csv", new Blob([playlistsCsv(selected())], { type: "text/csv" }));
});
includeMaybe.addEventListener("change", renderResults);
finish.addEventListener("click", finishTransfer);
element("downloadMissing", HTMLButtonElement).addEventListener("click", () => {
  download("songlift-missing.csv", new Blob([missingCsv(matched)], { type: "text/csv" }));
});
