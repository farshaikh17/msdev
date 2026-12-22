// The live connection to Home Assistant: sign-in, a socket that stays open, and commands.
import { applyStates, buildHome } from "./model.js";

const KEY = "home-screen-login";
const here = () => location.origin + location.pathname;
const clientId = () => location.origin + "/";

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const signOut = () => localStorage.removeItem(KEY);

/** Is Home Assistant serving this page? */
export async function isHomeAssistant() {
  try { return (await fetch("/auth/providers", { cache: "no-store" })).ok; } catch { return false; }
}

export function signIn() {
  location.href = `/auth/authorize?response_type=code&client_id=${encodeURIComponent(clientId())}&redirect_uri=${encodeURIComponent(here())}`;
}

async function token(fields) {
  const r = await fetch("/auth/token", { method: "POST", body: new URLSearchParams({ ...fields, client_id: clientId() }) });
  if (!r.ok) throw Object.assign(new Error("sign-in refused"), { refused: r.status === 400 || r.status === 403 });
  return r.json();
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

export class HomeAssistant {
  states = new Map();
  home = { rooms: [], speakers: [], scenes: [], weather: null };
  online = false;
  #id = 0; #waiting = new Map(); #lists = null; #ws = null; #wait = 1000;

  constructor({ onChange, onSignedOut }) { this.onChange = onChange; this.onSignedOut = onSignedOut; }

  async start() {
    try {
      const t = await token({ grant_type: "refresh_token", refresh_token: read().refresh });
      this.#open(t.access_token);
    } catch (e) {
      if (e.refused) { signOut(); this.onSignedOut(); } else this.#retry();
    }
  }

  #retry() {
    this.online = false;
    for (const w of this.#waiting.values()) w.no(new Error("offline"));
    this.#waiting.clear();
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
      else if (m.type === "auth_ok") {
        beat = setInterval(() => {
          const late = setTimeout(() => ws.close(), 10000);
          this.#ask({ type: "ping" }).then(() => clearTimeout(late), () => clearTimeout(late));
        }, 30000);
        try { await this.#load(); } catch (e) { console.error(e); ws.close(); }
      } else if (m.type === "event") this.#event(m);
      else if (m.type === "result" || m.type === "pong") {
        const w = this.#waiting.get(m.id);
        this.#waiting.delete(m.id);
        if (m.type === "pong" || m.success) w?.ok(m.result);
        else w?.no(new Error(m.error?.message || "refused"));
      }
    };
  }

  #ask(msg) {
    const id = ++this.#id;
    return new Promise((ok, no) => {
      if (this.#ws?.readyState !== 1) return no(new Error("offline"));
      this.#waiting.set(id, { ok, no });
      this.#ws.send(JSON.stringify({ id, ...msg }));
    });
  }

  async #load() {
    const [areas, devices, shown, services] = await Promise.all([
      this.#ask({ type: "config/area_registry/list" }),
      this.#ask({ type: "config/device_registry/list" }),
      this.#ask({ type: "config/entity_registry/list_for_display" }),
      // Only needed to spot Google. One faulty add-on can make this fail, and the lights should still work.
      this.#ask({ type: "get_services" }).catch(() => ({})),
    ]);
    this.#lists = { areas, devices, entities: shown.entities, services };
    this.states.clear();
    this.online = true;
    this.#wait = 1000;
    await this.#ask({ type: "subscribe_entities" });
    // Rooms renamed or devices added: read the lists again.
    for (const what of ["area_registry_updated", "entity_registry_updated", "device_registry_updated"])
      this.#ask({ type: "subscribe_events", event_type: what }).catch(() => {});
  }

  #reload;
  #event(m) {
    if (m.event.event_type) {
      clearTimeout(this.#reload);
      this.#reload = setTimeout(() => this.#ws.close(), 3000);
      return;
    }
    applyStates(this.states, m.event);
    if (m.event.a || m.event.r) this.home = buildHome({ ...this.#lists, states: this.states });
    this.onChange();
  }

  call(domain, service, data = {}, target) {
    return this.#ask({ type: "call_service", domain, service, service_data: data, ...(target ? { target: { entity_id: target } } : {}) });
  }
}
