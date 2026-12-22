// Puts the pages together: drawing, waking and resting, remotes, alarms, and starting up.
import { alerts, glow, left, nameOf, nearest, sayStep } from "./model.js";
import { finishSignIn, HomeAssistant, isHomeAssistant, signIn } from "./home-assistant.js";
import { SampleHome } from "./sample.js";
import { button, chime, date, el, me, readySound, S, time } from "./ui.js";
import { arrangeView, clock, glance, planView, playing, rooms, status, things } from "./plan.js";
import { roomView } from "./room.js";
import { stopTimer, todayView } from "./today.js";
import { askView } from "./ask.js";
import { routinesView } from "./routines.js";
import { setupView } from "./setup.js";

const app = document.getElementById("app"), over = document.getElementById("over");
const PAGES = { plan: planView, arrange: arrangeView, today: todayView, ask: askView, routines: routinesView, setup: setupView };

// ---------- drawing ----------

let dragging = false, waiting = false, drawnAs = "";
const typing = () => { const a = document.activeElement; return app.contains(a) && (a.tagName === "SELECT" || (a.tagName === "INPUT" && a.type !== "range")); };

/** Draw what's on screen now, keeping the focus, the scroll and any camera picture where they were. */
S.draw = function draw(around) {
  if (!S.hub) return;
  waiting = false;
  const key = document.activeElement?.dataset?.key, caret = document.activeElement?.type === "text" ? document.activeElement.selectionStart : null;
  const room = S.hub.home.rooms.find((r) => r.id === S.view);
  const as = S.resting ? "rest" : room ? "room" : PAGES[S.view] ? S.view : "plan";
  const scroll = as === drawnAs ? app.scrollTop : 0;
  const stay = new Map([...app.querySelectorAll("[data-stay]")].map((n) => [n.dataset.stay, n]));
  app.className = `${(drawnAs = as)}-view`;
  document.documentElement.classList.toggle("big", !!me.big);
  const fresh = (as === "rest" ? restView() : room && as === "room" ? roomView(room) : PAGES[as]()).filter(Boolean);
  if (around && renewAround(app, fresh, document.activeElement)) return alarms();
  app.replaceChildren(...fresh);
  for (const n of app.querySelectorAll("[data-stay]")) if (stay.has(n.dataset.stay)) n.replaceWith(stay.get(n.dataset.stay));
  app.scrollTop = scroll;
  if (key) {
    const again = app.querySelector(`[data-key="${CSS.escape(key)}"]`);
    again?.focus({ preventScroll: true });
    if (caret != null && again?.type === "text") again.setSelectionRange(caret, caret);
  }
  alarms();
};
/** Renew everything except the box being typed in, so the phone's keyboard stays open. */
function renewAround(old, fresh, box) {
  const holds = (n) => n.nodeType === 1 && (n.id === box.id || [...n.querySelectorAll("input, select")].some((x) => x.dataset.key === box.dataset.key));
  const keep = [...old.childNodes].find((n) => n.contains(box)), i = fresh.findIndex(holds);
  if (!box.dataset.key || !keep || i < 0) return false;
  for (const n of [...old.childNodes]) if (n !== keep) n.remove();
  keep.before(...fresh.slice(0, i));
  keep.after(...fresh.slice(i + 1));
  return keep === box || renewAround(keep, [...fresh[i].childNodes], box);
}
// News from the home waits while a finger is down, or the button being pressed would be swapped
// for a new one and the press lost.
let queued = false;
const drawSoon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (dragging) { waiting = true; alarms(); } else S.draw(typing()); }); } };
S.soon = drawSoon;

S.go = function go(to) {
  const from = S.view;
  S.view = to;
  S.draw();
  // Leave a remote's highlight somewhere sensible.
  (app.querySelector(to === "plan" ? `[data-key="go:${CSS.escape(from)}"], [data-key="room:${CSS.escape(from)}"]` : ".back"))?.focus({ preventScroll: true });
};

// ---------- resting ----------

let pictures = [], shown = null;
async function nextPicture() {
  shown = null;
  if (!S.resting || !me.photos || night()) return;
  if (!pictures.length) pictures = (await S.hub.photos()).sort(() => Math.random() - 0.5);
  shown = await pictures.pop()?.().catch(() => null);
  if (shown && S.resting) S.draw();
}
const night = () => { const h = new Date().getHours(); return me.nightFrom >= 0 && (h >= me.nightFrom || h < me.nightTo); };

