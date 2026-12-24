// One tile for each thing: a touch switches it, holding it (or the dots) opens everything it can do.
import { domain, isOn, level, nameOf } from "./model.js";
import { icon } from "./icons.js";
import { el, round, run, S } from "./ui.js";
import { openThing } from "./thing.js";

const ICONS = { light: "light", switch: "plug", fan: "fan", climate: "climate", cover: "cover", media_player: "speaker", lock: "lock", vacuum: "vacuum", camera: "camera", remote: "tv" };
export function iconOf(e) {
  const d = domain(e.id), n = nameOf(e);
  if (d === "lock") return e.state === "locked" ? "lock" : "unlock";
  if (/\btv\b|projector|television/i.test(n)) return "tv";
  if (d === "switch" && /lamp|light/i.test(n)) return "light";
  if (d === "switch" && /fan/i.test(n)) return "fan";
  return ICONS[d] || "power";
}
const word = (s) => s[0].toUpperCase() + s.slice(1).replace(/_/g, " ");
export function stateText(e) {
  const d = domain(e.id), on = isOn(e);
  if (e.state === "unavailable") return "Not responding";
  if (d === "light") return on ? (e.attr.brightness != null ? `${Math.max(1, Math.round(level(e) * 100))}%` : "On") : "Off";
  if (d === "fan") return on ? (e.attr.percentage != null ? `${e.attr.percentage}%` : "On") : "Off";
  if (d === "climate") return on ? (e.attr.temperature != null ? `${word(e.state).replace("Heat cool", "Auto")} to ${e.attr.temperature}°` : "On") : "Off";
  if (d === "media_player") return e.state === "playing" ? e.attr.media_title || "Playing" : e.state === "paused" ? "Paused" : e.state === "off" ? "Off" : "Quiet";
  if (d === "vacuum") { const b = S.hub.states.get(S.hub.home.sibling(e.id, "battery"))?.state ?? e.attr.battery_level; return [e.state === "error" ? "Needs help" : word(e.state), b != null && `${Math.round(b)}%`].filter(Boolean).join(", "); }
  if (d === "camera") return "Live";
  if (["cover", "lock"].includes(d)) return word(e.state);
  return on ? "On" : "Off";
}

/** What a touch does, or null when there's nothing simple to do. */
function action(e) {
  const { hub } = S, d = domain(e.id), f = e.attr.supported_features || 0, call = (service) => () => hub.call(d, service, {}, e.id);
  if (e.state === "unavailable") return null;
  if (["light", "switch", "fan", "climate"].includes(d)) return () => hub.turn(!isOn(e), [e.id]);
  if (d === "cover") return call(e.state === "closed" ? "open_cover" : "close_cover");
  if (d === "lock") return e.state === "locked" ? null : call("lock"); // unlocking is never one touch
  if (d === "vacuum") return e.state === "cleaning" ? call(f & 4 ? "pause" : "return_to_base") : call("start");
  if (d === "media_player" && ["playing", "paused"].includes(e.state)) return call("media_play_pause");
  return null;
}

let held = false;
export function tile(e, room) {
  const on = isOn(e), d = domain(e.id), go = action(e), lit = on && d === "light", open = () => openThing(e.id);
  let timer, from;
  const drop = () => clearTimeout(timer);
  return el("div", { class: `tile${on ? " on" : ""}${e.state === "unavailable" ? " gone" : ""}`, "data-k": `tile:${e.id}`, "data-of": d, style: lit ? { "--lamp": `rgb(${e.attr.rgb_color || [255, 214, 140]})`, "--at": `${Math.round(level(e) * 100)}%` } : {} },
    el("button", {
      type: "button", class: "tap", "data-key": `tile:${e.id}`, "aria-label": [nameOf(e), room].filter(Boolean).join(", "), "aria-pressed": go ? String(on) : null,
      onpointerdown: (ev) => { held = false; from = [ev.clientX, ev.clientY]; const n = ev.currentTarget; timer = setTimeout(() => { held = true; navigator.vibrate?.(12); n.blur(); open(); }, 480); },
      onpointermove: (ev) => { if (from && Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) > 10) drop(); },
      onpointerup: drop, onpointercancel: drop, onpointerleave: drop, oncontextmenu: (ev) => ev.preventDefault(),
      onclick: () => { drop(); if (held) { held = false; return; } go ? run(go) : open(); },
    }),
    el("span", { class: "disc" }, icon(iconOf(e))),
    el("span", { class: "says" }, room && el("small", {}, room), el("b", {}, nameOf(e)), el("span", {}, stateText(e))),
    round("more", `More about ${nameOf(e)}`, open, { class: "dots", "data-key": `more:${e.id}` }));
}
