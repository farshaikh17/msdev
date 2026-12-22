// What the screen knows about the home, worked out from Home Assistant's lists. No drawing, no network.

export const KINDS = ["light", "switch", "fan", "climate", "cover", "media_player", "lock", "vacuum", "camera", "remote"];
const SENSES = ["temperature", "humidity"];
const OPENINGS = ["door", "window", "garage_door", "opening"];
const DANGERS = { smoke: "Smoke", gas: "Gas", carbon_monoxide: "Carbon monoxide", moisture: "Water leak" };
const LAMP = [255, 217, 138];

export const domain = (id) => id.split(".")[0];
export const nameOf = (e) => e.attr.friendly_name || e.id;

export function isOn(e) {
  if (!e) return false;
  const s = e.state;
  if (["unavailable", "unknown", "off", "closed", "idle", "standby", "paused", "docked", "locked"].includes(s)) return false;
  const d = domain(e.id);
  if (d === "camera" || d === "remote") return false;
  return d === "cover" ? s === "open" || s === "opening" : true;
}

const modes = (e) => e.attr.supported_color_modes || [];
export const canDim = (e) => domain(e.id) === "light" && modes(e).some((m) => m !== "onoff");
export const canWarm = (e) => modes(e).includes("color_temp");
export const canColour = (e) => modes(e).some((m) => ["hs", "rgb", "xy", "rgbw", "rgbww"].includes(m));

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

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One short line about a room: "2 lights, fan, AC 24°". */
export function summary(devices) {
  const on = devices.filter(isOn);
  const of = (d) => on.filter((e) => domain(e.id) === d);
  const parts = [];
  if (of("light").length) parts.push(count(of("light").length, "light"));
  if (of("fan").length) parts.push(of("fan").length === 1 ? "fan" : count(of("fan").length, "fan"));
  for (const e of of("climate")) parts.push(e.attr.temperature == null ? "AC" : `AC ${Math.round(e.attr.temperature)}°`);
  if (of("media_player").some((e) => e.state === "playing")) parts.push("music");
  if (of("cover").length) parts.push("curtains open");
  if (of("lock").length) parts.push("unlocked");
  if (of("vacuum").length) parts.push("vacuum running");
  if (of("switch").length) parts.push(count(of("switch").length, "switch", "switches"));
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "All off";
}

/**
 * Rooms, speakers and scenes from Home Assistant's areas, devices and entities, plus the devices
 * that only a speaker controls (`buttons`). Things marked hidden, or that are a device's own
 * settings, are left out.
 */
export function buildHome({ areas, devices, entities, states, google, buttons = [] }) {
  const deviceById = new Map(devices.map((d) => [d.id, d]));
  const listed = new Map(entities.map((e) => [e.ei, e]));
  const spoken = new Map(buttons.map((b) => [b.id, b]));
  const make = (id, name) => ({ id, name, devices: [], senses: [] });
  const rooms = new Map(areas.map((a) => [a.area_id, make(a.area_id, a.name)]));
  const loose = make("_none", "Not in a room");
  const shown = (id) => { const e = listed.get(id); return !(e && (e.hb || e.ec != null)); };
  const areaOf = (id) => { const e = listed.get(id); return spoken.get(id)?.room || (e && (e.ai || deviceById.get(e.di)?.area_id)); };
  for (const [id, e] of states) {
    if (!shown(id)) continue;
    const d = domain(id), kind = e.attr?.device_class;
    if (d === "remote" && listed.get(id)?.pl !== "androidtv_remote") continue; // only a TV's remote has arrows
    if (KINDS.includes(d)) (rooms.get(areaOf(id)) || loose).devices.push(id);
    else if ((d === "sensor" && SENSES.includes(kind)) || (d === "binary_sensor" && ["motion", "occupancy", ...OPENINGS].includes(kind))) rooms.get(areaOf(id))?.senses.push(id);
  }
  const order = (a, b) => KINDS.indexOf(domain(a)) - KINDS.indexOf(domain(b)) || a.localeCompare(b);
  const all = [...rooms.values(), loose];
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
  if (google) speakers.push({ kind: "google", device: "google", name: "Google", say: google.say ? "google" : null });

  const ids = [...states.keys()];
  return {
    rooms: all.filter((r) => r.devices.length || r.senses.length),
    allRooms: areas.map((a) => ({ id: a.area_id, name: a.name })),
    speakers,
    scenes: ids.filter((id) => (domain(id) === "scene" && shown(id)) || /^script\.hs_(?!voice)/.test(id)),
    routines: ids.filter((id) => domain(id) === "automation" && /^hs_(?!voice|alarm)/.test(states.get(id).attr.id)),
    lists: ids.filter((id) => domain(id) === "todo" && shown(id)),
    calendars: ids.filter((id) => domain(id) === "calendar" && shown(id)),
    weather: ids.find((id) => domain(id) === "weather") || null,
    // A plug's power meter or a vacuum's battery: another part of the same device.
    sibling: (id, kind) => { const di = listed.get(id)?.di; return di ? entities.find((e) => e.di === di && domain(e.ei) === "sensor" && states.get(e.ei)?.attr.device_class === kind && !["unavailable", "unknown", ""].includes(states.get(e.ei).state))?.ei : undefined; },
    cameraOf: (id) => { const di = listed.get(id)?.di; return di ? entities.find((e) => e.di === di && domain(e.ei) === "camera")?.ei : undefined; },
  };
}

