import { canDim, domain, glow, isOn, level, nearest, summary } from "./model.js";
import { finishSignIn, HomeAssistant, isHomeAssistant, signIn } from "./home-assistant.js";
import { SampleHome } from "./sample.js";

const app = document.getElementById("app");
const toastBox = document.getElementById("toast");
const REST_AFTER = 60_000;

let hub = null;      // where the home's state comes from
let view = "plan";   // "plan", "ask", or a room's id
let resting = false;
let speaker = 0;     // which speaker the ask panel talks to
let draft = "";

/** Make an element. Text is always set as text, never as HTML. */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.className = ""), 3500);
}

const ent = (id) => hub.states.get(id);
const nameOf = (e) => e.attr.friendly_name || e.id;
const things = (room) => room.devices.map(ent).filter(Boolean);

async function run(dom, service, data, target) {
  try {
    await hub.call(dom, service, data, target);
    return true;
  } catch (e) {
    toast(e.message === "offline" ? "Not connected to your home right now. Try again in a moment." : `That didn't work: ${e.message}`);
    return false;
  }
}
const turn = (on, ids) => ids.length && run("homeassistant", on ? "turn_on" : "turn_off", {}, ids);

// ---------- pieces ----------

const WEATHER = { "clear-night": "Clear", partlycloudy: "Partly cloudy", "lightning-rainy": "Thunderstorms", "snowy-rainy": "Sleet", "windy-variant": "Windy", exceptional: "Unusual weather" };
function weatherText() {
  const w = hub.home.weather && ent(hub.home.weather);
  if (!w || w.attr.temperature == null) return null;
  const say = WEATHER[w.state] || w.state[0].toUpperCase() + w.state.slice(1).replace(/[-_]/g, " ");
  return `${Math.round(w.attr.temperature)}° ${say.toLowerCase()}`;
}

const time = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?[ap]\.?m\.?/i, "");
const date = () => new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
const clock = () => el("div", { class: "clock" }, el("time", { "data-now": "time" }, time()), el("p", { "data-now": "date" }, date()), weatherText() && el("p", {}, weatherText()));

function roomBlock(room) {
  const list = things(room);
  const lights = list.filter((e) => domain(e.id) === "light");
  const lit = glow(list);
  return el("section", {
    class: `room${lit ? " lit" : ""}`,
    style: { "--span": room.devices.length > 3 ? 2 : 1, ...(lit ? { "--lamp": `rgb(${lit.rgb})`, "--strength": `${Math.round(72 + lit.strength * 28)}%` } : {}) },
  },
    el("button", { class: "enter", "data-key": `room:${room.id}`, onclick: () => go(room.id) },
      el("span", { class: "name" }, room.name), el("span", { class: "sum" }, summary(list))),
    lights.length > 0 && el("button", {
      class: "lamp", "data-key": `lamp:${room.id}`, "aria-pressed": String(!!lit), "aria-label": `${room.name} lights`,
      onclick: () => turn(!lit, lights.map((e) => e.id)),
    }, el("i")));
}

function planView() {
  const on = [...new Set(hub.home.rooms.flatMap((r) => r.devices))].filter((id) => ["light", "fan", "climate"].includes(domain(id)) && isOn(ent(id)));
  return [
    el("aside", {},
      clock(),
      el("nav", {},
        hub.home.speakers.length > 0 && el("button", { "data-key": "ask", onclick: () => go("ask") }, "Ask a speaker"),
        ...hub.home.scenes.slice(0, 4).map((id) => el("button", { "data-key": id, onclick: async () => (await run("scene", "turn_on", {}, id)) && toast(`${nameOf(ent(id))} is on`) }, nameOf(ent(id)))),
        on.length > 0 && el("button", { class: "quiet", "data-key": "off", onclick: alloff }, "Lights, fans and AC off")),
      status()),
    hub.home.rooms.length
      ? el("div", { class: "rooms" }, hub.home.rooms.map(roomBlock))
      : el("div", { class: "empty" }, el("h2", {}, hub.online ? "No devices yet" : "Connecting to your home"),
          hub.online && el("p", {}, "Add your lights, fans and AC in Home Assistant, put each one in a room, and they'll appear here by themselves.")),
  ];
  async function alloff() {
    // Plugs are left alone: one of them may be the fridge or the Wi-Fi router.
    if (!(await turn(false, on))) return;
    toastBox.replaceChildren(`Turned off ${on.length} thing${on.length === 1 ? "" : "s"}`, el("button", { onclick: () => { turn(true, on); toastBox.className = ""; } }, "Undo"));
    toastBox.className = "show";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastBox.className = ""), 8000);
  }
}

