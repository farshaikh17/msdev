// Small helpers every page uses, and what this one screen remembers.

import { icon } from "./icons.js";
import { hear } from "./morph.js";

const SAVED = "home-screen-settings";
const load = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };

/** The screen on the wall runs in our own Android app, or on the phone that is the server. It rests and shows the clock; people's own phones and laptops don't. */
export const shell = window.HomeShell || null;
export const wall = !!shell || ["localhost", "127.0.0.1"].includes(location.hostname) || document.body.dataset.home === "sample";

/** Settings of this screen only. */
export const me = { id: Math.random().toString(36).slice(2, 8), name: "", big: false, restAfter: wall ? 1 : 0, face: "glow", room: "", lang: "", talkBack: true, handsFree: false, photos: false, nightFrom: 22, nightTo: 6, sayTimers: true, ...load() };
export function remember(change) {
  Object.assign(me, change);
  try { localStorage.setItem(SAVED, JSON.stringify(me)); } catch { /* private browsing: it lasts until closed */ }
}

/** What the screen is showing. `draw`, `soon` and `go` are filled in by app.js. */
export const S = { hub: null, view: "home", trail: [], resting: false, draft: {}, draw() {}, soon() {}, go() {}, back() {}, talk() {}, guard: async () => true };

/** A small window, on a laptop: everything the phone has, in a narrow column. Remembered through signing in. */
const asked = new URLSearchParams(location.search).has("small") || location.hash === "#small";
try { if (asked) sessionStorage.setItem("home-screen-small", "1"); } catch { /* no storage */ }
export const small = asked || (() => { try { return sessionStorage.getItem("home-screen-small") === "1"; } catch { return false; } })();

/** Make an element. Text is always set as text, never as HTML. */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) { (n._on ||= {})[k.slice(2)] = v; n.addEventListener(k.slice(2), hear); }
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

/** A round button that is only a picture, with its words for people who can't see it. */
export const round = (name, label, act, props = {}) => el("button", { type: "button", class: "round", "data-key": label, "aria-label": label, onclick: act, ...props }, icon(name));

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

/** A line to copy into another app. */
export const copyLine = (label, text) => el("div", { class: "copy" }, el("label", { class: "field" }, el("span", {}, label), el("input", { readonly: true, value: text, "data-key": `text:${label}`, onfocus: (ev) => ev.target.select() })),
  button("Copy", async (ev) => { ev.target.parentNode.querySelector("input").select(); try { await navigator.clipboard.writeText(text); } catch { document.execCommand("copy"); } toast("Copied"); }, { "data-key": `copy:${label}`, "aria-label": `Copy the ${label.toLowerCase()}` }));

export const page = (title, ...kids) => el("div", { class: "page" },
  el("header", {}, round("back", "Back", () => S.back(), { class: "round back", "data-key": "back" }), el("h1", {}, title), S.view !== "talk" && round("mic", "Talk", () => S.talk(), { class: "round talk", "data-key": "go:talk" })), kids);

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
/** Say something through this screen: with the browser's voice, or Home Assistant's if the browser has none. */
export function speak(text) {
  if (shell) return shell.say(text, me.lang || navigator.language);
  if (window.speechSynthesis?.getVoices().length || !S.hub?.info.mouth) {
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); if (me.lang) u.lang = me.lang; speechSynthesis.speak(u); return; } catch { /* no voice here */ }
  }
  if (S.hub?.info.mouth) S.hub.say(text).catch(() => {}); // it's on the screen anyway
}
export const hush = () => { try { shell?.hush(); speechSynthesis.cancel(); } catch { /* it wasn't speaking */ } };

/** Listening needs a secure address (localhost counts). It uses the browser's own ears, or else Home Assistant's. */
const Ear = window.isSecureContext && !shell && (window.SpeechRecognition || window.webkitSpeechRecognition);
const mic = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
export const canListen = () => !!shell?.canHear() || !!Ear || (mic && !!S.hub?.info.ears);
export const hasEar = !!Ear;
let quit = () => {};
/** Stop listening without doing anything. */
export const stopListening = () => quit();
export const listen = (onPart = () => {}) => {
  hush();
  waitForName(false);
  if (shell?.canHear()) return new Promise((ok, no) => {
    window.homeHeard = (kind, text) => { if (kind === "part") onPart(text); else if (kind === "done" && text) ok(text); else no(new Error(kind === "error" && text ? text : "I didn't hear anything")); };
    quit = () => { no(new Error("stopped")); shell.stopHearing(); };
    shell.hear(me.lang || navigator.language);
  });
  if (!Ear) return S.hub.hear((stop) => (quit = stop));
  return new Promise((ok, no) => {
    const ear = new Ear();
    ear.lang = me.lang || navigator.language;
    ear.interimResults = true;
    ear.onresult = (ev) => { const r = ev.results[ev.results.length - 1]; r.isFinal ? ok(r[0].transcript) : onPart(r[0].transcript); };
    ear.onerror = (ev) => no(new Error({ "not-allowed": "the microphone isn't allowed for this page", network: "listening needs the internet" }[ev.error] || "I didn't hear anything"));
    ear.onend = () => no(new Error("I didn't hear anything"));
    quit = () => { no(new Error("stopped")); ear.abort(); };
    ear.start();
  });
};

/** Keep an ear open for "hey home". Whatever follows it in the same breath is the command. */
let waiting = null;
export function waitForName(on, heard) {
  if (!Ear || !on) { const e = waiting; waiting = null; e?.abort(); return; }
  if (waiting) return;
  const ear = (waiting = new Ear());
  ear.lang = me.lang || navigator.language;
  ear.continuous = true;
  ear.onresult = (ev) => {
    const r = ev.results[ev.results.length - 1], m = r.isFinal && r[0].transcript.match(/\b(?:hey|ok|okay|hi) home\b[, ]*(.*)$/i);
    if (m) { waiting = null; ear.abort(); heard(m[1].trim()); }
  };
  let barred = false;
  ear.onerror = (ev) => { if (ev.error === "not-allowed") barred = true; };
  ear.onend = () => { if (waiting !== ear) return; waiting = null; if (!barred) setTimeout(() => waitForName(me.handsFree, heard), 1000); };
  try { ear.start(); } catch { waiting = null; }
}

/** A text box for several lines. */
export const area = (key, label, props = {}) => el("label", { class: "field", for: key }, el("span", {}, label), Object.assign(el("textarea", { rows: 4, ...props, id: key, "data-key": key, oninput: (ev) => (S.draft[key] = ev.target.value) }), { value: S.draft[key] || "" }));

/** Away from home, or on any https address, pictures are taken one at a time: a live stream can't come through the home link. */
export const far = location.protocol === "https:";
export const cameraPicture = (e, alt) => el("img", { class: "camera", alt, "data-k": `cam:${e.id}`, ...(far ? { "data-still": `/api/camera_proxy/${e.id}?token=${e.attr.access_token}`, src: `/api/camera_proxy/${e.id}?token=${e.attr.access_token}&at=${Math.floor(Date.now() / 6000)}` } : { src: `/api/camera_proxy_stream/${e.id}?token=${e.attr.access_token}` }) });