/** How a room feels: "26°, 48% humidity, movement". */
export function senses(list) {
  const pick = (k) => list.filter((e) => e.attr.device_class === k && !["unavailable", "unknown"].includes(e.state));
  const mean = (l) => l.reduce((n, e) => n + Number(e.state), 0) / l.length;
  const parts = [];
  if (pick("temperature").length) parts.push(`${Math.round(mean(pick("temperature")))}°`);
  if (pick("humidity").length) parts.push(`${Math.round(mean(pick("humidity")))}% humidity`);
  for (const e of list) if (OPENINGS.includes(e.attr.device_class) && e.state === "on") parts.push(`${nameOf(e)} open`);
  if ([...pick("motion"), ...pick("occupancy")].some((e) => e.state === "on")) parts.push("someone's there");
  return parts.join(", ");
}

/** What needs attention, most serious first. */
export function alerts(states) {
  const urgent = [], notes = [];
  for (const e of states.values()) {
    const d = domain(e.id), kind = e.attr.device_class;
    if (d === "binary_sensor" && e.state === "on") {
      if (DANGERS[kind]) urgent.push({ urgent: true, text: `${DANGERS[kind]}: ${nameOf(e)}` });
      else if (OPENINGS.includes(kind)) notes.push({ text: `${nameOf(e)} is open` });
    } else if (d === "lock" && ["unlocked", "open", "jammed"].includes(e.state)) notes.push({ text: `${nameOf(e)} is ${e.state === "jammed" ? "jammed" : "unlocked"}` });
    else if (d === "sensor" && kind === "battery" && e.state !== "" && Number(e.state) < 15) notes.push({ text: `${nameOf(e).replace(/ battery( level)?$/i, "")} battery ${Math.round(e.state)}%` });
  }
  return [...urgent, ...notes];
}

/** Apply one of Home Assistant's compact state updates. Returns the ids of things that changed after we first saw them. */
export function applyStates(states, ev) {
  for (const [id, v] of Object.entries(ev.a || {})) states.set(id, { id, state: v.s, attr: v.a || {} });
  const changed = [];
  for (const [id, diff] of Object.entries(ev.c || {})) {
    const e = states.get(id);
    if (!e) continue;
    const attr = { ...e.attr, ...(diff["+"]?.a || {}) };
    for (const k of diff["-"]?.a || []) delete attr[k];
    const state = diff["+"]?.s ?? e.state;
    if (state !== e.state) changed.push(id);
    states.set(id, { id, state, attr });
  }
  for (const id of ev.r || []) states.delete(id);
  return changed;
}

// ---------- the floor plan ----------

export const COLS = 12;
const ROWS = 8;
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where each room sits on a 12-wide grid: as arranged by hand, or neatly packed if it never was. */
export function layout(rooms, saved) {
  const out = {};
  let rows = ROWS;
  if (!saved || !Object.keys(saved).length) {
    const lines = [];
    let line = null;
    for (const r of rooms) {
      const w = r.devices.length > 3 ? 2 : 1;
      if (!line || line.n + w > 4) lines.push((line = { n: 0, rooms: [] }));
      line.rooms.push([r.id, w]);
      line.n += w;
    }
    // A last row with one small room looks lost: give it a neighbour from the row above.
    const [a, b] = lines.slice(-2);
    if (b && b.n === 1 && a.rooms.length > 1) { const m = a.rooms.pop(); a.n -= m[1]; b.rooms.unshift(m); b.n += m[1]; }
    const h = Math.max(2, Math.floor(ROWS / (lines.length || 1)));
    lines.forEach((l, y) => {
      let x = 0, seen = 0;
      for (const [id, w] of l.rooms) { seen += w; const end = Math.round((seen / l.n) * COLS); out[id] = { x, y: y * h, w: end - x, h }; x = end; }
    });
    rows = Math.max(1, lines.length) * h;
  } else {
    for (const r of rooms) if (saved[r.id]) out[r.id] = { ...saved[r.id] };
    // A room added after arranging goes in the first free spot.
    for (const r of rooms) {
      for (let y = 0; !out[r.id]; y++) for (let x = 0; x <= COLS - 3 && !out[r.id]; x++) {
        const c = { x, y, w: 3, h: 2 };
        if (!Object.values(out).some((o) => overlaps(o, c))) out[r.id] = c;
      }
    }
    rows = Math.max(ROWS, ...Object.values(out).map((c) => c.y + c.h));
  }
  return { cells: out, rows };
}