const status = () => (hub.sample ? el("p", { class: "note" }, "Sample home. Nothing here is real.") : !hub.online ? el("p", { class: "note" }, "Connection lost. Trying again.") : null);

const slider = (e, label, value, set, min = 0, max = 100) =>
  el("label", { class: "slide" }, el("span", {}, label),
    el("input", { type: "range", min, max, value, "data-key": `${e.id}:slide`, style: { "--at": `${((value - min) / (max - min)) * 100}%` },
      oninput: (ev) => ev.target.style.setProperty("--at", `${((ev.target.value - min) / (max - min)) * 100}%`),
      onchange: (ev) => set(Number(ev.target.value)) }));

function deviceRow(e) {
  const d = domain(e.id), on = isOn(e), gone = e.state === "unavailable";
  const f = e.attr.supported_features || 0;
  const button = (text, act, key = text) => el("button", { "data-key": `${e.id}:${key}`, onclick: act }, text);
  let say = gone ? "Not responding" : on ? "On" : "Off";
  const controls = [];
  const toggle = () => controls.unshift(el("button", { class: "switch", role: "switch", "aria-checked": String(on), "aria-label": nameOf(e), "data-key": `${e.id}:switch`, onclick: () => turn(!on, [e.id]) }, el("i")));
  if (!gone) {
    if (d === "light") {
      if (on && canDim(e)) { const v = Math.max(1, Math.round(level(e) * 100)); say = `${v}%`; controls.push(slider(e, "Brightness", v, (n) => run("light", "turn_on", { brightness_pct: n }, e.id), 1)); }
      toggle();
    } else if (d === "switch") toggle();
    else if (d === "fan") {
      if (on && f & 1 && e.attr.percentage != null) { say = `${e.attr.percentage}%`; controls.push(slider(e, "Speed", e.attr.percentage, (n) => run("fan", "set_percentage", { percentage: n }, e.id))); }
      toggle();
    } else if (d === "climate") {
      const t = e.attr.temperature;
      if (e.attr.current_temperature != null) say = `${on ? "On" : "Off"}, room is ${Math.round(e.attr.current_temperature)}°`;
      if (on && t != null) {
        const step = e.attr.target_temp_step || 1;
        const set = (n) => run("climate", "set_temperature", { temperature: Math.min(e.attr.max_temp ?? 30, Math.max(e.attr.min_temp ?? 16, n)) }, e.id);
        controls.push(el("div", { class: "step" }, el("button", { "aria-label": "Cooler", "data-key": `${e.id}:less`, onclick: () => set(t - step) }, "−"), el("b", {}, `${t}°`), el("button", { "aria-label": "Warmer", "data-key": `${e.id}:more`, onclick: () => set(t + step) }, "+")));
      }
      toggle();
    } else if (d === "cover") {
      say = e.state[0].toUpperCase() + e.state.slice(1);
      controls.push(on ? button("Close", () => run("cover", "close_cover", {}, e.id), "move") : button("Open", () => run("cover", "open_cover", {}, e.id), "move"));
    } else if (d === "media_player") {
      say = e.attr.media_title && e.state === "playing" ? `Playing ${e.attr.media_title}` : e.state === "off" ? "Off" : e.state === "playing" ? "Playing" : "Quiet";
      if (f & 4 && e.attr.volume_level != null) controls.push(slider(e, "Volume", Math.round(e.attr.volume_level * 100), (n) => run("media_player", "volume_set", { volume_level: n / 100 }, e.id)));
      if (["playing", "paused"].includes(e.state)) controls.push(button(e.state === "playing" ? "Pause" : "Play", () => run("media_player", "media_play_pause", {}, e.id), "play"));
    }
  }
  return el("li", { class: on ? "on" : "" }, el("div", { class: "what" }, el("b", {}, nameOf(e)), el("span", {}, say)), controls);
}

