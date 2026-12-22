// What this home could do by itself, worked out from the things in it, and habits worth taking over. No drawing.
import { canDim, canWarm, domain, nameOf, routine, sayStep, turnSteps } from "./model.js";

const DARK = { condition: "sun", after: "sunset", after_offset: "-00:20:00", before: "sunrise" };
const EMPTY = { trigger: "numeric_state", entity_id: "zone.home", below: 1 };
const EVERY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const WHICH_DAYS = [["all", "Every day"], ["week", "Weekdays"], ["end", "Weekends"]];
const onDays = (v) => (v === "week" ? EVERY.slice(0, 5) : v === "end" ? EVERY.slice(5) : [...EVERY]);
const dayRule = (v) => (v === "all" ? [] : [{ condition: "time", weekday: onDays(v) }]);
const earlier = (time, min) => { const [h, m] = time.split(":").map(Number), t = (h * 60 + m - min + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}:00`; };
const tell = (text, keep) => ({ action: "home_screen.notice", data: { text, ...(keep ? { keep: true } : {}) } });

/** Can the home tell who's in? Only once somebody's phone reports it. */
export const knowsWho = (hub) => [...hub.states.values()].some((e) => domain(e.id) === "person" && !["unknown", "unavailable"].includes(e.state));

/**
 * Everything on offer. Each has the thing it's about, a title, what it does, fields to fill in, and `make`, which
 * gives the automation. `needs` says what's missing for it to work.
 */
export function ideas(hub) {
  const { home, states, shared } = hub, out = [], who = knowsWho(hub), notices = hub.sample || hub.info.components.includes("home_screen");
  const add = (key, about, title, does, make, { fields = [], needs } = {}) => {
    const id = `hs_idea_${key}${about ? `_${about.replace(/\W/g, "_")}` : ""}`;
    out.push({ id, about, title, does, fields, needs, make: (v = {}) => {
      const values = Object.fromEntries(fields.map((f) => [f.key, v[f.key] || f.value])), name = about ? nameOf(states.get(about)) : "Home";
      return { alias: `${name}: ${title}`, description: "Made on the home screen", conditions: [], mode: "single", ...make(values) };
    } });
  };
  const time = (key, label, value) => ({ key, label, value, type: "time" }), minutes = (value, label = "Minutes") => ({ key: "min", label, value: String(value), type: "number" });
  const turn = (on, ids) => turnSteps(on, ids, shared.buttons, home.speakers), away = who ? {} : { needs: "people" }, alertable = notices ? {} : { needs: "update" };
  const lights = home.rooms.flatMap((r) => r.devices).filter((id) => domain(id) === "light"), ownLights = lights.filter((id) => !states.get(id)?.attr.spoken);
  const keep = shared.prefs.keep || [];

  for (const r of home.rooms) for (const id of r.devices) {
    const e = states.get(id), d = domain(id), spoken = e?.attr.spoken;
    if (!e) continue;
    if (d === "light") {
      add("evening", id, "On at sunset", "Comes on when it gets dark and goes off at the time you choose.", (v) => ({
        triggers: [{ trigger: "sun", event: "sunset", id: "on" }, { trigger: "time", at: `${v.off}:00`, id: "off" }],
        actions: [{ choose: [{ conditions: [{ condition: "trigger", id: "on" }], sequence: turn(true, [id]) }], default: turn(false, [id]) }] }), { fields: [time("off", "Off at", "23:00")] });
      if (canDim(e) && !spoken) {
        add("wake", id, "Wakes you slowly", "Brightens little by little for fifteen minutes, and is at its brightest at the time you choose.", (v) => ({
          triggers: [{ trigger: "time", at: earlier(v.at, 15) }], conditions: dayRule(v.days),
          actions: [{ repeat: { count: 15, sequence: [
            // Turned off by hand on the way: leave it off.
            { if: [{ condition: "template", value_template: `{{ repeat.index > 1 and is_state('${id}', 'off') }}` }], then: [{ stop: "Turned off" }] },
            { action: "light.turn_on", target: { entity_id: id }, data: { brightness_pct: "{{ [repeat.index * 7, 100] | min }}", ...(canWarm(e) ? { color_temp_kelvin: 2700 } : {}) } }, { delay: { minutes: 1 } }] } }] }),
        { fields: [time("at", "Fully on at", "06:30"), { key: "days", label: "Days", value: "week", options: WHICH_DAYS }] });
        add("soft", id, "Softer at night", "When someone turns it on late, it comes on dim and warm instead of glaring.", (v) => ({
          triggers: [{ trigger: "state", entity_id: id, from: "off", to: "on" }], conditions: [{ condition: "time", after: `${v.from}:00`, before: "05:00:00" }],
          actions: [{ action: "light.turn_on", target: { entity_id: id }, data: { brightness_pct: 30, ...(canWarm(e) ? { color_temp_kelvin: 2700 } : {}) } }] }), { fields: [time("from", "After", "22:00")] });
      }
    }
    if (d === "switch" && !keep.includes(id)) {
      if (!spoken) add("auto", id, "Turns itself off", "For a geyser, iron, kettle or charger. Goes off when it has been on this long.", (v) => ({
        triggers: [{ trigger: "state", entity_id: id, to: "on", for: { minutes: Number(v.min) } }], actions: turn(false, [id]) }), { fields: [minutes(/charg/i.test(nameOf(e)) ? 120 : 30)] });
      add("night", id, "Off at night", "Off while you sleep and on again in the morning.", (v) => ({
        triggers: [{ trigger: "time", at: `${v.off}:00`, id: "off" }, { trigger: "time", at: `${v.on}:00`, id: "on" }],
        actions: [{ choose: [{ conditions: [{ condition: "trigger", id: "on" }], sequence: turn(true, [id]) }], default: turn(false, [id]) }] }), { fields: [time("off", "Off at", "23:30"), time("on", "On at", "06:00")] });
      add("leave", id, "Off when everyone leaves", "Goes off five minutes after the last person goes out.", () => ({ triggers: [{ ...EMPTY, for: { minutes: 5 } }], actions: turn(false, [id]) }), away);
      if (!spoken) add("forgot", id, "Tells you if it's left on", "A message on your phones and screens.", (v) => ({ triggers: [{ trigger: "state", entity_id: id, to: "on", for: { minutes: Number(v.min) } }], actions: [tell(`${nameOf(e)} has been on for ${v.min} minutes`)] }), { fields: [minutes(120)], ...alertable });
      const power = home.sibling(id, "power");
      if (power) add("done", id, "Tells you when it's finished", "For a washing machine, or anything that stops drawing power when it's done.", () => ({
        triggers: [{ trigger: "numeric_state", entity_id: power, below: 5, for: { minutes: 3 } }], conditions: [{ condition: "state", entity_id: id, state: "on" }], actions: [tell(`${nameOf(e)} has finished`)] }), alertable);
    }
    if (d === "vacuum") {
      const start = { action: "vacuum.start", target: { entity_id: id } }, once = { condition: "template", value_template: "{{ this.attributes.last_triggered is none or this.attributes.last_triggered < today_at() }}" };
      add("clean", id, "Cleans by itself", "Starts at the same time on the days you choose.", (v) => ({ triggers: [{ trigger: "time", at: `${v.at}:00` }], conditions: dayRule(v.days), actions: [start] }), { fields: [time("at", "At", "11:00"), { key: "days", label: "Days", value: "all", options: WHICH_DAYS }] });
      add("away", id, "Cleans while you're out", "Starts ten minutes after everyone leaves, once a day, between 8 am and 8 pm.", () => ({ triggers: [{ ...EMPTY, for: { minutes: 10 } }], conditions: [{ condition: "time", after: "08:00:00", before: "20:00:00" }, once], actions: [start] }), away);
      add("dock", id, "Goes home when you do", "Stops cleaning and returns to its dock when someone comes back.", () => ({ triggers: [{ trigger: "numeric_state", entity_id: "zone.home", above: 0 }], conditions: [{ condition: "state", entity_id: id, state: ["cleaning", "paused"] }], actions: [{ action: "vacuum.return_to_base", target: { entity_id: id } }] }), away);
      add("stuck", id, "Tells you when it's stuck", "A message on your phones and screens, so it isn't found under the sofa at night.", () => ({ triggers: [{ trigger: "state", entity_id: id, to: "error" }, { trigger: "state", entity_id: id, to: "paused", for: { minutes: 20 } }], actions: [tell(`${nameOf(e)} needs help`)] }), alertable);
      add("done", id, "Tells you when it's finished", "A message when it's back on its dock after cleaning.", () => ({ triggers: [{ trigger: "state", entity_id: id, from: ["cleaning", "returning"], to: "docked" }], actions: [tell(`${nameOf(e)} has finished cleaning`)] }), alertable);
      add("bin", id, "Reminds you to empty it", "Leaves a note every Sunday at 10.", () => ({ triggers: [{ trigger: "time", at: "10:00:00" }], conditions: [{ condition: "time", weekday: ["sun"] }], actions: [tell(`Empty the bin and clean the brushes: ${nameOf(e)}`, true)] }), alertable);
    }
  }

  // Sensors. These appear by themselves on the day one is added.
  for (const r of home.rooms) {
    const lit = r.devices.filter((id) => domain(id) === "light"), cooling = r.devices.filter((id) => ["fan", "climate"].includes(domain(id)));
    for (const id of r.senses) {
      const kind = states.get(id)?.attr.device_class;
      if (["motion", "occupancy"].includes(kind) && lit.length) add("follow", id, `${r.name} lights follow you`, "On when someone walks in after dark, off when the room is empty.", (v) => ({
        triggers: [{ trigger: "state", entity_id: id, to: "on", id: "on" }, { trigger: "state", entity_id: id, to: "off", for: { minutes: Number(v.min) }, id: "off" }],
        actions: [{ choose: [{ conditions: [{ condition: "trigger", id: "on" }, DARK], sequence: turn(true, lit) }, { conditions: [{ condition: "trigger", id: "off" }], sequence: turn(false, lit) }] }], mode: "restart" }), { fields: [minutes(5, "Minutes empty")] });
      if (["door", "window", "garage_door", "opening"].includes(kind)) {
        add("open", id, "Tells you if it's left open", "A message on your phones and screens.", (v) => ({ triggers: [{ trigger: "state", entity_id: id, to: "on", for: { minutes: Number(v.min) } }], actions: [tell(`${nameOf(states.get(id))} is open`)] }), { fields: [minutes(10)], ...alertable });
        if (kind === "door" && lit.length) add("enter", id, "Light when it opens", `Turns on the ${r.name.toLowerCase()} lights when it opens after dark.`, () => ({ triggers: [{ trigger: "state", entity_id: id, to: "on" }], conditions: [DARK], actions: turn(true, lit) }));
      }
      if (kind === "temperature" && cooling.length) add("cool", id, `Cools ${r.name.toLowerCase()}`, "Turns on the fan or AC when it gets hotter than this.", (v) => ({ triggers: [{ trigger: "numeric_state", entity_id: id, above: Number(v.deg), for: { minutes: 5 } }], actions: turn(true, cooling.slice(0, 1)) }), { fields: [{ key: "deg", label: "Degrees", value: "30", type: "number" }] });
    }
  }
  const danger = [...states.values()].filter((e) => domain(e.id) === "binary_sensor" && ["smoke", "gas", "carbon_monoxide", "moisture"].includes(e.attr.device_class)).map((e) => e.id);
  if (danger.length) add("danger", null, "Warns your phones of smoke, gas and leaks", "Even when nobody is home.", () => ({ triggers: [{ trigger: "state", entity_id: danger, to: "on" }], actions: [tell("{{ trigger.to_state.name }}: check it now")], mode: "queued" }), alertable);

  if (ownLights.length) add("lived", null, "Looks lived in while you're away", "When nobody's home after dark, lights come and go until 11 pm.", () => ({
    triggers: [{ trigger: "time_pattern", minutes: "/20" }], conditions: [{ condition: "numeric_state", entity_id: "zone.home", below: 1 }, { condition: "sun", after: "sunset" }, { condition: "time", before: "23:20:00" }],
    actions: [{ action: "light.turn_off", target: { entity_id: ownLights } }, { condition: "template", value_template: "{{ now().hour < 23 and range(0, 4) | random > 0 }}" }, { action: "light.turn_on", target: { entity_id: `{{ ${JSON.stringify(ownLights)} | random }}` } }] }), away);
  const mouth = home.speakers.find((s) => s.say);
  if (mouth && home.weather) add("morning", null, "Good morning, out loud", `${mouth.name} greets you with the weather.`, (v) => ({ triggers: [{ trigger: "time", at: `${v.at}:00` }], conditions: dayRule(v.days),
    actions: [sayStep(mouth, `Good morning. It's {{ state_attr('${home.weather}', 'temperature') | round }} degrees and {{ states('${home.weather}') | replace('partlycloudy', 'partly cloudy') | replace('-', ' ') }} outside.`)] }), { fields: [time("at", "At", "07:30"), { key: "days", label: "Days", value: "week", options: WHICH_DAYS }] });
  return out;
}