/** Move or resize one room. Landing squarely on another room swaps the two; anything else that overlaps is refused. */
export function moveRoom(cells, id, to) {
  const c = { w: cells[id].w, h: cells[id].h, ...to };
  if (c.x < 0 || c.y < 0 || c.x + c.w > COLS || c.w < 2 || c.h < 2 || c.y + c.h > 24) return cells;
  const hit = Object.keys(cells).filter((k) => k !== id && overlaps(cells[k], c));
  if (!hit.length) return { ...cells, [id]: c };
  const o = cells[hit[0]], resized = c.w !== cells[id].w || c.h !== cells[id].h;
  const inside = c.x + c.w / 2 > o.x && c.x + c.w / 2 < o.x + o.w && c.y + c.h / 2 > o.y && c.y + c.h / 2 < o.y + o.h;
  return hit.length === 1 && !resized && inside ? { ...cells, [id]: o, [hit[0]]: cells[id] } : cells;
}

// ---------- routines and scenes ----------

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_NAMES = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function daysText(days) {
  if (days.length === 7) return "Every day";
  const is = (l) => l.length === days.length && l.every((d) => days.includes(d));
  if (is(DAYS.slice(0, 5))) return "Weekdays";
  if (is(DAYS.slice(5))) return "Weekends";
  return DAYS.filter((d) => days.includes(d)).map((d) => DAY_NAMES[d]).join(", ");
}

/** The Home Assistant automation for "on these days, at this time, do this". */
export const WHEN = { sunset: "at sunset", sunrise: "at sunrise", leave: "when everyone leaves", arrive: "when someone comes home" };
export function routine({ when, time, days, what, actions }) {
  const at = when === "time" ? `at ${time}` : WHEN[when];
  return {
    alias: `${daysText(days)} ${at}: ${what}`,
    description: "Made on the home screen",
    triggers: [when === "time" ? { trigger: "time", at: `${time}:00` } : when === "leave" ? { trigger: "numeric_state", entity_id: "zone.home", below: 1, for: { minutes: 5 } } : when === "arrive" ? { trigger: "numeric_state", entity_id: "zone.home", above: 0 } : { trigger: "sun", event: when }],
    conditions: days.length === 7 ? [] : [{ condition: "time", weekday: DAYS.filter((d) => days.includes(d)) }],
    actions,
    mode: "single",
  };
}

/** Home Assistant steps that make a speaker do or say something. */
export const commandStep = (s, text) => s.kind === "alexa"
  ? { action: "alexa_devices.send_text_command", data: { device_id: s.device, text_command: text } }
  : { action: "google_assistant_sdk.send_text_command", data: { command: text } };
export const sayStep = (s, text) => s.say === "google"
  ? { action: "notify.google_assistant_sdk", data: { message: text } }
  : { action: "notify.send_message", target: { entity_id: s.say }, data: { message: text } };

/** Steps that switch things on or off, whether Home Assistant or a speaker controls them. */
export function turnSteps(on, ids, buttons, speakers) {
  const spoken = new Map(buttons.map((b) => [b.id, b]));
  const own = ids.filter((id) => !spoken.has(id));
  const steps = own.length ? [{ action: `homeassistant.turn_${on ? "on" : "off"}`, target: { entity_id: own } }] : [];
  for (const id of ids) {
    const b = spoken.get(id), s = b && speakers.find((x) => x.device === b.speaker);
    if (s) steps.push(commandStep(s, on ? b.on : b.off));
  }
  return steps;
}

/** Steps that put lights, fans, AC and curtains back to how they are right now. Plugs are left out on purpose. */
export function snapshot(list, buttons, speakers) {
  const keep = { light: ["brightness"], fan: ["percentage"], climate: ["temperature"], cover: ["current_position"] };
  const spoken = new Set(buttons.map((b) => b.id));
  const entities = {}, on = [], off = [];
  for (const e of list) {
    const d = domain(e.id);
    if (!keep[d] || ["unavailable", "unknown"].includes(e.state)) continue;
    if (spoken.has(e.id)) { (isOn(e) ? on : off).push(e.id); continue; }
    const v = { state: e.state };
    if (isOn(e)) {
      for (const k of keep[d]) if (e.attr[k] != null) v[k] = e.attr[k];
      if (d === "light" && e.attr.color_mode === "color_temp" && e.attr.color_temp_kelvin) v.color_temp_kelvin = e.attr.color_temp_kelvin;
      else if (d === "light" && e.attr.color_mode !== "brightness" && e.attr.rgb_color) v.rgb_color = e.attr.rgb_color;
    }
    entities[e.id] = v;
  }
  return [...(Object.keys(entities).length ? [{ action: "scene.apply", data: { entities } }] : []), ...turnSteps(true, on, buttons, speakers), ...turnSteps(false, off, buttons, speakers)];
}