function restView() {
  const lit = rooms().filter((r) => glow(things(r))).map((r) => r.name), song = playing(), art = song?.attr.entity_picture;
  return [
    shown && !night() && el("img", { class: "photo", src: shown, alt: "", "data-stay": shown }),
    el("div", { class: `rest${shown && !night() ? " over-photo" : ""}` }, art && !night() && !shown && el("img", { class: "cover", src: art, alt: "", onerror: (ev) => ev.target.remove() }),
      clock(), glance(), lit.length > 0 && !status() && el("p", { class: "note" }, `Lights on: ${lit.join(", ")}`))];
}

let restTimer;
function stir() {
  clearTimeout(restTimer);
  if (!me.restAfter) return;
  restTimer = setTimeout(() => {
    if (!over.hidden) return stir();
    document.activeElement?.blur?.();
    Object.assign(S, { resting: true, view: "plan", draft: {} });
    tick(); S.draw(); nextPicture();
  }, me.restAfter * 60_000);
}
function wake(ev) {
  readySound();
  stir();
  if (!S.resting) return;
  S.resting = false;
  if (over.hidden) {
    // The touch that wakes the screen shouldn't also press something.
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.type === "pointerdown") {
      const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
      addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", eat, true), 600);
    }
  }
  S.draw();
  if (ev.type === "keydown" && over.hidden) app.querySelector(".enter, button")?.focus();
}

// ---------- alarms: timers, messages, the doorbell and danger ----------

const seen = new Set(), spokenFor = new Set();
let bell = null, showing = "", ringing;
function alarms() {
  const { hub } = S, now = hub.now(), due = hub.shared.timers.filter((t) => t.end <= now), m = hub.shared.message;
  const danger = alerts(hub.states).filter((a) => a.urgent);
  for (const s of seen) if (s.startsWith("danger:") && !danger.some((a) => `danger:${a.text}` === s)) seen.delete(s); // so it can warn again
  const list = [
    ...danger.map((a) => ({ key: `danger:${a.text}`, title: a.text, note: "Check it now.", urgent: true, loud: true })),
    bell && { key: bell.key, title: "Someone's at the door", camera: bell.camera, note: nameOf(hub.states.get(bell.id)) },
    ...due.map((t) => ({ key: `timer:${t.id}`, title: t.label, note: "Time's up", loud: true, close: () => stopTimer(t.id) })),
    m && m.by !== me.id && now - m.at < 2 * 60_000 && { key: `message:${m.id}`, title: m.text, note: m.from ? `From ${m.from}` : null },
  ].filter((a) => a && !seen.has(a.key));

  // The screen that started a timer has the speakers say it, so it's only said once.
  for (const t of due) if (t.by === me.id && !spokenFor.has(t.id)) {
    spokenFor.add(t.id);
    if (me.sayTimers && now - t.end < 60_000) for (const s of hub.home.speakers.filter((x) => x.say)) hub.step(sayStep(s, `Time's up: ${t.label}`)).catch(() => {});
  }
  const top = list[0];
  if ((top?.key || "") === showing) return;
  showing = top?.key || "";
  clearInterval(ringing);
  over.hidden = !top;
  over.className = top?.urgent ? "urgent" : "";
  if (!top) return over.replaceChildren();
  const close = () => { seen.add(top.key); top.close?.(); stir(); alarms(); };
  const cam = top.camera && hub.states.get(top.camera);
  over.replaceChildren(el("div", {}, cam?.attr.access_token && el("img", { class: "camera", alt: "Door camera", src: `/api/camera_proxy_stream/${cam.id}?token=${cam.attr.access_token}` }),
    el("h2", {}, top.title), top.note && el("p", {}, top.note), button(top.loud ? "Stop" : "Close", close)));
  over.querySelector("button").focus();
  chime(2);
  if (top.loud) { let n = 0; ringing = setInterval(() => (++n < 60 ? chime(2) : clearInterval(ringing)), 3000); } // three minutes at most
}
function doorbell(id) {
  const key = `bell:${Date.now()}`;
  bell = { id, key, camera: S.hub.home.cameraOf(id) };
  alarms();
  setTimeout(() => { if (bell?.key === key) { bell = null; alarms(); } }, 60_000);
}

// ---------- touch and remotes ----------

