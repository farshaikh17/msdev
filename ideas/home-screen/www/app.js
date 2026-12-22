// Puts the pages together: drawing, waking and resting, remotes, alarms, and starting up.
import { alarmDone, alarmDue, alerts, glow, left, nameOf, nearest, sayStep } from "./model.js";
import { finishSignIn, HomeAssistant, isHomeAssistant, signIn, signOut } from "./home-assistant.js";
import { SampleHome } from "./sample.js";
import { button, canListen, chime, date, el, me, readySound, S, small, time, toast, waitForName } from "./ui.js";
import { arrangeView, clock, glance, planView, playing, rooms, status, things } from "./plan.js";
import { roomView } from "./room.js";
import { stopTimer, todayView } from "./today.js";
import { handle, hearAndDo, talkView } from "./talk.js";
import { momentView } from "./moments.js";
import { houseView } from "./house.js";
import { connectView } from "./connect.js";
import { routinesView } from "./routines.js";
import { setupView } from "./setup.js";
import { ideasView, thingView } from "./thing.js";

const app = document.getElementById("app"), over = document.getElementById("over");
const PAGES = { plan: planView, arrange: arrangeView, today: todayView, talk: talkView, moment: momentView, house: houseView, connect: connectView, routines: routinesView, setup: setupView, ideas: ideasView, thing: thingView };

// ---------- drawing ----------

let dragging = false, waiting = false, drawnAs = "";
const typing = () => { const a = document.activeElement; return app.contains(a) && (["SELECT", "TEXTAREA"].includes(a.tagName) || (a.tagName === "INPUT" && a.type !== "range")); };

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
  const holds = (n) => n.nodeType === 1 && (n.id === box.id || [...n.querySelectorAll("input, select, textarea")].some((x) => x.dataset.key === box.dataset.key));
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

/** Where Back leads. */
const back = () => (S.view === "arrange" ? "setup" : (S.view === "thing" && S.from) || "plan");
S.go = function go(to) {
  if (["setup", "routines", "connect", "arrange", "ideas", "thing"].includes(to) && !trusted()) return S.guard().then((ok) => ok && go(to));
  const from = S.view;
  S.view = to;
  S.draw();
  // Leave a remote's highlight somewhere sensible.
  (app.querySelector(to === "plan" ? `[data-key="go:${CSS.escape(from)}"], [data-key="room:${CSS.escape(from)}"]` : ".back"))?.focus({ preventScroll: true });
};

/** Open Talk, and listen straight away where that's possible. */
S.talk = () => { if (S.resting) { S.resting = false; stir(); } S.go("talk"); if (canListen()) hearAndDo(); else document.getElementById("words")?.focus(); };

S.ask = (text) => { S.go("talk"); handle(text); };

/** This screen in its own small window: always on top where the browser can, or an ordinary little window. */
S.popOut = async () => {
  const address = `${location.origin}${location.pathname}?small${S.hub?.sample ? "&sample" : ""}`;
  try {
    const w = await documentPictureInPicture.requestWindow({ width: 400, height: 680 });
    w.document.body.style.margin = "0";
    const f = w.document.createElement("iframe");
    f.src = address; f.allow = "microphone; autoplay"; f.style.cssText = "border:0;width:100vw;height:100vh";
    w.document.body.append(f);
  } catch { if (!open(address, "home-screen", "popup,width=400,height=680")) toast("The browser blocked the window. Allow pop-ups for this page."); }
};

// ---------- the PIN ----------

let trustedUntil = 0;
const trusted = () => !S.hub?.shared.prefs.pin || Date.now() < trustedUntil;
/** Ask for the PIN if there is one. True when it's right, or was given in the last three minutes. */
S.guard = () => trusted() ? Promise.resolve(true) : new Promise((done) => {
  let typed = "", wrong = 0;
  const pin = S.hub.shared.prefs.pin, dots = el("p", { class: "dots", "aria-live": "polite" }), said = el("p", { class: "note" }, "Enter the PIN");
  const finish = (ok) => { if (ok) trustedUntil = Date.now() + 180_000; box.close(); box.remove(); done(ok); };
  const press = (k) => {
    if (wrong >= 5) return;
    typed = k === "back" ? typed.slice(0, -1) : typed + k;
    if (typed.length === pin.length) {
      if (typed === pin) return finish(true);
      typed = ""; wrong += 1; forgot.hidden = false; said.textContent = wrong < 5 ? "That's not it. Try again." : "Wait 30 seconds.";
      if (wrong >= 5) setTimeout(() => { wrong = 0; said.textContent = "Enter the PIN"; }, 30_000);
    }
    dots.textContent = "●".repeat(typed.length) + "○".repeat(pin.length - typed.length);
  };
  // Signing in again with the home's password proves who you are, and opens Setup for a new PIN.
  const forgot = button("Forgot it? Sign in again", async () => { if (S.hub.sample) return finish(true); await signOut(); location.reload(); }, { class: "quiet", hidden: true });
  const box = el("dialog", { class: "pin", oncancel: (ev) => { ev.preventDefault(); finish(false); }, onkeydown: (ev) => { if (/^\d$/.test(ev.key)) press(ev.key); else if (ev.key === "Backspace") { ev.preventDefault(); press("back"); } } },
    said, dots, el("div", {}, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => button(`${n}`, () => press(`${n}`))), button("Cancel", () => finish(false), { class: "quiet" }), button("0", () => press("0")), button("⌫", () => press("back"), { class: "quiet", "aria-label": "Delete" })), forgot);
  press("back");
  document.body.append(box);
  box.showModal();
});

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
  if (!me.restAfter || small) return; // a window on a laptop has nothing to rest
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

