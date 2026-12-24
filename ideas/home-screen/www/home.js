// The first page: what matters now on the left, and everything you'd reach for on the right.
import { alerts, domain, isOn, left, nameOf, nextAlarm, senses } from "./model.js";
import { icon } from "./icons.js";
import { button, el, page, round, run, S, sky, time, toast } from "./ui.js";
import { tile } from "./tiles.js";
import { openMoment } from "./moments.js";
import { people } from "./words.js";
import { stopTimer } from "./today.js";

const ent = (id) => S.hub.states.get(id);
export const SKIES = { "clear-night": "clearnight", sunny: "sun", partlycloudy: "partly", cloudy: "cloud", rainy: "rain", pouring: "rain", lightning: "storm", "lightning-rainy": "storm", snowy: "snow", "snowy-rainy": "snow", hail: "snow", fog: "fog", windy: "wind", "windy-variant": "wind" };
export const status = () => (S.hub.sample ? "Sample home" : !S.hub.online ? "Reconnecting" : null);
export const playing = () => [...S.hub.states.values()].find((e) => domain(e.id) === "media_player" && e.state === "playing" && e.attr.media_title);
export const soonest = () => S.hub.events.find((e) => !e.allDay && new Date(e.start) - Date.now() < 12 * 36e5);
export function eventTime(e) {
  const at = new Date(e.start), now = new Date(), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
  return at < now ? "Now" : `${days === 1 ? "Tomorrow, " : days > 1 ? `${at.toLocaleDateString([], { weekday: "long" })}, ` : ""}${time(at, true)}`;
}

/** Cards for this moment only: warnings, timers, music, weather, what's next, notes. */
function now() {
  const { hub } = S, w = hub.home.weather && ent(hub.home.weather), day = hub.forecast[0], song = playing(), next = soonest(), note = hub.shared.notes[0], wake = nextAlarm(hub.shared.alarms, new Date(hub.now()));
  const line = (name, title, sub, go, key, cls = "") => el(go ? "button" : "div", { class: `card line ${cls}`, "data-key": `now:${key}`, type: go ? "button" : null, onclick: go }, icon(name), el("span", {}, el("b", {}, title), sub && el("small", {}, sub)));
  return el("div", { class: "now" },
    alerts(hub.states).slice(0, 2).map((a, i) => line("warn", a.text, null, () => S.go("house"), `warn${i}`, a.urgent ? "urgent" : "warn")),
    hub.shared.timers.filter((t) => !t.text).slice(0, 2).map((t) => el("div", { class: "card line timer", "data-k": `timer:${t.id}` }, icon("timer"), el("span", {}, el("b", { "data-left": t.end }, left(t.end - hub.now())), el("small", {}, t.label)), round("x", `Stop ${t.label}`, () => stopTimer(t.id)))),
    song && el("div", { class: "card song", "data-k": "song" }, el("div", { class: "sleeve" }, song.attr.entity_picture ? el("img", { src: song.attr.entity_picture, alt: "", onerror: (ev) => ev.target.remove() }) : icon("speaker")),
      el("span", {}, el("b", {}, song.attr.media_title), el("small", {}, song.attr.media_artist || nameOf(song))),
      el("div", { class: "keys" }, round("pause", "Pause", () => run(() => hub.call("media_player", "media_pause", {}, song.id))), round("next", "Next", () => run(() => hub.call("media_player", "media_next_track", {}, song.id))))),
    w?.attr.temperature != null && el("button", { type: "button", class: "card weather", "data-key": "now:weather", onclick: () => S.go("today") }, icon(SKIES[w.state] || "cloud"), el("strong", {}, `${Math.round(w.attr.temperature)}°`),
      el("span", {}, el("b", {}, sky(w.state)), day && el("small", {}, [`${Math.round(day.high)}°${day.low != null ? ` / ${Math.round(day.low)}°` : ""}`, day.rain >= 20 && `${day.rain}% rain`].filter(Boolean).join(", ")))),
    next && line("today", next.name, eventTime(next), () => S.go("today"), "next"),
    wake && wake.at - hub.now() < 14 * 36e5 && line("clock", time(wake.at), wake.label || "Alarm", () => S.go("today"), "alarm"),
    note && line("note", note.text, note.from && `From ${note.from}`, () => S.go("today"), "note"));
}

const COUNT = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Round-ended summaries along the top. Each opens the list behind it. */
function chips() {
  const all = devices().map(([e]) => e), of = (...d) => all.filter((e) => d.includes(domain(e.id))), lit = of("light").filter(isOn), air = of("climate", "fan"), locks = of("lock"), who = people(S.hub).filter((p) => p.home);
  const cool = air.find((e) => domain(e.id) === "climate" && isOn(e)), feel = S.hub.home.rooms.map((r) => senses(r.senses.map(ent).filter(Boolean))).find(Boolean);
  const chip = (name, text, go, on) => el("button", { type: "button", class: `chip${on ? " on" : ""}`, "data-key": `chip:${name}`, onclick: go }, icon(name), text);
  return el("div", { class: "chips" },
    of("light").length > 0 && chip("light", lit.length ? COUNT(lit.length, "light") + " on" : "Lights off", () => openKind("light"), lit.length > 0),
    air.length > 0 && chip("thermo", cool?.attr.temperature != null ? `AC ${cool.attr.temperature}°` : feel ? feel.split(",")[0] : air.some(isOn) ? "Fan on" : "Fans off", () => openKind("air"), air.some(isOn)),
    locks.length > 0 && chip("lock", locks.every((e) => e.state === "locked") ? "Locked" : "Unlocked", () => openKind("doors"), locks.some((e) => e.state !== "locked")),
    who.length > 0 && chip("people", who.length === 1 ? `${who[0].name} is home` : `${who.length} home`, () => S.go("house")));
}