addEventListener("pointerdown", (ev) => { dragging = true; wake(ev); }, true);
for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => setTimeout(() => { dragging = false; if (waiting) S.draw(typing()); }, 80), true);
addEventListener("keydown", (ev) => {
  if (S.hub && S.resting) return wake(ev);
  readySound();
  stir();
  const at = document.activeElement, area = over.hidden ? document : over;
  if (["Escape", "GoBack", "BrowserBack"].includes(ev.key)) {
    if (!over.hidden) { ev.preventDefault(); return over.querySelector("button")?.click(); }
    if (S.hub && S.view !== "plan") { ev.preventDefault(); return S.go(S.view === "arrange" ? "setup" : "plan"); }
  }
  if (!ev.key.startsWith("Arrow")) return;
  const across = ["ArrowLeft", "ArrowRight"].includes(ev.key);
  if (across && (at?.type === "range" || (at?.type === "text" && at.value) || at?.type === "time")) return;
  if (!across && ["time", "number"].includes(at?.type)) return;
  ev.preventDefault();
  const all = [...area.querySelectorAll("button, input, select, a")].filter((n) => n !== at && n.offsetParent);
  const box = (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const i = at && at !== document.body && area.contains(at) ? nearest(box(at), all.map(box), ev.key) : Math.max(0, all.findIndex((n) => n.matches(".enter")));
  all[i]?.focus();
  all[i]?.scrollIntoView({ block: "nearest" });
}, true);

// The phone's own Back goes back a page here instead of leaving.
history.replaceState("home", "");
history.pushState("page", "");
addEventListener("popstate", () => { history.pushState("page", ""); if (!over.hidden) over.querySelector("button")?.click(); else if (S.hub && S.view !== "plan") S.go(S.view === "arrange" ? "setup" : "plan"); });

// ---------- the clock ----------

let tickTimer;
function tick() {
  for (const n of document.querySelectorAll("[data-now]")) n.textContent = n.dataset.now === "time" ? time() : date();
  // Move the resting clock a little every minute, so it never burns into the screen; dimmer at night.
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
  document.documentElement.style.setProperty("--dx", `${((m * 7) % 11) - 5}vw`);
  document.documentElement.style.setProperty("--dy", `${((m * 5) % 13) - 6}vh`);
  document.documentElement.classList.toggle("night", night());
  if (S.resting && m % 2 === 0) nextPicture();
  if (m % 15 === 0) newVersion();
  clearTimeout(tickTimer);
  tickTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
}
setInterval(() => {
  if (!S.hub) return;
  for (const n of document.querySelectorAll("[data-left]")) n.textContent = left(n.dataset.left - S.hub.now());
  alarms();
}, 1000);

/** When a newer version has been installed, start it the next time nobody is using the screen. */
async function newVersion() {
  if (!window.homeVersion || !S.resting) return;
  try { const v = (await (await fetch("version.txt", { cache: "no-store" })).text()).trim(); if (/^v[\w-]+$/.test(v) && v !== window.homeVersion) location.reload(); } catch { /* next time */ }
}

/** Ask the browser to keep the screen on, where it allows that (it needs https). */
async function stayAwake() {
  try { if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen"); } catch { /* the phone's own setting does it */ }
}
document.addEventListener("visibilitychange", stayAwake);

// ---------- starting ----------

function begin(Kind) {
  S.hub = new Kind({ onChange: drawSoon, onDoorbell: doorbell, onSignedOut: () => { S.hub = null; welcome(true); } });
  S.draw();
  S.hub.start();
  stir();
}

function welcome(found, problem) {
  app.className = "welcome-view";
  app.replaceChildren(el("div", {},
    el("h1", {}, "Your home, on one screen"),
    el("p", {}, problem || (found ? "Sign in once with your Home Assistant account. This screen will stay signed in." : "Home Assistant isn't running here yet, so there's nothing to control. You can still look around.")),
    found && el("button", { class: "go", onclick: signIn }, "Sign in"),
    el("button", { class: found ? "quiet" : "", onclick: () => begin(SampleHome) }, "Try a sample home")));
}

tick();
stayAwake();
if (document.body.dataset.home === "sample") begin(SampleHome);
else if (await isHomeAssistant()) {
  try { (await finishSignIn()) ? begin(HomeAssistant) : welcome(true); } catch { welcome(true, "Sign-in didn't finish. Please try again."); }
} else welcome(false);
