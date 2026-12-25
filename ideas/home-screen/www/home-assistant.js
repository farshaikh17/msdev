// The live connection to Home Assistant: sign-in, a socket that stays open, and commands.
import { applyStates, buildHome, domain, voiceLinks } from "./model.js";
import { Hub } from "./hub.js";

const KEY = "home-screen-login";
const here = () => location.origin + location.pathname;
const clientId = () => location.origin + "/";

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

/** Is Home Assistant serving this page? */
/** True when it's there, "new" when nobody has made an account on it yet, false when it isn't there. */
export async function isHomeAssistant() {
  try {
    const r = await fetch("/auth/providers", { cache: "no-store" });
    return r.ok || ((await r.json()).code === "onboarding_required" && "new");
  } catch { return false; }
}

export function signIn() {
  location.href = `/auth/authorize?response_type=code&client_id=${encodeURIComponent(clientId())}&redirect_uri=${encodeURIComponent(here())}`;
}

/** Forget this screen's login, here and in Home Assistant. */
export async function signOut() {
  const refresh = read()?.refresh;
  localStorage.removeItem(KEY);
  if (refresh) await fetch("/auth/revoke", { method: "POST", body: new URLSearchParams({ token: refresh }) }).catch(() => {});
}

async function token(fields) {
  const r = await fetch("/auth/token", { method: "POST", body: new URLSearchParams({ ...fields, client_id: clientId() }) });
  if (!r.ok) throw Object.assign(new Error("sign-in refused"), { refused: r.status === 400 || r.status === 403 });
  return { ...(await r.json()), date: Date.parse(r.headers.get("date")) };
}

/** Back from the sign-in page: swap the code in the address for a lasting login. True when signed in. */
export async function finishSignIn() {
  const code = new URLSearchParams(location.search).get("code");
  if (code) {
    history.replaceState(null, "", here());
    const t = await token({ grant_type: "authorization_code", code });
    localStorage.setItem(KEY, JSON.stringify({ refresh: t.refresh_token }));
  }
  return !!read()?.refresh;
}

export class HomeAssistant extends Hub {
  #id = 0; #waiting = new Map(); #listeners = new Map(); #lists = null; #ws = null; #wait = 1000; #access = null; #news;

  async #token() {
    if (this.#access && this.#access.until > Date.now() + 60000) return this.#access.token;
    const t = await token({ grant_type: "refresh_token", refresh_token: read()?.refresh });
    // The answer's date is only good to a second, so ignore small differences.
    const skew = t.date - Date.now();
    this.skew = Math.abs(skew) > 2000 ? skew : 0;
    this.#access = { token: t.access_token, until: Date.now() + t.expires_in * 1000 };
    return t.access_token;
  }

