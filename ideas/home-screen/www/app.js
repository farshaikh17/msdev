// Puts the pages together: drawing, waking and resting, remotes, alarms, and starting up.
import { alarmDone, alarmDue, alerts, left, nameOf, nearest, sayStep } from "./model.js";
import { finishSignIn, HomeAssistant, isHomeAssistant, signIn, signOut } from "./home-assistant.js";
import { SampleHome } from "./sample.js";
import { button, cameraPicture, canListen, chime, el, field, me, readySound, remember, round, S, shell, small, stopListening, time, toast, wall, waitForName } from "./ui.js";
import { icon } from "./icons.js";
import { patch } from "./morph.js";
import { arrangeView, planLeaf } from "./plan.js";
import { homeLeaf, kindView, SKIES, status } from "./home.js";
import { facesNow, lampColours, nextPicture, NOW, restView } from "./rest.js";
import { roomView } from "./room.js";
import { stopTimer, todayLeaf } from "./today.js";
import { handle, hearAndDo, talkView } from "./talk.js";
import { momentView } from "./moments.js";
import { houseLeaf } from "./house.js";
import { connectView } from "./connect.js";
import { smartLifeView } from "./smartlife.js";
import { routinesView } from "./routines.js";
import { setupView } from "./setup.js";
import { ideasView, thingView } from "./thing.js";

const app = document.getElementById("app"), over = document.getElementById("over");
const PAGES = { arrange: arrangeView, talk: talkView, moment: momentView, connect: connectView, routines: routinesView, setup: setupView, ideas: ideasView, thing: thingView, kind: kindView, smartlife: smartLifeView };
/** The pages you swipe between. */
const LEAVES = [["home", "Home", homeLeaf], ["plan", "Rooms", planLeaf], ["today", "Today", todayLeaf], ["house", "House", houseLeaf]];
const leafAt = (v = S.view) => LEAVES.findIndex(([id]) => id === v);

// ---------- drawing ----------

let dragging = false, waiting = false, allLeaves = true;

function top() {
  const w = S.hub.home.weather && S.hub.states.get(S.hub.home.weather);
  return [
    el("header", { class: "top", "data-k": "top" },
      el("button", { type: "button", class: "now-time", "data-key": "rest", "aria-label": "Show the clock", onclick: () => { stopListening(); S.hearing = false; rest(); } }, el("time", { "data-now": "time" }, time()), w?.attr.temperature != null && el("span", {}, icon(SKIES[w.state] || "cloud"), `${Math.round(w.attr.temperature)}°`)),
      status() && el("span", { class: "status" }, status()),
      el("div", { class: "tools" }, round("gear", "Setup", () => S.go("setup"), { "data-key": "go:setup" }), round("mic", "Talk", () => S.talk(), { class: "round talk", "data-key": "go:talk" }))),
    el("nav", { class: "tabs", "data-k": "tabs", style: { "--n": LEAVES.length } }, LEAVES.map(([id, name]) => el("button", { type: "button", "data-key": `go:${id}`, "aria-current": S.view === id ? "page" : null, onclick: () => S.go(id) }, icon({ home: "home", plan: "rooms", today: "today", house: "house" }[id]), name))),
  ];
}
function pager() {
  const at = leafAt();
  return el("div", { class: "pager", "data-k": "pager", onscroll: swiped }, LEAVES.map(([id, name, draw], i) =>
    el("section", { class: `leaf leaf-${id}`, "data-k": `leaf:${id}`, "aria-label": name, "data-asis": allLeaves || i === at ? null : "" }, (allLeaves || i === at) && [
      // A small window on a laptop starts with somewhere to type.
      id === "home" && small && el("form", { class: "ask", onsubmit: (ev) => { ev.preventDefault(); const text = S.draft.words.trim(); if (text) { S.draft.words = ""; S.ask(text); } } }, field("words", "Ask for anything", { placeholder: "Turn off the lights", enterkeyhint: "send" }), el("button", { class: "round go", "data-key": "send", "aria-label": "Ask" }, icon("send"))),
      draw()])));
}

