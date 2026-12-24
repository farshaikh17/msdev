// A made-up home, to look around without Home Assistant. Behaves like the real connection.
import { buildHome, domain } from "./model.js";
import { Hub } from "./hub.js";

const dim = { supported_color_modes: ["color_temp"] };
const colour = { supported_color_modes: ["color_temp", "hs"] };
const E = (id, name, state, attr = {}) => [id, { id, state, attr: { friendly_name: name, ...attr } }];
const today = (h, m = 0, plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); d.setHours(h, m, 0, 0); return d.toISOString(); };

const ROOMS = {
  living: ["Living room", "light.living_ceiling light.living_lamp switch.projector remote.projector fan.living media_player.living_echo sensor.living_t sensor.living_h vacuum.robot"],
  bed: ["Bedroom", "light.bed_ceiling light.bed_side fan.bed climate.bed cover.bed sensor.bed_t"],
  kitchen: ["Kitchen", "light.kitchen switch.kettle"],
  bath: ["Bathroom", "light.bath switch.geyser"],
  hall: ["Entrance", "light.hall lock.front camera.door binary_sensor.front"],
};
const START = [
  E("light.living_ceiling", "Ceiling light", "on", { ...dim, brightness: 215, rgb_color: [255, 214, 150], color_mode: "color_temp", color_temp_kelvin: 2700 }),
  E("light.living_lamp", "Floor lamp", "on", { ...colour, brightness: 120, rgb_color: [255, 190, 110], color_mode: "hs" }),
  E("fan.living", "Fan", "on", { percentage: 66, supported_features: 1 }),
  E("media_player.living_echo", "Echo Dot", "playing", { volume_level: 0.4, media_title: "Evening ragas", media_artist: "Sitar and tabla", supported_features: 1 + 4 + 16 + 32 + 16384 }),
  E("switch.projector", "Projector plug", "off"),
  E("vacuum.robot", "Robot vacuum", "docked", { supported_features: 4 + 16 + 32 + 512 + 8192 + 16384, fan_speed: "standard", fan_speed_list: ["quiet", "standard", "max"] }), E("sensor.robot_b", "Robot vacuum battery", "96", { device_class: "battery" }),
  E("sensor.geyser_p", "Geyser power", "0", { device_class: "power", unit_of_measurement: "W" }), E("sensor.geyser_e", "Geyser energy", "182", { device_class: "energy", state_class: "total_increasing", unit_of_measurement: "kWh" }), E("sensor.ac_e", "AC energy", "640", { device_class: "energy", state_class: "total_increasing", unit_of_measurement: "kWh" }),
  E("sensor.living_t", "Temperature", "25.4", { device_class: "temperature" }), E("sensor.living_h", "Humidity", "48", { device_class: "humidity" }),
  E("light.bed_ceiling", "Ceiling light", "off", dim), E("light.bed_side", "Bedside lamp", "off", colour),
  E("fan.bed", "Fan", "on", { percentage: 33, supported_features: 1 }),
  E("climate.bed", "AC", "cool", { temperature: 24, current_temperature: 26, min_temp: 16, max_temp: 30, hvac_modes: ["off", "cool", "dry", "fan_only"], fan_mode: "auto", fan_modes: ["auto", "low", "high"] }),
  E("cover.bed", "Curtains", "closed"), E("sensor.bed_t", "Temperature", "26", { device_class: "temperature" }),
  E("light.kitchen", "Counter lights", "on", { ...dim, brightness: 255, rgb_color: [255, 244, 224] }), E("switch.kettle", "Kettle", "off"),
  E("light.bath", "Mirror light", "off", { supported_color_modes: ["onoff"] }), E("switch.geyser", "Geyser", "off"),
  E("light.hall", "Hall light", "off", dim), E("lock.front", "Front door lock", "locked"), E("binary_sensor.front", "Front door", "off", { device_class: "door" }),
  E("scene.movie", "Movie night", "unknown"), E("scene.sleep", "Good night", "unknown"), E("scene.morning", "Good morning", "unknown"),
  E("camera.door", "Door camera", "idle"), E("remote.projector", "Projector", "on"),
  E("person.a", "Asha", "home"), E("person.b", "Dev", "not_home"),
  E("sensor.living_p", "Living room power", "86", { device_class: "power", unit_of_measurement: "W" }), E("sensor.ac_p", "AC power", "940", { device_class: "power", unit_of_measurement: "W" }), E("sensor.fridge_p", "Fridge power", "112", { device_class: "power", unit_of_measurement: "W" }),
  E("sensor.door_b", "Front door sensor", "11", { device_class: "battery" }),
  E("weather.home", "Home", "partlycloudy", { temperature: 23, humidity: 48 }),
  E("todo.shopping", "Shopping list", "3"), E("calendar.family", "Family", "off"),
  E("automation.a", "Every day at sunset: Movie night", "off", { id: "hs_a" }), E("automation.b", "Weekdays at 07:00: Good morning", "on", { id: "hs_b" }),
];

