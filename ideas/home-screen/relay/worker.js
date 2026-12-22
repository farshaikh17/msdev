// The home link: the home's address on the internet. The phone keeps a line open to here, and Google, Alexa and AI apps
// come in through it. Nothing is kept here except a fingerprint of the phone's key. Sign-in is done by the phone.
import { DurableObject } from "cloudflare:workers";

/** The only addresses that go through. The phone checks the same list again: see server/home_screen/door.py. */
const OPEN = [
  /^\/auth\/(authorize|token|revoke|providers|login_flow(\/[\w-]+)?)$/,
  /^\/\.well-known\/oauth-(authorization-server|protected-resource)(\/.*)?$/,
  /^\/(frontend_latest|frontend_es5|static)\/[\w./-]+$/,
  /^\/(manifest\.json|service_worker\.js|sw-modern\.js|sw-legacy\.js)$/,
  /^\/api\/mcp(\/[\w-]+)?$/,
  /^\/api\/google_assistant$/,
  /^\/api\/alexa\/smart_home$/,
  /^\/api\/webhook\/[0-9a-f]{64}$/, // the Home Assistant app on people's phones, saying where they are
];
const BIGGEST = 1024 * 1024;
const plain = (text, status) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") return plain("This is a home's private link. There's nothing to see here.", 200);
    if (pathname !== "/line" && !OPEN.some((r) => r.test(pathname))) return plain("Not here", 404);
    return env.DOOR.getByName("home").fetch(request);
  },
};

const fingerprint = async (key) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const pack = (buffer) => { const b = new Uint8Array(buffer); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const unpack = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export class Door extends DurableObject {
  #waiting = new Map();

  async fetch(request) {
    return new URL(request.url).pathname === "/line" ? this.#line(request) : this.#pass(request);
  }

  /** The phone connects. The first key ever used owns this link, and no other works after it. */
  async #line(request) {
    if (request.headers.get("upgrade") !== "websocket") return plain("Not here", 404);
    const key = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    if (key.length < 32) return plain("No key", 401);
    const mine = await fingerprint(key), owner = await this.ctx.storage.get("owner");
    if (owner && owner !== mine) return plain("This link belongs to another home", 403);
    if (!owner) await this.ctx.storage.put("owner", mine);
    for (const old of this.ctx.getWebSockets()) old.close(4000, "replaced");
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async #pass(request) {
    const line = this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).at(-1);
    if (!line) return plain("The home isn't connected right now", 503);
    if (Number(request.headers.get("content-length")) > BIGGEST) return plain("Too big", 413);
    const body = await request.arrayBuffer();
    if (body.byteLength > BIGGEST) return plain("Too big", 413);
    const url = new URL(request.url), id = crypto.randomUUID(), headers = {};
    for (const [k, v] of request.headers) if (!/^(host|connection|upgrade|content-length|accept-encoding|cookie|x-|cf-|forwarded)/i.test(k)) headers[k] = v;
    const answer = new Promise((ok) => {
      const late = setTimeout(() => { this.#waiting.delete(id); ok(null); }, 60000);
      this.#waiting.set(id, { line, ok: (m) => { clearTimeout(late); this.#waiting.delete(id); ok(m); } });
    });
    line.send(JSON.stringify({ id, method: request.method, path: url.pathname + url.search, headers, body: pack(body), from: request.headers.get("cf-connecting-ip") || "" }));
    const m = await answer;
    if (!m) return plain("The home didn't answer in time", 504);
    return new Response([101, 204, 205, 304].includes(m.status) || request.method === "HEAD" ? null : unpack(m.body), { status: m.status, headers: m.headers });
  }

  webSocketMessage(_, message) {
    let m;
    try { m = JSON.parse(message); } catch { return; }
    this.#waiting.get(m.id)?.ok(m);
  }
  webSocketClose(line) { for (const w of [...this.#waiting.values()]) if (w.line === line) w.ok(null); }
  webSocketError(line) { this.webSocketClose(line); }
}