const seen = new Set(), spokenFor = new Set(), doing = new Set();
// Screens wait different times, so only one of them picks up what another left, or what an AI app asked for.
const myTurn = Math.random() * 6000;
/** Things asked for later are done by the screen that was asked, or by any other if that one is gone. */
async function doLater(t) {
  if (doing.has(t.id)) return;
  doing.add(t.id);
  await S.hub.save("timers", S.hub.shared.timers.filter((x) => x.id !== t.id)).catch(() => {});
  if (S.hub.now() - t.end < 10 * 60_000) handle(t.text, false, t.by === "ai");
}
let bell = null, showing = "", ringing;
function alarms() {
  const { hub } = S, now = hub.now(), past = hub.shared.timers.filter((t) => t.end <= now), due = past.filter((t) => !t.text), m = hub.shared.message;
  const danger = alerts(hub.states).filter((a) => a.urgent);
  for (const s of seen) if (s.startsWith("danger:") && !danger.some((a) => `danger:${a.text}` === s)) seen.delete(s); // so it can warn again
  if (hub.online) for (const t of past) if (t.text && (t.by === me.id || now - t.end > (t.by === "ai" ? 1000 : 15_000) + myTurn)) doLater(t);
  const clockNow = new Date(now), awake = hub.shared.alarms.filter((a) => alarmDue(a, clockNow));
  const list = [
    ...danger.map((a) => ({ key: `danger:${a.text}`, title: a.text, note: "Check it now.", urgent: true, loud: true })),
    bell && { key: bell.key, title: "Someone's at the door", camera: bell.camera, note: nameOf(hub.states.get(bell.id)) },
    ...due.map((t) => ({ key: `timer:${t.id}`, title: t.label, note: "Time's up", loud: true, close: () => stopTimer(t.id) })),
    ...awake.map((a) => ({ key: `alarm:${a.id}:${clockNow.toDateString()}`, title: a.label, note: time(clockNow, true), loud: true,
      close: () => hub.save("alarms", alarmDone(hub.shared.alarms, a.id, clockNow)), again: () => hub.save("timers", [...hub.shared.timers, { id: `${Date.now()}`, label: a.label, end: hub.now() + 9 * 60_000, by: me.id }]) })),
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
    el("h2", {}, top.title), top.note && el("p", {}, top.note), button(top.loud ? "Stop" : "Close", close), top.again && button("Nine more minutes", () => { top.again(); close(); }, { class: "again" })));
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
  const dialog = document.querySelector("dialog[open]");
  const at = document.activeElement, area = dialog || (over.hidden ? document : over);
  if (dialog && ev.key === "Escape") return;
  if (["Escape", "GoBack", "BrowserBack"].includes(ev.key)) {
    if (!over.hidden) { ev.preventDefault(); return over.querySelector("button")?.click(); }
    if (S.hub && S.view !== "plan") { ev.preventDefault(); return S.go(back()); }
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
addEventListener("popstate", () => { history.pushState("page", ""); if (!over.hidden) over.querySelector("button")?.click(); else if (S.hub && S.view !== "plan") S.go(back()); });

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
  waitForName(me.handsFree && !S.hearing, (text) => { S.resting = false; stir(); if (text) { S.go("talk"); handle(text, true); } else { chime(1); S.talk(); } });
}, 1000);
// Kiosk apps can see someone walk up.
const nearby = () => { stir(); if (S.resting) { S.resting = false; S.draw(); } };
for (const what of ["motion", "face", "proximity", "wakeword"]) addEventListener(`kiosksatellite:${what}`, nearby);
window.homeNearby = nearby;
try { window.fully?.bind("onMotion", "homeNearby()"); } catch { /* not that app */ }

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
document.documentElement.classList.toggle("small", small);
const fresh = new URLSearchParams(location.search);
if (fresh.has("code")) trustedUntil = Date.now() + 300_000;
if (document.body.dataset.home === "sample" || fresh.has("sample")) begin(SampleHome);
else if (await isHomeAssistant()) {
  try { (await finishSignIn()) ? begin(HomeAssistant) : welcome(true); } catch { welcome(true, "Sign-in didn't finish. Please try again."); }
} else welcome(false);
