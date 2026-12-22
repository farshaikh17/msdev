// A made-up home, to look around without Home Assistant. Behaves like the real connection.
import { domain } from "./model.js";

const dim = { supported_color_modes: ["color_temp"] };
const E = (id, name, state, attr = {}) => [id, { id, state, attr: { friendly_name: name, ...attr } }];

export class SampleHome {
  online = true;
  sample = true;
  states = new Map([
    E("light.living_ceiling", "Ceiling light", "on", { ...dim, brightness: 215, rgb_color: [255, 214, 150] }),
    E("light.living_lamp", "Floor lamp", "on", { ...dim, brightness: 120, rgb_color: [255, 190, 110] }),
    E("fan.living", "Fan", "on", { percentage: 66, supported_features: 1 }),
    E("media_player.living_echo", "Echo Dot", "playing", { volume_level: 0.4, media_title: "Evening ragas", supported_features: 1 + 4 + 16384 }),
    E("switch.projector", "Projector plug", "off"),
    E("light.bed_ceiling", "Ceiling light", "off", dim),
    E("light.bed_side", "Bedside lamp", "off", dim),
    E("fan.bed", "Fan", "on", { percentage: 33, supported_features: 1 }),
    E("climate.bed", "AC", "cool", { temperature: 24, current_temperature: 26, min_temp: 16, max_temp: 30, hvac_modes: ["off", "cool"] }),
    E("cover.bed", "Curtains", "closed"),
    E("light.kitchen", "Counter lights", "on", { ...dim, brightness: 255, rgb_color: [255, 244, 224] }),
    E("switch.kettle", "Kettle", "off"),
    E("light.bath", "Mirror light", "off", { supported_color_modes: ["onoff"] }),
    E("switch.geyser", "Geyser", "off"),
    E("light.balcony", "String lights", "off", dim),
    E("scene.movie", "Movie night", "unknown"),
    E("scene.sleep", "Good night", "unknown"),
    E("scene.morning", "Good morning", "unknown"),
    E("weather.home", "Home", "partlycloudy", { temperature: 23, humidity: 48 }),
  ]);
  home = {
    rooms: [
      { id: "living", name: "Living room", devices: ["light.living_ceiling", "light.living_lamp", "switch.projector", "fan.living", "media_player.living_echo"] },
      { id: "bed", name: "Bedroom", devices: ["light.bed_ceiling", "light.bed_side", "fan.bed", "climate.bed", "cover.bed"] },
      { id: "kitchen", name: "Kitchen", devices: ["light.kitchen", "switch.kettle"] },
      { id: "bath", name: "Bathroom", devices: ["light.bath", "switch.geyser"] },
      { id: "balcony", name: "Balcony", devices: ["light.balcony"] },
    ],
    speakers: [{ kind: "alexa", device: "echo", name: "Echo Dot", say: "notify.echo" }, { kind: "google", name: "Google", say: "google" }],
    scenes: ["scene.movie", "scene.sleep", "scene.morning"],
    weather: "weather.home",
  };
  constructor({ onChange }) { this.onChange = onChange; }
  async start() { this.onChange(); }

  async call(dom, service, data = {}, target = []) {
    const set = (id, state, attr = {}) => { const e = this.states.get(id); this.states.set(id, { ...e, state, attr: { ...e.attr, ...attr } }); };
    if (dom === "scene") {
      const lights = [...this.states.keys()].filter((id) => domain(id) === "light");
      const lit = { "scene.movie": { "light.living_lamp": 50 }, "scene.morning": { "light.kitchen": 255, "light.living_ceiling": 230, "light.bed_ceiling": 160 } }[target] || {};
      for (const id of lights) set(id, lit[id] ? "on" : "off", { brightness: lit[id] ?? null });
      if (target === "scene.movie") set("switch.projector", "on");
      if (target === "scene.sleep") { set("switch.projector", "off"); set("media_player.living_echo", "paused"); set("fan.living", "off"); }
    }
    for (const id of dom === "scene" ? [] : [target].flat()) {
      const e = this.states.get(id);
      if (!e) continue;
      if (service === "turn_on") set(id, domain(id) === "climate" ? "cool" : "on", domain(id) === "light" ? { brightness: data.brightness_pct ? Math.round(data.brightness_pct * 2.55) : e.attr.brightness || 255 } : {});
      if (service === "turn_off") set(id, "off");
      if (service === "set_percentage") set(id, data.percentage ? "on" : "off", { percentage: data.percentage });
      if (service === "set_temperature") set(id, e.state, { temperature: data.temperature });
      if (service === "open_cover") set(id, "open");
      if (service === "close_cover") set(id, "closed");
      if (service === "media_play_pause") set(id, e.state === "playing" ? "paused" : "playing");
      if (service === "volume_set") set(id, e.state, { volume_level: data.volume_level });
    }
    this.onChange();
  }
}