/** Draw what's on screen now. Only what changed is touched. */
S.draw = function draw() {
  if (!S.hub) return;
  waiting = false;
  const room = S.hub.home.rooms.find((r) => r.id === S.view), key = document.activeElement?.dataset?.key;
  if (!S.resting && !room && !PAGES[S.view] && leafAt() < 0) S.view = "home";
  const leaf = !S.resting && !room && leafAt() >= 0, name = S.resting ? "rest" : leaf ? "leaves" : room ? "room" : S.view;
  const fresh = app.dataset.as !== name;
  if (fresh) allLeaves = true;
  app.dataset.as = name;
  app.className = `${name}-view`;
  const root = document.documentElement, lamps = lampColours();
  root.classList.toggle("big", !!me.big);
  root.classList.toggle("lamps", !!lamps);
  if (lamps) { root.style.setProperty("--a", `rgb(${lamps[0]})`); root.style.setProperty("--b", `rgb(${lamps[1]})`); }
  const view = room ? roomView(room) : PAGES[S.view];
  patch(app, (S.resting ? restView() : leaf ? [...top(), pager()] : [el("div", { class: "view", "data-k": `view:${room ? `room:${room.id}` : S.view}` }, room ? view : view())]).filter(Boolean));
  if (leaf && fresh) settle();
  if (S.resting && (fresh || !faceTimer)) toFace();
  allLeaves = false;
  if (key && document.activeElement === document.body) app.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  alarms();
};
// News from the home waits while a finger is down, so nothing moves under it.
let queued = false;
const drawSoon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (dragging) { waiting = true; alarms(); } else S.draw(); }); } };
S.soon = drawSoon;

// ---------- moving between pages ----------

const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Let the browser glide from how things were to how they are after `act`. */
function glide(how, act) {
  if (!document.startViewTransition || still.matches || document.hidden || small) return act();
  document.documentElement.dataset.move = how;
  const t = document.startViewTransition(act), done = () => { if (document.documentElement.dataset.move === how) delete document.documentElement.dataset.move; };
  t.ready.catch(() => {}); t.updateCallbackDone.catch((e) => console.error(e)); t.finished.then(done, done);
}

let aim = null, aimTimer, turning = 0;
const pagerNow = () => app.querySelector(".pager");
/** Put the pager on the right page at once. */
function settle() { const p = pagerNow(); if (p) { turning = Date.now(); p.scrollTo({ left: Math.max(0, leafAt()) * p.clientWidth, behavior: "instant" }); } }
/** A finger moved the pages: follow it. */
function swiped(ev) {
  const p = ev.currentTarget, i = Math.round(p.scrollLeft / p.clientWidth), id = LEAVES[i]?.[0];
  if (!id || performance.now() < quietUntil) return;
  if (!swiped.fresh) { swiped.fresh = true; allLeaves = true; drawSoon(); }
  clearTimeout(swiped.timer);
  swiped.timer = setTimeout(() => (swiped.fresh = false), 1500);
  if (aim != null) { if (i !== aim) return; aim = null; }
  if (S.view !== id && leafAt() >= 0) { S.view = id; S.trail = []; drawSoon(); }
}
let quietUntil = 0;
// Turning the phone changes the width of every page. Stay on the same one.
addEventListener("resize", () => { quietUntil = performance.now() + 400; settle(); toFace(); requestAnimationFrame(() => { settle(); toFace(); }); });

/** Where Back leads. */
S.back = () => { const to = S.trail.pop() || "home"; S.go(to, true); };
S.go = function go(to, back) {
  if (S.view === "talk" && to !== "talk" && S.hearing) stopListening();
  if (["setup", "routines", "connect", "smartlife", "arrange", "ideas", "thing"].includes(to) && !trusted() && !(to === "thing" && back)) return S.guard().then((ok) => ok && go(to, back));
  const from = S.view, leaf = leafAt(to) >= 0, slide = leaf && leafAt(from) >= 0 && pagerNow();
  if (!back) S.trail = leaf ? [] : from === to ? S.trail : [...S.trail, from].slice(-8);
  if (from === to && !slide) return S.draw();
  S.view = to;
  if (slide) {
    aim = leafAt(to); allLeaves = true; 
    clearTimeout(aimTimer); aimTimer = setTimeout(() => (aim = null), 800);
    const p = pagerNow(), was = p.scrollLeft;
    S.draw();
    p.scrollTo({ left: was, behavior: "instant" });
    p.scrollTo({ left: aim * p.clientWidth, behavior: still.matches ? "instant" : "smooth" });
    return;
  }
  glide(back || leaf ? "back" : to === "talk" ? "talk" : "in", () => {
    S.draw();
    const v = app.querySelector(".view");
    if (v && !back) v.scrollTop = 0;
    // Leave a remote's highlight somewhere sensible.
    (leaf ? app.querySelector(`[data-key="more:${CSS.escape(from)}"], [data-key="room:${CSS.escape(from)}"], [data-key="go:${CSS.escape(from)}"]`) : app.querySelector(".back"))?.focus({ preventScroll: true });
  });
};