export class SampleHome extends Hub {
  sample = true;
  online = true;
  areas = Object.entries(ROOMS).map(([area_id, [name]]) => ({ area_id, name }));
  entities = [
    ...Object.entries(ROOMS).flatMap(([ai, [, ids]]) => ids.split(" ").map((ei) => ({ ei, ai, di: { "vacuum.robot": "robot", "switch.geyser": "geyser" }[ei] }))),
    { ei: "sensor.robot_b", di: "robot" }, { ei: "sensor.geyser_p", di: "geyser" }, { ei: "sensor.geyser_e", di: "geyser" },
    { ei: "notify.echo_announce", di: "echo", pl: "alexa_devices" }, { ei: "remote.projector", ai: "living", pl: "androidtv_remote" },
  ];

  info = { currency: "INR", components: ["home_screen", "alexa_devices", "google_assistant_sdk"], entries: [{ domain: "alexa_devices", state: "loaded" }, { domain: "google_assistant_sdk", state: "loaded" }, { domain: "tuya", state: "setup_error", title: "Smart Life" }, { domain: "met", state: "loaded" }, { domain: "androidtv_remote", state: "loaded" }], agents: [], ears: null, mouth: null, link: { address: "https://home-link.example.workers.dev", app: true, updates: true, release: "version: 1\nnew: A new look, made for touch.", door: "connected", google: "", alexa: false, hidden: [], shown: ["light", "switch", "fan", "climate", "cover", "scene", "media_player", "vacuum"], never: [], restart: false, ai: true } };
  async setLink(what, c) { const l = this.info.link; this.info.link = what === "door" ? { ...l, address: c.address, door: c.address ? "connected" : "off" } : what === "ai" ? { ...l, ai: c.on } : what === "app" ? { ...l, app: c.on } : { ...l, ...c }; this.onChange(); }
  async restartServer() {}
  async update() {}

  async start() {
    this.shared.notes = [{ id: "1", text: "Plumber comes at four", from: "Asha", at: Date.now() - 36e5 }];
    this.shared.alarms = [{ id: "1", time: "06:30", days: ["mon", "tue", "wed", "thu", "fri"], date: null, label: "Time to wake up", on: true }];
    this.states = new Map(START);
    this.shared.prefs = { price: 8 };
    this.used = new Map([["sensor.ac_e", { today: 5.2, month: 96 }], ["sensor.geyser_e", { today: 1.4, month: 31 }]]);
    this.shared.buttons = [{ id: "light.hs_balcony", name: "String lights", room: "balcony", speaker: "echo", on: "turn on the string lights", off: "turn off the string lights", is: false }];
    this.areas.push({ area_id: "balcony", name: "Balcony" });
    this.items.set("todo.shopping", ["Milk", "Coriander", "Bulbs for the hall"].map((summary, i) => ({ uid: `${i}`, summary, status: "needs_action" })));
    this.events = [{ name: "Water delivery", start: today(new Date().getHours() + 1), end: today(new Date().getHours() + 2) }, { name: "Dinner with family", start: today(20, 0, 1), end: today(22, 0, 1) }, { name: "Electricity bill due", allDay: true, start: today(0, 0, 3), end: today(0, 0, 4) }];
    this.forecast = [["partlycloudy", 27, 13], ["sunny", 28, 12], ["sunny", 28, 13], ["cloudy", 25, 14], ["rainy", 22, 13]].map(([sky, high, low], i) => ({ day: today(12, 0, i), sky, high, low, rain: sky === "rainy" ? 70 : 0 }));
    this.changed();
  }

