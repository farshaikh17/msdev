// What a real home and the sample home have in common: things shared by every screen, and speakers.
import { domain, nameOf, turnSteps } from "./model.js";

export class Hub {
  states = new Map();
  home = { rooms: [], allRooms: [], speakers: [], scenes: [], routines: [], lists: [], calendars: [], weather: null, cameraOf: () => undefined, sibling: () => undefined };
  online = false;
  /** Shared by all screens: the floor plan, speaker-only devices, timers, the last message, alarms, notes and choices. */
  shared = { plan: null, buttons: [], timers: [], message: null, alarms: [], notes: [], prefs: {} };
  items = new Map(); // a list's id to its items
  /** What's connected, for the Connections page and for choosing who answers. */
  info = { components: [], entries: [], agents: [], ears: null, mouth: null, link: null };
  events = [];
  forecast = [];
  used = new Map(); // an energy meter's id to { today, month }, in units (kWh)
  skew = 0; // how far this screen's clock is from Home Assistant's

  constructor({ onChange, onSignedOut, onDoorbell }) { Object.assign(this, { onChange, onSignedOut, onDoorbell }); }
  now() { return Date.now() + this.skew; }

  /** Devices only a speaker can control live among the others. Their state is what we last asked for. */
  placeButtons() {
    const mine = new Set(this.shared.buttons.map((b) => b.id));
    for (const [id, e] of this.states) if (e.attr.spoken && !mine.has(id)) this.states.delete(id);
    for (const b of this.shared.buttons)
      this.states.set(b.id, { id: b.id, state: domain(b.id) === "climate" && b.is ? "cool" : b.is ? "on" : "off", attr: { friendly_name: b.name, spoken: true } });
  }

  /** Who gets what the home itself doesn't understand, and who plays music. */
  helper() { return this.speaker(this.shared.prefs.helper) || this.home.speakers.find((s) => s.kind === "google") || this.home.speakers[0]; }
  player() { return this.speaker(this.shared.prefs.music) || this.home.speakers.find((s) => s.kind === "alexa") || this.home.speakers[0]; }

  speaker(device) { return this.home.speakers.find((s) => s.device === device); }

  async step({ action, data, target }, reply) {
    const [dom, service] = action.split(".");
    return this.call(dom, service, data, target?.entity_id, reply);
  }

  async turn(on, ids) {
    const buttons = this.shared.buttons, stays = !on && ids.find((id) => this.shared.prefs.keep?.includes(id));
    if (stays) throw new Error(`${nameOf(this.states.get(stays))} is marked to stay on. You can change that on its own page`);
    const mine = buttons.filter((b) => ids.includes(b.id));
    const lost = mine.find((b) => !this.speaker(b.speaker));
    if (lost) throw new Error(`the speaker that controls ${lost.name} isn't connected`);
    // Show it at once, as a light switch would, and take it back if it didn't work.
    const was = ids.map((id) => this.states.get(id)).filter((e) => e && !e.attr.spoken && ["light", "switch", "fan"].includes(domain(e.id)) && (e.state === "on") !== on);
    for (const e of was) this.states.set(e.id, { ...e, state: on ? "on" : "off" });
    if (was.length) this.onChange();
    try { await this.#turn(on, ids, buttons); }
    catch (e) { for (const x of was) this.states.set(x.id, x); this.onChange(); throw e; }
    if (mine.length) await this.save("buttons", this.shared.buttons.map((b) => (ids.includes(b.id) ? { ...b, is: on } : b)));
  }
  async #turn(on, ids, buttons) {
    // One at a time: a speaker drops commands that arrive together.
    for (const s of turnSteps(on, ids, buttons, this.home.speakers)) await this.step(s);
  }
}
