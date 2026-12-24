// One room and everything in it.
import { canColour, canDim, canWarm, domain, isOn, level, nameOf, senses } from "./model.js";
import { cameraPicture, button, choose, el, page, run, S, slider, toggle } from "./ui.js";
import { icon } from "./icons.js";
import { things } from "./plan.js";
import { iconOf } from "./tiles.js";
import { openThing } from "./thing.js";

const MODES = { off: "Off", cool: "Cool", heat: "Heat", heat_cool: "Auto", auto: "Auto", dry: "Dry", fan_only: "Fan" };
const WHITES = [["Warm", 2700], ["Neutral", 4000], ["Cool", 6500]];
const COLOURS = [["Red", [255, 60, 40]], ["Orange", [255, 140, 30]], ["Green", [70, 220, 90]], ["Blue", [60, 110, 255]], ["Purple", [170, 80, 255]], ["Pink", [255, 100, 170]]];
const word = (s) => s[0].toUpperCase() + s.slice(1).replace(/_/g, " ");

let unlocking = null; // unlocking takes a second press

export function deviceRow(e, room, alone) {
  const { hub } = S, d = domain(e.id), on = isOn(e), f = e.attr.supported_features || 0, gone = e.state === "unavailable";
  const call = (service, data, dom = d) => run(() => hub.call(dom, service, data, e.id));
  const act = (text, fn, key = text, props = {}) => button(text, fn, { "data-key": `${e.id}:${key}`, ...props });
  const sw = () => toggle(`${e.id}:switch`, nameOf(e), on, () => run(() => hub.turn(!on, [e.id])));
  let say = gone ? "Not responding" : on ? "On" : "Off";
  const main = [], more = [];
  if (gone) { /* nothing to press */ }
  else if (e.attr.spoken) { say = `${say}, by ${hub.speaker(hub.shared.buttons.find((b) => b.id === e.id)?.speaker)?.name || "a speaker that's missing"}`; main.push(sw()); }
  else if (d === "light") {
    main.push(sw());
    if (on && canDim(e)) { const v = Math.max(1, Math.round(level(e) * 100)); say = `${v}%`; more.push(slider(e.id, "Brightness", v, (n) => call("turn_on", { brightness_pct: n }), 1)); }
    if (on && (canWarm(e) || canColour(e))) more.push(el("div", { class: "swatches" },
      canWarm(e) && WHITES.map(([n, k]) => el("button", { "aria-label": `${n} white`, "data-key": `${e.id}:${n}`, style: { "--c": k < 3000 ? "#ffd08a" : k < 5000 ? "#fff1dc" : "#dfeaff" }, onclick: () => call("turn_on", { color_temp_kelvin: Math.min(e.attr.max_color_temp_kelvin || 6500, Math.max(e.attr.min_color_temp_kelvin || 2000, k)) }) })),
      canColour(e) && COLOURS.map(([n, rgb]) => el("button", { "aria-label": n, "data-key": `${e.id}:${n}`, style: { "--c": `rgb(${rgb})` }, onclick: () => call("turn_on", { rgb_color: rgb }) }))));
  } else if (d === "switch") main.push(sw());
  else if (d === "fan") {
    main.push(sw());
    if (on && f & 1 && e.attr.percentage != null) { say = `${e.attr.percentage}%`; more.push(slider(e.id, "Speed", e.attr.percentage, (n) => call("set_percentage", { percentage: n }))); }
  } else if (d === "climate") {
    const t = e.attr.temperature, modes = (e.attr.hvac_modes || []).filter((m) => m !== "off");
    if (e.attr.current_temperature != null) say = `${on ? MODES[e.state] || "On" : "Off"}, room is ${Math.round(e.attr.current_temperature)}°`;
    if (on && t != null) {
      const step = e.attr.target_temp_step || 1, set = (n) => call("set_temperature", { temperature: Math.min(e.attr.max_temp ?? 30, Math.max(e.attr.min_temp ?? 16, n)) });
      main.push(el("div", { class: "step" }, act("−", () => set(t - step), "less", { "aria-label": "Cooler" }), el("b", {}, `${t}°`), act("+", () => set(t + step), "more", { "aria-label": "Warmer" })));
    }
    main.push(sw());
    if (on && modes.length > 1) more.push(choose(`${nameOf(e)} mode`, modes.map((m) => [m, MODES[m] || word(m)]), e.state, (m) => call("set_hvac_mode", { hvac_mode: m })));
    if (on && e.attr.fan_modes?.length > 1) more.push(choose(`${nameOf(e)} fan`, e.attr.fan_modes.map((m) => [m, `Fan ${m.replace(/_/g, " ").toLowerCase()}`]), e.attr.fan_mode, (m) => call("set_fan_mode", { fan_mode: m })));
  } else if (d === "cover") {
    say = word(e.state);
    main.push(act("Open", () => call("open_cover")), act("Close", () => call("close_cover")));
    if (f & 8) main.push(act("Stop", () => call("stop_cover")));
  } else if (d === "lock") {
    say = word(e.state);
    if (e.state === "locked") main.push(unlocking === e.id
      ? act("Press again to unlock", async () => { unlocking = null; if (await S.guard()) call("unlock"); }, "lock")
      : act("Unlock", () => { unlocking = e.id; S.draw(); setTimeout(() => { if (unlocking === e.id) { unlocking = null; S.draw(); } }, 5000); }, "lock"));
    else main.push(act("Lock", () => call("lock"), "lock"));
  } else if (d === "vacuum") {
    const battery = hub.states.get(hub.home.sibling(e.id, "battery"))?.state ?? e.attr.battery_level, busy = e.state === "cleaning";
    say = [{ error: "Needs help" }[e.state] || word(e.state), battery != null && `battery ${Math.round(battery)}%`].filter(Boolean).join(", ");
    main.push(busy && f & 4 ? act("Pause", () => call("pause"), "clean") : act(e.state === "paused" ? "Carry on" : "Clean", () => call("start"), "clean"), f & 16 && e.state !== "docked" && act("Go home", () => call("return_to_base")), f & 512 && act("Find it", () => call("locate")));
    if (f & 32 && e.attr.fan_speed_list?.length > 1) more.push(choose(`${nameOf(e)} suction`, e.attr.fan_speed_list.map((m) => [m, word(String(m))]), e.attr.fan_speed, (m) => call("set_fan_speed", { fan_speed: m })));
    // Only vacuums that know rooms, and only while there's space for it.
    if (f & 16384 && alone) more.push(el("div", { class: "pick", role: "group", "aria-label": "Clean one room" }, hub.home.allRooms.map((r) => act(`Clean ${r.name.toLowerCase()}`, () => call("clean_area", { cleaning_area_id: [r.id] })))));
  }
  else if (d === "remote") {
    const key = (text, command, label) => act(text, () => call("send_command", { command }), command, label ? { "aria-label": label } : {});
    say = on || e.state === "on" ? "On" : "Off";
    main.push(act(e.state === "on" ? "Turn off" : "Turn on", () => call(e.state === "on" ? "turn_off" : "turn_on"), "power"));
    more.push(el("div", { class: "pad" }, key("▲", "DPAD_UP", "Up"), key("◀", "DPAD_LEFT", "Left"), key("OK", "DPAD_CENTER"), key("▶", "DPAD_RIGHT", "Right"), key("▼", "DPAD_DOWN", "Down")),
      el("div", { class: "pick" }, key("Go back", "BACK"), key("Home", "HOME"), key("Play or pause", "MEDIA_PLAY_PAUSE"), key("Quieter", "VOLUME_DOWN"), key("Louder", "VOLUME_UP"),
        [["YouTube", "https://www.youtube.com"], ["Netflix", "https://www.netflix.com/title"], ["Prime Video", "https://app.primevideo.com"]].map(([n, activity]) => act(n, () => call("turn_on", { activity })))));
  } else if (d === "camera") {
    say = "";
    if (e.attr.access_token) more.push(cameraPicture(e, nameOf(e)));
  } else if (d === "media_player") {
    const live = ["playing", "paused"].includes(e.state);
    say = live && e.attr.media_title ? [e.attr.media_title, e.attr.media_artist].filter(Boolean).join(", ") : { off: "Off", playing: "Playing" }[e.state] || "Quiet";
    if (live) main.push(f & 16 && act("Previous", () => call("media_previous_track"), "prev"), act(e.state === "playing" ? "Pause" : "Play", () => call("media_play_pause"), "play"), f & 32 && act("Next", () => call("media_next_track"), "next"));
    else if (f & 128 && e.state === "off") main.push(act("Turn on", () => call("turn_on"), "on"));
    if (f & 4 && e.attr.volume_level != null) more.push(slider(e.id, "Volume", Math.round(e.attr.volume_level * 100), (n) => call("volume_set", { volume_level: n / 100 })));
    if (f & 2048 && e.attr.source_list?.length) more.push(el("select", { "aria-label": `${nameOf(e)} source`, "data-key": `${e.id}:source`, onchange: (ev) => call("select_source", { source: ev.target.value }) }, e.attr.source_list.map((s) => el("option", { selected: s === e.attr.source }, s))));
  }
  if (!alone && room.id === "_none" && hub.home.allRooms.length) more.push(el("select", { "aria-label": `Put ${nameOf(e)} in a room`, "data-key": `${e.id}:room`, onchange: (ev) => run(() => hub.putInRoom(e.id, ev.target.value), "Moved") }, el("option", {}, "Put in a room"), hub.home.allRooms.map((r) => el("option", { value: r.id }, r.name))));
  const art = d === "media_player" && e.state === "playing" && e.attr.entity_picture;
  return el("li", { class: on ? "on" : "", "data-k": `row:${e.id}`, style: d === "light" && on ? { "--lamp": `rgb(${e.attr.rgb_color || [255, 214, 140]})` } : {} }, !art && el("span", { class: "disc" }, icon(iconOf(e))), art && el("img", { class: "art", alt: "", src: art, onerror: (ev) => ev.target.remove() }), alone ? el("div", { class: "what" }, el("b", {}, say || nameOf(e))) : el("button", { type: "button", class: "what", "data-key": `more:${e.id}`, "aria-label": `More about ${nameOf(e)}`, onclick: () => openThing(e.id) }, el("b", {}, nameOf(e)), say && el("span", {}, say)), main, more);
}

export function roomView(room) {
  const list = things(room), feel = senses(room.senses.map((id) => S.hub.states.get(id)).filter(Boolean));
  return [page(room.name, feel && el("p", { class: "feel" }, feel[0].toUpperCase() + feel.slice(1)), el("ul", { class: "devices" }, list.map((e) => deviceRow(e, room))))];
}