  changed() {
    this.placeButtons();
    this.home = buildHome({ areas: this.areas, devices: [{ id: "echo", name: "Echo Dot" }], entities: this.entities, states: this.states, buttons: this.shared.buttons, google: { say: true } });
    this.onChange();
  }
  async save(key, value) { this.shared[key] = value; this.changed(); }
  async converse(text) { return { text: "", understood: false }; }
  async look() {}
  async linkVoices() { this.info.entries.push({ domain: "automation", state: "loaded" }); }
  async activity() {
    const ago = (m) => new Date(Date.now() - m * 60000);
    return [[4, "Counter lights", "on"], [17, "Front door", "closed"], [18, "Front door", "opened"], [19, "Asha", "came home"], [42, "AC", "cool"], [95, "Geyser", "off"], [140, "Weekdays at 07:00: Good morning", "ran"]].map(([m, name, what]) => ({ at: ago(m), name, what }));
  }
  /** A lamp switched at about seven every evening, for the Ideas page to notice. */
  async switched() { return [1, 2, 3, 4, 5, 6].flatMap((n) => { const at = new Date(); at.setDate(at.getDate() - n); at.setHours(19, (n * 7) % 15, 0, 0); return [{ id: "light.living_lamp", on: true, at }]; }); }
  async rename(id, name) { const e = this.states.get(id); this.states.set(id, { ...e, attr: { ...e.attr, friendly_name: name } }); this.changed(); }
  async shareWithVoices() {}
  async makeLamp(id) { const e = this.states.get(id), light = id.replace("switch.", "light."); this.states.delete(id); this.states.set(light, { ...e, id: light, attr: { ...e.attr, supported_color_modes: ["onoff"] } }); this.entities = this.entities.map((x) => (x.ei === id ? { ...x, ei: light } : x)); this.changed(); return light; }
  async saveRoutine(id, c) { this.states.set(`automation.${id}`, { id: `automation.${id}`, state: "on", attr: { id, friendly_name: c.alias } }); this.changed(); }
  async removeRoutine(id) { for (const [k, e] of this.states) if (e.attr.id === id) this.states.delete(k); this.changed(); }
  async saveScene(id, c) { this.states.set(`script.${id}`, { id: `script.${id}`, state: "off", attr: { friendly_name: c.alias, steps: c.sequence } }); this.changed(); }
  async removeScene(id) { this.states.delete(`script.${id}`); this.changed(); }
  async addRoom(name) { const area_id = `r${Date.now()}`; this.areas.push({ area_id, name }); this.changed(); return { area_id }; }
  async putInRoom(id, ai) { this.entities = this.entities.filter((e) => e.ei !== id).concat({ ei: id, ai }); this.changed(); }
  async addItem(list, summary) { this.items.set(list, [...this.items.get(list), { uid: `${Date.now()}`, summary, status: "needs_action" }]); this.changed(); }
  async tickItem(list, item, done) { this.items.set(list, this.items.get(list).map((i) => (i.uid === item.uid ? { ...i, status: done ? "completed" : "needs_action" } : i))); this.changed(); }
  async clearDone(list) { this.items.set(list, this.items.get(list).filter((i) => i.status !== "completed")); this.changed(); }
  async startList() {}
  async photos() { return []; }

  async call(dom, service, data = {}, target = [], reply) {
    const set = (id, state, attr = {}) => { const e = this.states.get(id); if (e) this.states.set(id, { ...e, state, attr: { ...e.attr, ...attr } }); };
    if (reply) return { responses: [{ text: "In your real home, Google's answer shows here." }] };
    if (service === "apply") for (const [id, { state, ...attr }] of Object.entries(data.entities)) set(id, state, attr);
    for (const id of [target].flat()) {
      const e = this.states.get(id);
      if (!e) continue;
      const d = domain(id);
      if (d === "script") { for (const s of e.attr.steps) await this.step(s); continue; }
      if (d === "scene") {
        const lit = { "scene.movie": { "light.living_lamp": 50 }, "scene.morning": { "light.kitchen": 255, "light.living_ceiling": 230, "light.bed_ceiling": 160 } }[id] || {};
        for (const l of this.states.keys()) if (domain(l) === "light" && !this.states.get(l).attr.spoken) set(l, lit[l] ? "on" : "off", { brightness: lit[l] ?? null });
        if (id === "scene.movie") set("switch.projector", "on");
        if (id === "scene.sleep") { set("switch.projector", "off"); set("media_player.living_echo", "paused"); set("fan.living", "off"); }
        continue;
      }
      const { brightness_pct, brightness_step_pct: more, color_temp_kelvin: k, rgb_color, percentage, temperature, hvac_mode, fan_mode, volume_level } = data;
      if (service === "turn_on") set(id, d === "climate" ? "cool" : "on", d !== "light" ? {} : {
        brightness: brightness_pct ? Math.round(brightness_pct * 2.55) : more ? Math.min(255, Math.max(3, e.attr.brightness + more * 2.55)) : e.attr.brightness || 255,
        ...(k ? { color_mode: "color_temp", color_temp_kelvin: k, rgb_color: k < 3500 ? [255, 190, 110] : k < 5500 ? [255, 236, 214] : [220, 232, 255] } : {}), ...(rgb_color ? { rgb_color, color_mode: "hs" } : {}) });
      if (service === "turn_off") set(id, "off");
      if (service === "set_percentage") set(id, percentage ? "on" : "off", { percentage });
      if (service === "set_temperature") set(id, e.state, { temperature });
      if (service === "set_hvac_mode") set(id, hvac_mode);
      if (service === "set_fan_mode") set(id, e.state, { fan_mode });
      if (service === "open_cover") set(id, "open");
      if (service === "close_cover") set(id, "closed");
      if (service === "lock") set(id, "locked");
      if (service === "unlock") set(id, "unlocked");
      if (service === "media_play_pause") set(id, e.state === "playing" ? "paused" : "playing");
      if (service === "media_pause") set(id, "paused");
      if (service === "start" || service === "clean_area") set(id, "cleaning");
      if (service === "pause") set(id, "paused");
      if (service === "return_to_base") set(id, "docked");
      if (service === "set_fan_speed") set(id, e.state, { fan_speed: data.fan_speed });
      if (service === "media_play") set(id, "playing");
      if (service === "volume_set") set(id, e.state, { volume_level });
    }
    this.changed();
  }
}