  async start() {
    try { this.#open(await this.#token()); }
    catch (e) { if (e.refused) { await signOut(); this.onSignedOut(); } else this.#retry(); }
  }

  #retry() {
    this.online = false;
    for (const w of this.#waiting.values()) w.no(new Error("offline"));
    this.#waiting.clear();
    this.#listeners.clear();
    clearInterval(this.#news);
    this.onChange();
    setTimeout(() => this.start(), this.#wait);
    this.#wait = Math.min(this.#wait * 2, 30000);
  }

  #open(access) {
    const ws = (this.#ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/websocket`));
    // A phone's Wi-Fi can drop without the socket noticing: ask for a reply every 30 seconds.
    let beat;
    ws.onclose = () => { clearInterval(beat); if (this.#ws === ws) this.#retry(); };
    ws.onmessage = async ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: access }));
      else if (m.type === "auth_invalid") this.#access = null;
      else if (m.type === "auth_ok") {
        beat = setInterval(() => {
          const late = setTimeout(() => ws.close(), 10000);
          this.#ask({ type: "ping" }).then(() => clearTimeout(late), () => clearTimeout(late));
        }, 30000);
        try { await this.#load(); } catch (e) { console.error(e); ws.close(); }
      } else if (m.type === "event") this.#listeners.get(m.id)?.(m.event);
      else if (m.type === "result" || m.type === "pong") {
        const w = this.#waiting.get(m.id);
        this.#waiting.delete(m.id);
        if (m.type === "pong" || m.success) w?.ok(m.result);
        else w?.no(new Error(m.error?.code === "unauthorized" ? "this needs an administrator's sign-in" : m.error?.message || "refused"));
      }
    };
  }

  #ask(msg, listen) {
    const id = ++this.#id;
    return new Promise((ok, no) => {
      if (this.#ws?.readyState !== 1) return no(new Error("offline"));
      this.#waiting.set(id, { ok, no });
      if (listen) this.#listeners.set(id, listen);
      this.#ws.send(JSON.stringify({ id, ...msg }));
    });
  }

  async #load() {
    const [areas, devices, shown, config, services] = await Promise.all([
      this.#ask({ type: "config/area_registry/list" }),
      this.#ask({ type: "config/device_registry/list" }),
      this.#ask({ type: "config/entity_registry/list_for_display" }),
      this.#ask({ type: "get_config" }),
      // One faulty add-on can make this fail, and everything else should still work.
      this.#ask({ type: "get_services" }).catch(() => null),
    ]);
    this.#lists = { areas, devices, entities: shown.entities, google: config.components.includes("google_assistant_sdk") && { say: !services || !!services.notify?.google_assistant_sdk } };
    this.info.components = config.components;
    this.info.currency = config.currency;
    this.look();
    this.states.clear();
    await Promise.all(Object.keys(this.shared).map((k) => this.#ask({ type: "frontend/subscribe_user_data", key: `hs_${k}` }, ({ value }) => {
      this.shared[k] = value ?? (["buttons", "timers", "alarms", "notes"].includes(k) ? [] : k === "prefs" ? {} : null);
      if (k === "buttons") this.#rebuild();
      this.onChange();
    })));
    let first = true;
    await this.#ask({ type: "subscribe_entities" }, (ev) => {
      const changed = applyStates(this.states, ev);
      if (ev.a || ev.r) this.#rebuild();
      if (!first) for (const id of changed) if (domain(id) === "event" && this.states.get(id).attr.device_class === "doorbell") this.onDoorbell(id);
      if (first) { first = false; this.online = true; this.#wait = 1000; this.#watchLists(); this.#fetchNews(); }
      this.onChange();
    });
    // Rooms renamed or devices added: read the lists again.
    for (const what of ["area_registry_updated", "entity_registry_updated", "device_registry_updated"])
      this.#ask({ type: "subscribe_events", event_type: what }, () => { clearTimeout(this.#reload); this.#reload = setTimeout(() => this.#relist(), 500); }).catch(() => {});
    this.#news = setInterval(() => this.#fetchNews(), 15 * 60000);
  }

  #reload;
  async #relist() {
    try {
      const [areas, devices, shown] = await Promise.all([this.#ask({ type: "config/area_registry/list" }), this.#ask({ type: "config/device_registry/list" }), this.#ask({ type: "config/entity_registry/list_for_display" })]);
      Object.assign(this.#lists, { areas, devices, entities: shown.entities });
      this.#rebuild();
      this.onChange();
    } catch { /* offline: it will load afresh */ }
  }

  #rebuild() {
    this.placeButtons();
    this.home = buildHome({ ...this.#lists, states: this.states, buttons: this.shared.buttons });
    if (this.online) this.#watchLists();
  }

  #watched = new Set();
  #watchLists() {
    if (this.#watched.ws !== this.#ws) { this.#watched = new Set(); this.#watched.ws = this.#ws; }
    for (const id of this.home.lists) {
      if (this.#watched.has(id)) continue;
      this.#watched.add(id);
      this.#ask({ type: "todo/item/subscribe", entity_id: id }, ({ items }) => { this.items.set(id, items || []); this.onChange(); }).catch(() => this.#watched.delete(id));
    }
  }

  async #fetchNews() {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const to = new Date(+from + 7 * 864e5);
    const span = `start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`;
    const days = await Promise.all(this.home.calendars.map((id) => this.api("GET", `calendars/${id}?${span}`).catch(() => [])));
    this.events = days.flat().map((e) => ({ name: e.summary, allDay: !e.start.dateTime, start: e.start.dateTime || `${e.start.date}T00:00`, end: e.end.dateTime || `${e.end.date}T00:00` }))
      .filter((e) => new Date(e.end) > Date.now()).sort((a, b) => new Date(a.start) - new Date(b.start));
    if (this.home.weather) {
      const r = await this.call("weather", "get_forecasts", { type: "daily" }, this.home.weather, true).catch(() => null);
      this.forecast = (r?.[this.home.weather]?.forecast || []).slice(0, 5).map((f) => ({ day: f.datetime, high: f.temperature, low: f.templow, sky: f.condition, rain: f.precipitation_probability }));
    }
    await this.#fetchEnergy();
    this.onChange();
  }
  /** What each energy meter used today and this month. */
  async #fetchEnergy() {
    const ids = [...this.states.values()].filter((e) => domain(e.id) === "sensor" && e.attr.device_class === "energy" && /^total/.test(e.attr.state_class || "")).map((e) => e.id);
    if (!ids.length) return;
    const now = new Date(this.now()), day = new Date(now); day.setHours(0, 0, 0, 0);
    const r = await this.#ask({ type: "recorder/statistics_during_period", start_time: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), statistic_ids: ids, period: "hour", types: ["change"], units: { energy: "kWh" } }).catch(() => ({}));
    for (const [id, l] of Object.entries(r)) this.used.set(id, { today: l.filter((x) => x.start >= +day).reduce((n, x) => n + (x.change || 0), 0), month: l.reduce((n, x) => n + (x.change || 0), 0) });
  }

  async api(method, path, body) {
    let r;
    try { r = await fetch(`/api/${path}`, { method, headers: { authorization: `Bearer ${await this.#token()}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) }); }
    catch { throw new Error("offline"); }
    const said = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error("this needs an administrator's sign-in");
    if (!r.ok) throw new Error(said.message || `error ${r.status}`);
    return said;
  }

  async call(dom, service, data = {}, target, reply) {
    const r = await this.#ask({ type: "call_service", domain: dom, service, service_data: data, ...(target ? { target: { entity_id: target } } : {}), ...(reply ? { return_response: true } : {}) });
    return reply ? r.response : r;
  }

  save(key, value) { return this.#ask({ type: "frontend/set_user_data", key: `hs_${key}`, value }); }

  #talk = { id: null, at: 0 };
  /** Ask Home Assistant in plain words. If it doesn't understand, its AI helper is asked, when there is one. */
  async converse(text) {
    const ask = async (agent) => {
      // A follow-up within three minutes belongs to the same conversation.
      const id = agent && Date.now() - this.#talk.at < 180000 ? this.#talk.id : null;
      const r = await this.#ask({ type: "conversation/process", text, ...(agent ? { agent_id: agent.id, conversation_id: id } : {}) });
      if (agent) this.#talk = { id: r.conversation_id, at: Date.now() };
      return { text: r.response.speech?.plain?.speech || "Done", understood: r.response.response_type !== "error", by: agent?.name || "Home" };
    };
    const own = await ask();
    const agent = this.agent();
    return own.understood || !agent ? own : ask(agent);
  }
  /** The AI helper to use: the one picked in Setup, or the first there is. */
  agent() { return this.info.agents.find((a) => a.id === this.shared.prefs.agent) || this.info.agents[0]; }

  /** What's connected. Anything this Home Assistant doesn't have simply stays empty. */
  async look() {
    const get = (msg) => this.#ask(msg).catch(() => null);
    const [entries, agents, pipes, link] = await Promise.all([get({ type: "config_entries/get" }), get({ type: "conversation/agent/list" }), get({ type: "assist_pipeline/pipeline/list" }), get({ type: "home_screen/status" })]);
    const pipe = (k) => { const l = pipes?.pipelines || [], best = l.find((p) => p.id === pipes.preferred_pipeline); return best?.[k] ? best.id : l.find((p) => p[k])?.id; };
    Object.assign(this.info, { entries: (entries || []).map((e) => ({ domain: e.domain, state: e.state, title: e.title })), agents: (agents?.agents || []).filter((a) => !["conversation.home_assistant", "homeassistant"].includes(a.id)), ears: pipe("stt_engine"), mouth: pipe("tts_engine"), link });
    this.onChange();
  }

  /** The link to the internet ("door"), the Alexa and Google Home apps ("apps") and AI apps ("ai"). */
  async setLink(what, choices) { this.info.link = await this.#ask({ type: `home_screen/${what}`, ...choices }); this.onChange(); }
  /** Look for a new version of this app now. */
  update() { return this.#ask({ type: "home_screen/update" }); }
  restartServer() { return this.call("homeassistant", "restart").catch((e) => { if (e.message !== "offline") throw e; }); }

  /** What happened in the last hours, newest first. */
  async activity(hours = 12) {
    const r = await this.#ask({ type: "logbook/get_events", start_time: new Date(Date.now() - hours * 36e5).toISOString() });
    return r.filter((e) => e.entity_id ? ["light", "switch", "fan", "climate", "cover", "lock", "person", "binary_sensor", "automation", "script", "scene", "vacuum", "event"].includes(domain(e.entity_id)) : e.message)
      .map((e) => ({ at: new Date(e.when * 1000), id: e.entity_id, name: this.states.get(e.entity_id)?.attr.friendly_name || e.name || e.entity_id, what: e.message || e.state })).filter((e) => e.what && !["unavailable", "unknown"].includes(e.what)).reverse().slice(0, 40);
  }

  /** What people switched in the last ten days, leaving out what a routine or scene did. */
  async switched() {
    const ids = this.home.rooms.flatMap((r) => r.devices).filter((id) => ["light", "switch", "fan", "climate"].includes(domain(id)) && !this.states.get(id)?.attr.spoken);
    if (!ids.length) return [];
    const r = await this.#ask({ type: "logbook/get_events", start_time: new Date(this.now() - 10 * 864e5).toISOString(), entity_ids: ids });
    return r.filter((e) => e.state && !["unavailable", "unknown"].includes(e.state) && !["automation", "script", "scene"].includes(e.context_domain) && !["automation_triggered", "script_started"].includes(e.context_event_type))
      .map((e) => ({ id: e.entity_id, on: e.state !== "off", at: new Date(e.when * 1000) }));
  }

  /** Hear one sentence with Home Assistant's own speech recognition, for apps and browsers without any. */
  async hear(onStop) {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const audio = new AudioContext(), code = "registerProcessor('take', class extends AudioWorkletProcessor { process([[c]]) { if (c) this.port.postMessage(c.slice()); return true; } })";
    const stop = () => { for (const t of mic.getTracks()) t.stop(); if (audio.state !== "closed") audio.close(); };
    try {
      await audio.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
      const take = new AudioWorkletNode(audio, "take");
      return await new Promise((ok, no) => {
        let to = null, held = [];
        onStop(() => no(new Error("stopped")));
        const tooLong = setTimeout(() => no(new Error("I didn't hear anything")), 20000);
        take.port.onmessage = ({ data }) => {
          held.push(...data);
          if (to == null || held.length < 2048) return;
          const out = new DataView(new ArrayBuffer(1 + held.length * 2));
          out.setUint8(0, to);
          held.forEach((v, i) => out.setInt16(1 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
          held = [];
          if (this.#ws?.readyState === 1) this.#ws.send(out.buffer);
        };
        audio.createMediaStreamSource(mic).connect(take);
        this.#ask({ type: "assist_pipeline/run", start_stage: "stt", end_stage: "stt", pipeline: this.info.ears, input: { sample_rate: audio.sampleRate } }, ({ type, data }) => {
          if (type === "run-start") to = data.runner_data.stt_binary_handler_id;
          if (type === "stt-end") { clearTimeout(tooLong); data.stt_output.text.trim() ? ok(data.stt_output.text) : no(new Error("I didn't hear anything")); }
          if (type === "error") { clearTimeout(tooLong); no(new Error(/no-text|no_text|vad|wake/.test(data.code) ? "I didn't hear anything" : data.message)); }
        }).catch(no);
      });
    } finally { stop(); }
  }
  /** Say something with Home Assistant's voice, through this screen. */
  async say(text) {
    const url = await new Promise((ok, no) => this.#ask({ type: "assist_pipeline/run", start_stage: "tts", end_stage: "tts", pipeline: this.info.mouth, input: { text } }, ({ type, data }) => { if (type === "tts-end") ok(data.tts_output.url); if (type === "error") no(new Error(data.message)); }).catch(no));
    await new Audio(url).play();
  }

  /** Teach Home Assistant's own voice, and its AI helper, to use Alexa and Google. */
  async linkVoices() {
    const { scripts, automation } = voiceLinks(this.home.speakers);
    for (const [id, c] of Object.entries(scripts)) await this.saveScene(id, c);
    await this.saveRoutine("hs_voice", automation);
    await this.#ask({ type: "homeassistant/expose_entity", assistants: ["conversation"], entity_ids: Object.keys(scripts).map((id) => `script.${id}`), should_expose: true });
  }

  saveRoutine(id, config) { return this.api("POST", `config/automation/config/${id}`, config); }
  removeRoutine(id) { return this.api("DELETE", `config/automation/config/${id}`); }
  saveScene(id, config) { return this.api("POST", `config/script/config/${id}`, config); }
  removeScene(id) { return this.api("DELETE", `config/script/config/${id}`); }
  /** One step of adding a brand: without an id it starts, with one it answers the last question. */
  flow(handler, id, answers = {}) { return this.api("POST", `config/config_entries/flow${id ? `/${id}` : ""}`, id ? answers : { handler }); }
  addRoom(name) { return this.#ask({ type: "config/area_registry/create", name }); }
  /** Newer versions of Home Assistant put the whole device in the room, not one part of it. */
  async putInRoom(id, room) {
    try { return await this.#ask({ type: "config/entity_registry/update", entity_id: id, area_id: room }); }
    catch (e) {
      const device = this.#lists.entities.find((x) => x.ei === id)?.di;
      if (!device) throw e;
      return this.#ask({ type: "config/device_registry/update", device_id: device, area_id: room });
    }
  }
  rename(id, name) { return this.#ask({ type: "config/entity_registry/update", entity_id: id, name }); }
  /** Whether Home Assistant's own voice and AI apps may use it. */
  shareWithVoices(id, yes) { return this.#ask({ type: "homeassistant/expose_entity", assistants: ["conversation"], entity_ids: [id], should_expose: yes }); }
  /** A plug with a lamp in it becomes a light for everything: this screen, Alexa, Google and AI apps. Returns the light's id. */
  async makeLamp(id) {
    const room = this.home.rooms.find((r) => r.devices.includes(id));
    const f = await this.api("POST", "config/config_entries/flow", { handler: "switch_as_x" });
    const made = await this.api("POST", `config/config_entries/flow/${f.flow_id}`, { entity_id: id, target_domain: "light", invert: false });
    if (made.type !== "create_entry") throw new Error("Home Assistant didn't accept that plug");
    const entry = made.result?.entry_id;
    for (let i = 0; i < 20; i++) {
      const light = (await this.#ask({ type: "config/entity_registry/list" })).find((e) => e.config_entry_id === entry);
      if (light) {
        if (room && room.id !== "_none") await this.putInRoom(light.entity_id, room.id).catch(() => {});
        await this.#relist();
        return light.entity_id;
      }
      await new Promise((ok) => setTimeout(ok, 250));
    }
    return null;
  }
  addItem(list, text) { return this.call("todo", "add_item", { item: text }, list); }
  tickItem(list, item, done) { return this.call("todo", "update_item", { item: item.uid, status: done ? "completed" : "needs_action" }, list); }
  clearDone(list) { return this.call("todo", "remove_completed_items", {}, list); }
  async startList(name) {
    const f = await this.api("POST", "config/config_entries/flow", { handler: "local_todo" });
    return this.api("POST", `config/config_entries/flow/${f.flow_id}`, { todo_list_name: name });
  }

  /** Pictures from the "photos" folder in Home Assistant's media. */
  async photos() {
    const r = await this.#ask({ type: "media_source/browse_media", media_content_id: "media-source://media_source/local/photos" }).catch(() => null);
    return (r?.children || []).filter((c) => c.media_content_type?.startsWith("image/"))
      .map((c) => async () => (await this.#ask({ type: "media_source/resolve_media", media_content_id: c.media_content_id })).url);
  }
}
