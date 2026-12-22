// Small helpers every page uses, and what this one screen remembers.

const SAVED = "home-screen-settings";
const load = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };

/** Settings of this screen only. */
export const me = { id: Math.random().toString(36).slice(2, 8), name: "", big: false, restAfter: 1, photos: false, nightFrom: 22, nightTo: 6, sayTimers: true, ...load() };
export function remember(change) {
  Object.assign(me, change);
  try { localStorage.setItem(SAVED, JSON.stringify(me)); } catch { /* private browsing: it lasts until closed */ }
}

/** What the screen is showing. `draw`, `soon` and `go` are filled in by app.js. */
export const S = { hub: null, view: "plan", resting: false, draft: {}, draw() {}, soon() {}, go() {} };

/** Make an element. Text is always set as text, never as HTML. */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat(3).filter((x) => x != null && x !== false && x !== ""));
  return n;
}

const box = document.getElementById("toast");
let timer;
export function toast(text, undo) {
  box.replaceChildren(text, ...(undo ? [el("button", { onclick: () => { undo(); box.className = ""; } }, "Undo")] : []));
  box.className = "show";
  clearTimeout(timer);
  timer = setTimeout(() => (box.className = ""), undo ? 8000 : 4000);
}

/** Do something to the home and say so plainly if it fails. Returns the result, or false. */
export async function run(work, done) {
  try {
    const r = await work();
    if (done) toast(done);
    return r ?? true;
  } catch (e) {
    toast(e.message === "offline" ? "Not connected to your home right now. Try again in a moment." : `That didn't work: ${e.message}`);
    return false;
  }
}

export const button = (text, act, props = {}) => el("button", { type: "button", "data-key": text, onclick: act, ...props }, text);

/** A row of choices where one is picked. */
export const choose = (label, options, picked, pick) =>
  el("div", { class: "pick", role: "group", "aria-label": label }, options.map(([v, text]) =>
    button(text, () => pick(v), { "data-key": `${label}:${v}`, "aria-pressed": String(v === picked) })));

/** A text box or list that keeps what was typed when the page is redrawn. */
export function field(key, label, props = {}, options) {
  if (S.draft[key] == null) S.draft[key] = props.value ?? (options ? options[0]?.[0] : "");
  const keep = (ev) => (S.draft[key] = ev.target.value);
  const input = options
    ? el("select", { id: key, "data-key": key, onchange: (ev) => { keep(ev); S.draw(); } }, options.map(([v, t]) => el("option", { value: v, selected: v === S.draft[key] }, t)))
    : el("input", { autocomplete: "off", ...props, id: key, "data-key": key, value: S.draft[key], oninput: keep });
  return el("label", { class: "field", for: key }, el("span", {}, label), input);
}

export const slider = (key, label, value, set, min = 0, max = 100) => {
  const at = (v) => `${((v - min) / (max - min)) * 100}%`;
  return el("label", { class: "slide" }, el("span", {}, label),
    el("input", { type: "range", min, max, value, "data-key": `${key}:slide`, style: { "--at": at(value) },
      oninput: (ev) => ev.target.style.setProperty("--at", at(ev.target.value)), onchange: (ev) => set(Number(ev.target.value)) }));
};

export const toggle = (key, label, on, act) => el("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(!!on), "aria-label": label, "data-key": key, onclick: act }, el("i"));

export const page = (title, ...kids) => el("div", { class: "page" },
  el("header", {}, button("Back", () => S.go("plan"), { class: "back", "data-key": "back" }), el("h1", {}, title)), kids);

export const time = (d = new Date(), short) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(short ? {} : { hour12: true }) }).replace(short ? /^$/ : /\s?[ap]\.?m\.?/i, "");
export const date = () => new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

const SKY = { "clear-night": "Clear", partlycloudy: "Partly cloudy", "lightning-rainy": "Thunderstorms", "snowy-rainy": "Sleet", "windy-variant": "Windy", exceptional: "Unusual weather" };
export const sky = (s) => SKY[s] || (s ? s[0].toUpperCase() + s.slice(1).replace(/[-_]/g, " ") : "");

// ---------- sound and speech ----------

let audio;
/** Browsers only allow sound after a touch, so the first touch gets it ready. */
export function readySound() { try { audio ||= new AudioContext(); if (audio.state === "suspended") audio.resume(); } catch { /* no sound here */ } }
export function chime(times = 1) {
  if (!audio) return;
  for (let i = 0; i < times; i++) for (const [n, f] of [[0, 660], [1, 880]]) {
    const t = audio.currentTime + i * 0.7 + n * 0.18, o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.5);
  }
}
export function speak(text) { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } catch { /* it's on the screen anyway */ } }

/** Listen for one sentence. Only offered where the browser allows it, which needs a secure address. */
const Ear = window.isSecureContext && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const canListen = !!Ear;
export const listen = () => new Promise((ok, no) => {
  const ear = new Ear();
  ear.lang = navigator.language;
  ear.onresult = (ev) => ok(ev.results[0][0].transcript);
  ear.onerror = (ev) => no(new Error(ev.error === "not-allowed" ? "the microphone isn't allowed for this page" : "I didn't hear anything"));
  ear.onend = () => no(new Error("I didn't hear anything"));
  ear.start();
});
