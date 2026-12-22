// What the screen knows about the home, worked out from Home Assistant's lists. No drawing, no network.

export const KINDS = ["light", "switch", "fan", "climate", "cover", "media_player"];
const LAMP = [255, 217, 138];

export const domain = (id) => id.split(".")[0];

export function isOn(e) {
  if (!e) return false;
  const s = e.state;
  if (["unavailable", "unknown", "off", "closed", "idle", "standby", "paused"].includes(s)) return false;
  return domain(e.id) === "cover" ? s === "open" || s === "opening" : true;
}

export const canDim = (e) => domain(e.id) === "light" && (e.attr.supported_color_modes || []).some((m) => m !== "onoff");

/** Brightness 0 to 1 of a light that is on. */
export const level = (e) => (isOn(e) ? (e.attr.brightness == null ? 1 : e.attr.brightness / 255) : 0);

/** The light a room is filled with: null when dark, otherwise its strength and colour. */
export function glow(devices) {
  const lit = devices.filter((e) => domain(e.id) === "light" && isOn(e));
  if (!lit.length) return null;
  const strength = Math.max(...lit.map(level));
  const colours = lit.map((e) => e.attr.rgb_color || LAMP);
  const rgb = [0, 1, 2].map((i) => Math.round(colours.reduce((n, c) => n + c[i], 0) / colours.length));
  // Kept pale, so dark writing on a lit room is always readable.
  return { strength, rgb: rgb.map((c, i) => Math.round(c * 0.55 + [255, 236, 196][i] * 0.45)) };
}

const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One short line about a room: "2 lights, fan, AC 24°". */
export function summary(devices) {
  const on = devices.filter(isOn);
  const of = (d) => on.filter((e) => domain(e.id) === d);
  const parts = [];
  if (of("light").length) parts.push(count(of("light").length, "light"));
  if (of("fan").length) parts.push(of("fan").length === 1 ? "fan" : `${of("fan").length} fans`);
  for (const e of of("climate")) parts.push(e.attr.temperature == null ? "AC" : `AC ${Math.round(e.attr.temperature)}°`);
  if (of("media_player").some((e) => e.state === "playing")) parts.push("music");
  if (of("cover").length) parts.push("curtains open");
  if (of("switch").length) parts.push(count(of("switch").length, "switch").replace("switchs", "switches"));
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "All off";
}

/**
 * Rooms, speakers and scenes from Home Assistant's areas, devices and entities.
 * Things marked hidden, or that are a device's own settings, are left out.
 */
export function buildHome({ areas, devices, entities, states, services }) {
  const deviceById = new Map(devices.map((d) => [d.id, d]));
  const listed = new Map(entities.map((e) => [e.ei, e]));
  const rooms = new Map(areas.map((a) => [a.area_id, { id: a.area_id, name: a.name, devices: [] }]));
  const loose = { id: "_none", name: "Not in a room", devices: [] };
  for (const id of states.keys()) {
    if (!KINDS.includes(domain(id))) continue;
    const e = listed.get(id);
    if (e && (e.hb || e.ec != null)) continue;
    const area = e && (e.ai || deviceById.get(e.di)?.area_id);
    (rooms.get(area) || loose).devices.push(id);
  }
  const order = (a, b) => KINDS.indexOf(domain(a)) - KINDS.indexOf(domain(b)) || a.localeCompare(b);
  const all = [...rooms.values(), loose].filter((r) => r.devices.length);
  for (const r of all) r.devices.sort(order);

  // An Echo is an Alexa device that can speak (a plug sold by Amazon is also an "Alexa device", but can't).
  const speakers = [];
  for (const e of entities) {
    if (e.pl !== "alexa_devices" || domain(e.ei) !== "notify" || !e.di) continue;
    const d = deviceById.get(e.di);
    let s = speakers.find((x) => x.device === e.di);
    if (!s) speakers.push((s = { kind: "alexa", device: e.di, name: d?.name_by_user || d?.name || "Echo", say: null }));
    if (!s.say || e.ei.endsWith("_announce")) s.say = e.ei;
  }
  if (services.google_assistant_sdk?.send_text_command)
    speakers.push({ kind: "google", name: "Google", say: services.notify?.google_assistant_sdk ? "google" : null });

  return {
    rooms: all,
    speakers,
    scenes: [...states.keys()].filter((id) => domain(id) === "scene" && !listed.get(id)?.hb),
    weather: [...states.keys()].find((id) => domain(id) === "weather") || null,
  };
}

/** Apply one of Home Assistant's compact state updates. */
export function applyStates(states, ev) {
  for (const [id, v] of Object.entries(ev.a || {})) states.set(id, { id, state: v.s, attr: v.a || {} });
  for (const [id, diff] of Object.entries(ev.c || {})) {
    const e = states.get(id);
    if (!e) continue;
    const attr = { ...e.attr, ...(diff["+"]?.a || {}) };
    for (const k of diff["-"]?.a || []) delete attr[k];
    states.set(id, { id, state: diff["+"]?.s ?? e.state, attr });
  }
  for (const id of ev.r || []) states.delete(id);
}

/** Which way to move when someone presses an arrow on a remote: the nearest thing in that direction. */
export function nearest(from, boxes, key) {
  const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
  const [fx, fy] = mid(from);
  let best = -1, score = Infinity;
  boxes.forEach((b, i) => {
    const [x, y] = mid(b);
    const [along, across] = { ArrowRight: [x - fx, y - fy], ArrowLeft: [fx - x, y - fy], ArrowDown: [y - fy, x - fx], ArrowUp: [fy - y, x - fx] }[key];
    if (along < 4) return;
    const s = along + Math.abs(across) * 2.5;
    if (s < score) [best, score] = [i, s];
  });
  return best;
}