/** Open Talk, and listen straight away where that's possible. */
S.talk = () => { if (S.resting) { S.resting = false; stir(); } if (S.view !== "talk") S.go("talk"); if (canListen()) hearAndDo(); else setTimeout(() => document.getElementById("words")?.focus(), 60); };

S.ask = (text) => { if (S.view !== "talk") S.go("talk"); handle(text); };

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

const night = () => { const h = new Date().getHours(); return me.nightFrom >= 0 && (h >= me.nightFrom || h < me.nightTo); };

let restTimer;
function stir() {
  clearTimeout(restTimer);
  if (!me.restAfter || small) return;
  restTimer = setTimeout(rest, me.restAfter * 60_000);
}
function rest() {
  if (!over.hidden || S.hearing) return stir();
  document.activeElement?.blur?.();
  document.querySelector("dialog[open]")?.dispatchEvent(new Event("cancel"));
  glide("rest", () => { Object.assign(S, { resting: true, view: "home", trail: [], draft: {} }); tick(); S.draw(); });
  shell?.dim(night() ? 0.02 : -1);
  if (me.photos && !night()) nextPicture();
}
/** Open the home from the clock. */
function rise() {
  S.resting = false;
  shell?.dim(-1);
  stir();
  glide("wake", () => S.draw());
}
let faceTimer;
/** Bring the chosen clock face into view. */
function toFace() { const f = app.querySelector(".faces"); if (f) f.scrollTo({ left: f.dataset.at * f.clientWidth, behavior: "instant" }); }
app.addEventListener("scroll", (ev) => {
  const f = ev.target;
  if (!f.classList?.contains("faces") || performance.now() < quietUntil) return;
  clearTimeout(faceTimer);
  faceTimer = setTimeout(() => { const face = facesNow()[Math.round(f.scrollLeft / f.clientWidth)]; if (face && face !== me.face) { remember({ face }); if (face === "photo") nextPicture(); S.draw(); } }, 120);
}, true);
/** Any touch keeps the screen up. On the clock, a tap opens the home and a swipe changes the face. */
function wake(ev) { readySound(); if (!S.resting) stir(); else if (ev.type === "keydown") {
  const all = facesNow(), i = all.indexOf(me.face), step = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
  ev.preventDefault(); ev.stopPropagation();
  if (step) { remember({ face: all[(Math.max(0, i) + step + all.length) % all.length] }); return S.draw(); }
  rise();
} }
app.addEventListener("click", (ev) => { if (S.resting) { ev.stopPropagation(); ev.preventDefault(); rise(); } }, true);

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
  over.replaceChildren(el("div", {}, cam?.attr.access_token && cameraPicture(cam, "Door camera"),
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
for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => setTimeout(() => { dragging = false; if (waiting) S.draw(); }, 80), true);
addEventListener("keydown", (ev) => {
  if (S.hub && S.resting) return wake(ev);
  readySound();
  stir();
  const dialog = document.querySelector("dialog[open]");
  const at = document.activeElement, area = dialog || (over.hidden ? document : over);
  if (dialog && ev.key === "Escape") return;
  if (["Escape", "GoBack", "BrowserBack"].includes(ev.key)) {
    if (!over.hidden) { ev.preventDefault(); return over.querySelector("button")?.click(); }
    if (S.hub && S.view !== "home") { ev.preventDefault(); return S.back(); }
  }
  if (!ev.key.startsWith("Arrow")) return;
  const across = ["ArrowLeft", "ArrowRight"].includes(ev.key);
  if (across && (at?.type === "range" || (at?.type === "text" && at.value) || at?.type === "time")) return;
  if (!across && ["time", "number"].includes(at?.type)) return;
  ev.preventDefault();
  const all = [...area.querySelectorAll("button, input, select, a")].filter((n) => n !== at && n.offsetParent && !n.closest("[aria-hidden]"));
  const box = (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const i = at && at !== document.body && area.contains(at) ? nearest(box(at), all.map(box), ev.key) : Math.max(0, all.findIndex((n) => n.matches(".enter")));
  all[i]?.focus();
  all[i]?.scrollIntoView({ block: "nearest" });
}, true);

// The phone's own Back goes back a page here instead of leaving.
history.replaceState("home", "");
history.pushState("page", "");
addEventListener("popstate", () => { history.pushState("page", ""); if (!over.hidden) over.querySelector("button")?.click(); else if (S.resting) rise(); else if (S.hub && S.view !== "home") S.back(); });

// ---------- the clock ----------

let tickTimer;
/** Which sky the pages sit under. The sun decides when Home Assistant knows it, or else the hour. */
function sky(m) {
  const sun = S.hub?.states.get("sun.sun"), high = sun?.attr.elevation ?? (m < 360 || m > 1140 ? -20 : m < 480 || m > 1050 ? 3 : 40);
  return high > 12 ? "day" : high > -8 ? (m < 720 ? "dawn" : "dusk") : "night";
}
function tick() {
  for (const n of document.querySelectorAll("[data-now]")) n.textContent = NOW[n.dataset.now]();
  // Move the resting clock a little every minute, so it never burns into the screen; dimmer at night.
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
  const root = document.documentElement;
  root.style.setProperty("--dx", `${(((m * 7) % 11) - 5) * 0.3}vw`);
  root.style.setProperty("--dy", `${(((m * 5) % 13) - 6) * 0.3}vh`);
  root.classList.toggle("night", night());
  root.dataset.sky = sky(m);
  if (S.resting) { S.draw(); if (m % 2 === 0 && me.photos && me.face === "photo" && !night()) nextPicture(); }
  if (S.resting || !wall) newVersion();
  clearTimeout(tickTimer);
  tickTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
}
setInterval(() => {
  if (!S.hub) return;
  for (const n of document.querySelectorAll("[data-left]")) n.textContent = left(n.dataset.left - S.hub.now());
  if (Date.now() % 6000 < 1000) for (const n of document.querySelectorAll("[data-still]")) n.src = `${n.dataset.still}&at=${Math.floor(Date.now() / 6000)}`;
  alarms();
  waitForName(me.handsFree && !S.hearing, (text) => { if (S.resting) rise(); if (text) { S.go("talk"); handle(text, true); } else { chime(1); S.talk(); } });
}, 1000);
// Kiosk apps can see someone walk up.
const nearby = () => { if (S.resting) rise(); else stir(); };
for (const what of ["motion", "face", "proximity", "wakeword"]) addEventListener(`kiosksatellite:${what}`, nearby);
window.homeNearby = nearby;
try { window.fully?.bind("onMotion", "homeNearby()"); } catch { /* not that app */ }

/** When a newer version has been installed, start it the next time nobody is using the screen. */
async function newVersion() {
  if (!window.homeVersion || (!S.resting && !document.hidden)) return;
  try { const v = (await (await fetch("version.txt", { cache: "no-store" })).text()).trim(); if (/^v[\w-]+$/.test(v) && v !== window.homeVersion) location.reload(); } catch { /* next time */ }
}

/** Ask the browser to keep the screen on, where it allows that (it needs https). */
async function stayAwake() {
  try { if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen"); } catch { /* the phone's own setting does it */ }
}
document.addEventListener("visibilitychange", () => { stayAwake(); if (!wall) newVersion(); });

// ---------- starting ----------

function begin(Kind) {
  S.hub = new Kind({ onChange: drawSoon, onDoorbell: doorbell, onSignedOut: () => { S.hub = null; welcome(true); } });
  S.draw();
  S.hub.start();
  stir();
}

function welcome(found, problem) {
  delete app.dataset.as;
  app.className = "welcome-view";
  app.replaceChildren(el("div", {},
    el("h1", {}, "Your home, on one screen"),
    el("p", {}, problem || (found === "new" ? "Your home's server is running. Start by making your account: a name and a password that only you know." : found ? "Sign in once with your Home Assistant account. This screen will stay signed in." : "Home Assistant isn't running here yet, so there's nothing to control. You can still look around.")),
    found && el("button", { class: "go", onclick: found === "new" ? () => (location.href = "/onboarding.html") : signIn }, found === "new" ? "Create your account" : "Sign in"),
    el("button", { class: found ? "quiet" : "", onclick: () => begin(SampleHome) }, "Try a sample home")));
}

tick();
stayAwake();
document.documentElement.classList.toggle("small", small);
document.documentElement.classList.toggle("wall", wall);
const fresh = new URLSearchParams(location.search);
if (fresh.has("code")) trustedUntil = Date.now() + 300_000;
if (document.body.dataset.home === "sample" || fresh.has("sample")) begin(SampleHome);
else {
  const server = await isHomeAssistant();
  if (server === true) {
    try { (await finishSignIn()) ? begin(HomeAssistant) : welcome(true); } catch { welcome(true, "Sign-in didn't finish. Please try again."); }
  } else welcome(server);
}