/** Every thing with the name of its room. */
export const devices = () => S.hub.home.rooms.flatMap((r) => r.devices.map((id) => [ent(id), r.id === "_none" ? "" : r.name])).filter(([e]) => e);
const FIRST = ["light", "vacuum", "switch", "climate", "fan", "cover", "lock", "media_player", "remote", "camera"];
export const FEW = 8;
/** What the first page shows: what someone picked, or a sensible few. */
export function favourites() {
  const all = devices(), mine = S.hub.shared.prefs.favs;
  if (mine?.length) { const l = mine.map((id) => all.find(([e]) => e.id === id)).filter(Boolean); if (l.length) return l; }
  if (all.length <= FEW) return all;
  // What's on comes first when choosing, but the places stay put so nothing jumps under a finger.
  const groups = FIRST.map((d) => all.filter(([e]) => domain(e.id) === d)), picked = [];
  for (let i = 0; picked.length < FEW && i < all.length; i++) for (const g of groups) if (g[i] && picked.length < FEW) picked.push(g[i]);
  return all.filter((x) => picked.includes(x)).sort((a, b) => FIRST.indexOf(domain(a[0].id)) - FIRST.indexOf(domain(b[0].id)));
}

function allOff() {
  // Plugs are left alone: one of them may be the fridge or the Wi-Fi router.
  const on = devices().map(([e]) => e).filter((e) => ["light", "fan", "climate"].includes(domain(e.id)) && isOn(e)).map((e) => e.id);
  if (!on.length) return toast("Everything is already off");
  run(() => S.hub.turn(false, on)).then((ok) => ok && toast(`Turned off ${COUNT(on.length, "thing")}`, () => run(() => S.hub.turn(true, on))));
}
export const runScene = (id) => run(() => S.hub.call(domain(id), "turn_on", {}, id), `${nameOf(ent(id))} is on`);
const sceneIcon = (n) => (/movie|film|cinema|netflix/i.test(n) ? "film" : /morning|wake|sunrise/i.test(n) ? "sun" : /night|sleep|bed/i.test(n) ? "moon" : /read|study|work/i.test(n) ? "light" : "spark");

export function homeLeaf() {
  const { hub } = S, list = favourites(), more = devices().length > list.length, scene = (name, text, go, key = text) => el("button", { type: "button", class: "scene", "data-key": key, onclick: go }, icon(name), text);
  if (!hub.online) return el("div", { class: "empty" }, el("h2", {}, "Connecting to your home"));
  return el("div", { class: "front" }, now(),
    el("div", { class: "reach" }, list.length > 0 && chips(),
      list.length ? el("div", { class: "tiles" }, list.map(([e, room]) => tile(e, room)), more && el("button", { type: "button", class: "tile every", "data-key": "See everything", onclick: () => openKind("all") }, el("span", { class: "disc" }, icon("rooms")), el("span", { class: "says" }, el("b", {}, "Everything"), el("span", {}, COUNT(devices().length, "thing")))))
        : el("div", { class: "card empty" }, el("h2", {}, "Let's bring in your things"), el("p", {}, "If your plugs, lights or vacuum are in the Smart Life app, they can all come across in about a minute."), el("div", { class: "pick" }, button("Bring them from Smart Life", () => S.go("smartlife"), { class: "go" }), button("Something else", () => S.go("connect")))),
      list.length > 0 && el("div", { class: "scenes" }, scene("leave", "Leaving", () => openMoment("leave")), scene("moon", "Good night", () => openMoment("night")),
        hub.home.scenes.filter((id) => !/^good ?night$/i.test(nameOf(ent(id)))).map((id) => scene(sceneIcon(nameOf(ent(id))), nameOf(ent(id)), () => runScene(id), id)), scene("power", "All off", allOff))));
}

// ---------- everything of one kind ----------

const LISTS = { all: ["Everything", null], light: ["Lights", ["light"]], air: ["Fans and AC", ["climate", "fan"]], doors: ["Doors", ["lock", "camera", "cover"]] };
let kind = "all";
export const openKind = (k) => { kind = k; S.go("kind"); };
export function kindView() {
  const [title, kinds] = LISTS[kind], list = devices().filter(([e]) => !kinds || kinds.includes(domain(e.id))), on = list.map(([e]) => e).filter((e) => isOn(e) && ["light", "fan", "climate"].includes(domain(e.id)));
  return [page(title, on.length > 0 && kinds && el("div", { class: "pick" }, button(`Turn off ${on.length === 1 ? "it" : `all ${on.length}`}`, () => run(() => S.hub.turn(false, on.map((e) => e.id))), { "data-key": "kindOff" })),
    el("div", { class: "tiles" }, list.map(([e, room]) => tile(e, room))))];
}