// ---------- alarms ----------

const dayId = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const WEEKDAY = (d) => DAYS[(d.getDay() + 6) % 7];
const RINGS = 10 * 60000;

/** Should this alarm be ringing? For ten minutes after its time, unless someone stopped it today. */
export function alarmDue(a, now) {
  if (!a.on || a.done === dayId(now)) return false;
  const [h, m] = a.time.split(":").map(Number), at = new Date(now);
  at.setHours(h, m, 0, 0);
  return now >= at && now - at < RINGS && (a.days.length ? a.days.includes(WEEKDAY(now)) : a.date === dayId(now));
}
/** The next alarm to ring, with its time. */
export function nextAlarm(alarms, now) {
  let best = null;
  for (const a of alarms) for (let i = 0; a.on && i < 8; i++) {
    const at = new Date(now), [h, m] = a.time.split(":").map(Number);
    at.setDate(at.getDate() + i); at.setHours(h, m, 0, 0);
    if (at <= now || !(a.days.length ? a.days.includes(WEEKDAY(at)) : a.date === dayId(at))) continue;
    if (!best || at < best.at) best = { alarm: a, at };
    break;
  }
  return best;
}
export const alarmDone = (alarms, id, now) => alarms.flatMap((a) => (a.id !== id ? [a] : a.days.length ? [{ ...a, done: dayId(now) }] : []));

/** What Home Assistant itself does when an alarm rings, so it happens with every screen off. */
export const alarmRoutine = (a, actions) => ({ ...routine({ when: "time", time: a.time, days: a.days.length ? a.days : [...DAYS], what: a.label, actions }), alias: `Alarm ${a.time}`,
  ...(a.date ? { conditions: [{ condition: "template", value_template: `{{ now().strftime('%Y-%m-%d') == '${a.date}' }}` }] } : {}) });

// ---------- both speakers for every voice ----------

/** Scripts and a sentence rule in Home Assistant, so a voice helper that only knows Home Assistant can use Alexa and Google too. */
export function voiceLinks(speakers) {
  const alexa = speakers.find((s) => s.kind === "alexa"), google = speakers.find((s) => s.kind === "google"), says = speakers.filter((s) => s.say), scripts = {}, triggers = [], choose = [];
  const link = (id, s, name) => {
    scripts[`hs_voice_${id}`] = { alias: `Ask ${name}`, description: `Sends a command to ${name}. Use it for anything the home itself can't do${id === "alexa" ? ", such as playing music, calling someone, or controlling something only Alexa knows" : ""}. Say it the way a person would say it to ${name}.`, fields: { command: { description: "What to say", required: true, example: "play some jazz", selector: { text: {} } } }, sequence: [commandStep(s, "{{ command }}")], mode: "queued" };
    triggers.push({ trigger: "conversation", id, command: [`(ask|tell) ${name} [to] {words}`, `${name} {words}`] });
    choose.push({ conditions: [{ condition: "trigger", id }], sequence: [commandStep(s, "{{ trigger.slots.words }}"), { set_conversation_response: `Asked ${name}` }] });
  };
  if (alexa) { link("alexa", alexa, "Alexa"); triggers.push({ trigger: "conversation", id: "play", command: ["play {words}"] }); choose.push({ conditions: [{ condition: "trigger", id: "play" }], sequence: [commandStep(alexa, "play {{ trigger.slots.words }}"), { set_conversation_response: "Playing on Alexa" }] }); }
  if (google) link("google", google, "Google");
  if (says.length) {
    scripts.hs_voice_everyone = { alias: "Tell everyone", description: "Says a message out loud on every speaker in the home.", fields: { message: { description: "The message", required: true, example: "Dinner is ready", selector: { text: {} } } }, sequence: says.map((s) => sayStep(s, "{{ message }}")), mode: "queued" };
    triggers.push({ trigger: "conversation", id: "everyone", command: ["(tell everyone|announce) {words}"] });
    choose.push({ conditions: [{ condition: "trigger", id: "everyone" }], sequence: [...says.map((s) => sayStep(s, "{{ trigger.slots.words }}")), { set_conversation_response: "Told everyone" }] });
  }
  return { scripts, automation: { alias: "Home screen: both speakers by voice", description: "Made on the home screen", triggers, conditions: [], actions: [{ choose }], mode: "queued" } };
}

/** "9:05" or "1:02:09" left on a timer. */
export function left(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), p = (n) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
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