const top = (title) => el("header", {}, el("button", { class: "back", "data-key": "back", onclick: () => go("plan") }, "Back"), el("h1", {}, title));

const roomView = (room) => [el("div", { class: "page" }, top(room.name), el("ul", { class: "devices" }, things(room).map(deviceRow)))];

const PHRASES = ["What's the weather?", "Play some music", "Stop", "Set a timer for 10 minutes", "What's on my shopping list?"];

function askView() {
  const list = hub.home.speakers;
  const s = list[Math.min(speaker, list.length - 1)];
  if (!s) return planView();
  const ask = async (text) => {
    if (!text.trim()) return;
    const ok = s.kind === "alexa"
      ? await run("alexa_devices", "send_text_command", { device_id: s.device, text_command: text })
      : await run("google_assistant_sdk", "send_text_command", { command: text });
    if (ok) { toast(`Asked ${s.name}: ${text}`); clear(); }
  };
  const say = async (text) => {
    if (!text.trim()) return;
    const ok = s.say === "google" ? await run("notify", "google_assistant_sdk", { message: text }) : await run("notify", "send_message", { message: text }, s.say);
    if (ok) { toast(`${s.name} is saying it`); clear(); }
  };
  const clear = () => { draft = ""; draw(); };
  const words = () => document.getElementById("words").value;
  return [el("div", { class: "page" }, top("Ask a speaker"),
    list.length > 1 && el("div", { class: "pick", role: "group", "aria-label": "Speaker" }, list.map((x, i) => el("button", { "data-key": `sp:${i}`, "aria-pressed": String(x === s), onclick: () => { speaker = i; draw(); } }, x.name))),
    el("form", { onsubmit: (ev) => { ev.preventDefault(); ask(words()); } },
      el("label", { for: "words" }, `What should ${s.name} hear?`),
      el("input", { id: "words", "data-key": "words", autocomplete: "off", value: draft, placeholder: "Turn off the bedroom fan", oninput: (ev) => (draft = ev.target.value) }),
      el("div", { class: "send" }, el("button", { "data-key": "send" }, "Ask"), s.say && el("button", { type: "button", class: "quiet", "data-key": "say", onclick: () => say(words()) }, "Say it out loud"))),
    el("div", { class: "phrases" }, PHRASES.map((p) => el("button", { "data-key": p, onclick: () => ask(p) }, p))))];
}

function restView() {
  const lit = hub.home.rooms.filter((r) => glow(things(r))).map((r) => r.name);
  return [el("div", { class: "rest" }, clock(), el("p", { class: "note" }, !hub.online ? "Connection lost. Trying again." : lit.length ? `Lights on: ${lit.join(", ")}` : "All lights off"))];
}

// ---------- drawing ----------

let dragging = false, waiting = false, drawnAs = "";
/** Draw what's on screen now. Waits while a slider is being moved, and keeps the focus and scroll where they were. */
function draw() {
  if (!hub) return;
  if (dragging) { waiting = true; return; }
  const key = document.activeElement?.dataset?.key;
  const caret = document.activeElement?.id === "words" ? document.activeElement.selectionStart : null;
  const room = hub.home.rooms.find((r) => r.id === view);
  const as = resting ? "rest" : view === "ask" ? "ask" : room ? "room" : "plan";
  const scroll = as === drawnAs ? app.scrollTop : 0;
  app.className = `${(drawnAs = as)}-view`;
  app.replaceChildren(...{ rest: restView, ask: askView, room: () => roomView(room), plan: planView }[as]().filter(Boolean));
  app.scrollTop = scroll;
  if (key) {
    const again = app.querySelector(`[data-key="${CSS.escape(key)}"]`);
    again?.focus({ preventScroll: true });
    if (caret != null) again?.setSelectionRange(caret, caret);
  }
}
let queued = false;
const drawSoon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