/** What to buy next, and what it would add here. Only kinds of thing this home doesn't have yet. */
export function worthAdding(hub) {
  const all = [...hub.states.values()], has = (d, ...k) => all.some((e) => domain(e.id) === d && (!k.length || k.includes(e.attr.device_class)));
  return [
    [has("binary_sensor", "motion", "occupancy"), "A motion sensor", "Lights that come on when you walk in and go off by themselves."],
    [has("remote") || has("climate"), "An infrared remote (Broadlink or a Tuya one)", "Turns an ordinary AC, TV or fan with a remote into a smart one."],
    [has("binary_sensor", "door", "opening"), "A door sensor", "Lights the way in, and tells you if the door is left open."],
    [has("sensor", "temperature"), "A temperature sensor", "Turns on the fan or AC when a room gets hot."],
    [has("binary_sensor", "moisture", "smoke", "gas"), "A leak or smoke sensor", "Warns your phone even when you're out."],
    [has("sensor", "power", "energy"), "A plug that measures power", "Shows what things cost to run, and tells you when the washing is done."],
  ].filter(([have]) => !have).map(([, name, gives]) => ({ name, gives }));
}

// ---------- habits ----------

const NEAR = 20, DAYS_NEEDED = 4;

/** Things people do at about the same time on at least four days, from `events` of { id, on, at }. */
export function habits(events, done = []) {
  const groups = new Map(), out = [], day = (d) => d.toLocaleDateString("en-CA"), min = (d) => d.getHours() * 60 + d.getMinutes();
  for (const e of events) { const k = `${e.id}|${e.on}`; groups.set(k, [...(groups.get(k) || []), e]); }
  for (const l of groups.values()) {
    const { id, on } = l[0], key = `hs_habit_${id.replace(/\W/g, "_")}_${on ? "on" : "off"}`;
    // Something switched all day long has no usual time.
    if (done.includes(key) || l.length / new Set(l.map((e) => day(e.at))).size > 3) continue;
    let best = [];
    for (const c of l) { const near = l.filter((e) => Math.abs(min(e.at) - min(c.at)) <= NEAR); if (new Set(near.map((e) => day(e.at))).size > new Set(best.map((e) => day(e.at))).size) best = near; }
    const seen = new Set(best.map((e) => day(e.at))).size;
    if (seen < DAYS_NEEDED) continue;
    const mid = best.map((e) => min(e.at)).sort((a, b) => a - b)[Math.floor(best.length / 2)], at = Math.min(1435, Math.round(mid / 5) * 5), week = best.every((e) => ![0, 6].includes(e.at.getDay())), end = best.every((e) => [0, 6].includes(e.at.getDay()));
    // Four weekdays in a row prove nothing about weekends until a weekend has passed.
    const weekend = events.some((e) => [0, 6].includes(e.at.getDay()));
    out.push({ key, id, on, seen, time: `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`, days: week && weekend ? EVERY.slice(0, 5) : end ? EVERY.slice(5) : [...EVERY] });
  }
  return out.sort((a, b) => b.seen - a.seen).slice(0, 6);
}
export const habitRoutine = (h, hub) => routine({ when: "time", time: h.time, days: h.days, what: `${nameOf(hub.states.get(h.id))} ${h.on ? "on" : "off"}`, actions: turnSteps(h.on, [h.id], hub.shared.buttons, hub.home.speakers) });