function go(to) {
  const from = view;
  view = to;
  draw();
  // Leave a remote's highlight somewhere sensible.
  (to === "plan" ? app.querySelector(`[data-key="${from === "ask" ? "ask" : CSS.escape(`room:${from}`)}"]`) : app.querySelector(".back"))?.focus({ preventScroll: true });
}

// ---------- resting, waking, remotes ----------

let restTimer;
function stir() {
  clearTimeout(restTimer);
  restTimer = setTimeout(() => { resting = true; view = "plan"; draft = ""; document.activeElement?.blur?.(); tick(); draw(); }, REST_AFTER);
}
function wake(ev) {
  stir();
  if (!resting) return;
  // The touch that wakes the screen shouldn't also press something.
  ev.preventDefault();
  ev.stopPropagation();
  resting = false;
  if (ev.type === "pointerdown") addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); }, { capture: true, once: true });
  draw();
  if (ev.type === "keydown") app.querySelector("button")?.focus();
}
addEventListener("pointerdown", (ev) => { if (ev.target.type === "range") dragging = true; wake(ev); }, true);
for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => setTimeout(() => { dragging = false; if (waiting) { waiting = false; draw(); } }), true);
addEventListener("keydown", (ev) => {
  if (hub && resting) return wake(ev);
  stir();
  const at = document.activeElement;
  if (["Escape", "GoBack", "BrowserBack"].includes(ev.key) && view !== "plan") { ev.preventDefault(); return go("plan"); }
  if (!ev.key.startsWith("Arrow")) return;
  if (["ArrowLeft", "ArrowRight"].includes(ev.key) && (at?.type === "range" || (at?.id === "words" && at.value))) return;
  ev.preventDefault();
  const all = [...document.querySelectorAll("button, input")].filter((n) => n !== at && n.offsetParent);
  const box = (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const i = at && at !== document.body ? nearest(box(at), all.map(box), ev.key) : 0;
  all[i]?.focus();
  all[i]?.scrollIntoView({ block: "nearest" });
}, true);

let tickTimer;
function tick() {
  const now = new Date();
  for (const n of document.querySelectorAll("[data-now]")) n.textContent = n.dataset.now === "time" ? time() : date();
  // Move the resting clock a little every minute, so it never burns into the screen; dimmer at night.
  const m = now.getHours() * 60 + now.getMinutes();
  document.documentElement.style.setProperty("--dx", `${((m * 7) % 11) - 5}vw`);
  document.documentElement.style.setProperty("--dy", `${((m * 5) % 13) - 6}vh`);
  document.documentElement.classList.toggle("night", now.getHours() >= 22 || now.getHours() < 6);
  clearTimeout(tickTimer);
  tickTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
}

/** Ask the browser to keep the screen on, where it allows that (it needs https). */
async function stayAwake() {
  try { if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen"); } catch { /* the phone's own setting does it */ }
}
document.addEventListener("visibilitychange", stayAwake);

// ---------- starting ----------

function begin(Hub) {
  hub = new Hub({ onChange: drawSoon, onSignedOut: () => { hub = null; welcome(true); } });
  draw();
  hub.start();
  stir();
}

function welcome(found, problem) {
  app.className = "welcome-view";
  app.replaceChildren(el("div", {},
    el("h1", {}, "Your home, on one screen"),
    el("p", {}, problem || (found ? "Sign in once with your Home Assistant account. This screen will stay signed in." : "Home Assistant isn't running here yet, so there's nothing to control. You can still look around.")),
    found && el("button", { onclick: signIn }, "Sign in"),
    el("button", { class: found ? "quiet" : "", onclick: () => begin(SampleHome) }, "Try a sample home")));
}

tick();
stayAwake();
if (document.body.dataset.home === "sample") begin(SampleHome);
else if (await isHomeAssistant()) {
  try { (await finishSignIn()) ? begin(HomeAssistant) : welcome(true); } catch { welcome(true, "Sign-in didn't finish. Please try again."); }
} else welcome(false);
