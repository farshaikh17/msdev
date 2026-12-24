// Walks through the sample home in a real browser, as a phone, a projector with a remote, and an upright phone.
// Needs Playwright with Chromium. Pictures go to the folder named in SHOTS, if given.
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");
const www = path.join(__dirname, "../www"), shots = process.env.SHOTS;
const types = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2", json: "application/json", png: "image/png" };
const server = http.createServer((q, r) => {
  const f = path.join(www, path.normalize(q.url.split("?")[0]) === "/" ? "index.html" : path.normalize(q.url.split("?")[0]));
  if (!f.startsWith(www) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": types[f.split(".").pop()] || "text/plain" }).end(fs.readFileSync(f));
});
server.listen(0, async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async (width, height, settings, query = "") => {
    const c = await browser.newContext({ viewport: { width, height }, locale: "en-IN", reducedMotion: "reduce", deviceScaleFactor: Number(process.env.SCALE || 1) }), p = await c.newPage();
    c.setDefaultTimeout(6000);
    if (settings) await c.addInitScript((s) => localStorage.setItem("home-screen-settings", JSON.stringify(s)), settings);
    await p.clock.install({ time: new Date("2026-12-22T19:12:00") });
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`http://localhost:${server.address().port}/${query}`);
    if (!query) await p.getByRole("button", { name: "Try a sample home" }).click();
    await p.waitForSelector(".tile");
    return p;
  };
  const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png`, style: "#toast { display: none; }" });
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const typing = async (p) => { const b = btn(p, "Type instead"); if (await b.count()) await b.click({ timeout: 800 }).catch(() => {}); await p.locator("#words").waitFor(); };
  const say = async (p, text, want) => { await p.locator("#words").fill(text); await p.locator("[data-key=send]").click(); await until(() => p.locator(".talked li").first().innerText(), want, text); };
  const sum = (p, room) => p.locator(".room", { hasText: room }).locator(".sum").innerText();
  const tab = async (p, name) => { await btn(p, name).click(); await p.locator(`[aria-current=page]`, { hasText: name }).waitFor(); };
  const tileOf = (p, id) => p.locator(`[data-key="tile:${id}"]`);
  const fits = async (p, what) => { const [x, y] = await p.evaluate(() => { const at = [...document.querySelectorAll(".leaf, .view, .face")].find((n) => Math.abs(n.getBoundingClientRect().left) < 2); return [at.scrollWidth - at.clientWidth, at.scrollHeight - at.clientHeight]; }); assert.ok(x <= 0, `${what} is ${x}px too wide`); return y; };
  const until = async (f, want, what) => { let got; for (let i = 0; i < 40; i++) { got = await f(); if (want instanceof RegExp ? want.test(got) : got === want) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`${what}: wanted ${want}, got ${got}`); };
  const parts = {
  async "rooms and today"() {
    const p = await open(915, 412);
    await shot(p, "home"); assert.ok(await fits(p, "Home") <= 0, "the first page needs scrolling on a phone");
    // a touch switches a tile at once, holding it opens the rest
    const plug = tileOf(p, "switch.projector"); await plug.click(); await until(() => plug.getAttribute("aria-pressed"), "true", "a touch switches it");
    const box = await plug.boundingBox(); await p.mouse.move(box.x + 50, box.y + 30); await p.mouse.down(); await p.clock.runFor(600); await p.mouse.up();
    await p.getByRole("heading", { name: "Projector plug" }).waitFor(); await shot(p, "thing"); await btn(p, "Back").click(); assert.equal(await plug.getAttribute("aria-pressed"), "true", "holding doesn't switch");
    await tab(p, "Rooms"); await shot(p, "plan"); assert.ok(await fits(p, "Plan") <= 0, "the plan needs scrolling on a phone");
    // a light only Alexa controls
    await btn(p, "Balcony lights").click();
    await until(() => sum(p, "Balcony"), "1 light", "speaker-only light");
    await tab(p, "Home"); await btn(p, "All off").click();
    await until(() => tileOf(p, "light.living_ceiling").getAttribute("aria-pressed"), "false", "all off");
    await btn(p, "Undo").click(); await tab(p, "Rooms");
    await until(() => sum(p, "Bedroom"), "Fan, AC 24°", "undo");
    for (const r of ["living", "bed", "hall"]) { await p.locator(`[data-key="room:${r}"]`).click(); await fits(p, r); await shot(p, r); if (r !== "hall") await btn(p, "Back").click(); }
    await btn(p, "Unlock").click(); await btn(p, "Press again to unlock").click(); await p.getByRole("button", { name: "Lock", exact: true }).waitFor();
    await btn(p, "Back").click();
    await tab(p, "Home"); await until(() => p.locator(".now").innerText(), /unlocked/, "an unlocked door is pointed out");
    // today
    await tab(p, "Today");
    await p.locator("#item").fill("Onions"); await p.locator("#item").press("Enter");
    await p.getByRole("checkbox", { name: "Onions" }).click();
    await until(() => p.getByRole("checkbox", { name: "Onions" }).getAttribute("aria-checked"), "true", "ticking an item");
    await p.locator("#minutes").fill("2"); await p.locator("#timerName").fill("Rice"); await btn(p, "Start").click();
    await until(() => p.locator("[data-left].count").innerText(), /^(2:00|1:5\d)$/, "timer");
    await fits(p, "Today"); await shot(p, "today");
    await p.clock.runFor(121_000);
    await until(() => p.locator("#over").innerText(), /Rice[\s\S]*Time's up/, "timer rings");
    await shot(p, "ring");
    await p.locator("#over button").click();
    await until(() => p.locator("#over").isHidden(), true, "timer stops");
    // stopping it leaves the clock up; the next touch opens the home
    await p.waitForSelector(".rest-view"); await p.mouse.click(400, 200); await p.waitForSelector(".leaves-view");
  },
  async "talking"() {
    const p = await open(915, 412);
    // talking: what it does itself, what it passes on, and several things at once
    await btn(p, "Talk").click(); await typing(p);
    await say(p, "turn off the kitchen lights and wake me at 6:30", /Counter lights off\. Time to wake up, 6:30 am/);
    await say(p, "turn off the fan", /Which fan: Living room or Bedroom\?/); await say(p, "bedroom", /Fan off/);
    await say(p, "how far is the moon", /Google's answer[\s\S]*Answered by Google/);
    await say(p, "play some jazz", /Asked Echo Dot: play some jazz/);
    await say(p, "tell everyone dinner is ready", /Told everyone/);
    await say(p, "turn on the kitchen light in 1 minute", /I'll turn on the kitchen light at/);
    await fits(p, "Talk"); await shot(p, "talk");
    await btn(p, "Back").click(); await tab(p, "Rooms"); await until(() => sum(p, "Kitchen"), "All off", "kitchen is off"); await p.clock.runFor(61_000); if (await p.locator(".rest-view").count()) { await p.mouse.click(400, 200); await tab(p, "Rooms"); } await until(() => sum(p, "Kitchen"), "1 light", "done later");
  },
  async "moments, house and connections"() {
    const p = await open(915, 412);
    // the front door's moments
    await btn(p, "Leaving").click(); await p.getByText("Living room Ceiling light").waitFor(); await fits(p, "Leaving"); await shot(p, "leaving");
    await btn(p, "Turn it all off").click(); await p.getByText("Lights, fans and AC are all off.").waitFor();
    await btn(p, "Coming home").click(); await fits(p, "Coming home"); await shot(p, "back"); await btn(p, "Good night").click(); await p.getByText("Next alarm").waitFor(); await fits(p, "Good night"); await shot(p, "night"); await btn(p, "Back").click();
    // the house, and what it's joined to
    await tab(p, "House"); await p.getByText("940 W").waitFor(); await fits(p, "House"); await shot(p, "house"); await btn(p, "Connections").click();
    await p.locator('[data-key="open:AI helper"]').click(); await fits(p, "Connections"); await shot(p, "connect");
    for (const n of ["Your other phones and laptops", "Smart Life", "Google Home app", "Alexa app", "What both apps see", "Claude and other AI apps"]) { await p.locator(`[data-key="open:${n}"]`).click(); await fits(p, n); await p.locator(`[data-key="open:${n}"]`).scrollIntoViewIfNeeded(); }
    assert.equal(await p.locator("[data-key='text:MCP address']").inputValue(), "https://home-link.example.workers.dev/api/mcp");
    await p.locator('[data-key="open:Claude and other AI apps"]').evaluate((e) => e.scrollIntoView()); await shot(p, "ai");
    await btn(p, "Stop letting AI apps in").click(); await btn(p, "Let AI apps in").click();
    await p.locator('[data-key="open:Alexa app"]').click(); await p.getByRole("switch", { name: "Let the Alexa app in" }).click(); await p.locator("li.on", { hasText: "Alexa app" }).waitFor();
    await p.locator('[data-key="open:Home link"]').click(); await btn(p, "Turn the link off").click(); await p.locator("#doorAt").fill("home-link.example.workers.dev"); await btn(p, "Connect").click(); await p.locator("li.on", { hasText: "Home link" }).waitFor();
    await btn(p, "Back").click();
  },
  async "ideas and one thing's page"() {
    const p = await open(915, 412);
    await btn(p, "Setup").click(); await btn(p, "Ideas").click();
    await p.getByText("You usually turn on Floor lamp around 7:10 pm").waitFor(); await fits(p, "Ideas"); await shot(p, "ideas");
    await btn(p, "Yes, do it").click(); await until(() => p.getByText("You usually turn on").count(), 0, "a habit that was taken over is no longer asked about");
    await p.locator('[data-key="ideas:vacuum.robot"]').click(); await fits(p, "The vacuum's ideas"); await p.locator('[data-key="ideas:vacuum.robot"]').evaluate((e) => e.scrollIntoView()); await shot(p, "ideas-vacuum");
    await p.getByRole("switch", { name: "Robot vacuum: Cleans by itself" }).click(); await until(() => p.locator('[data-key="ideas:vacuum.robot"] em').innerText(), "1 on", "an idea turned on");
    await btn(p, "Make your own routine").click(); await p.getByText("Robot vacuum: Cleans by itself").waitFor(); await p.getByText("Every day at 19:10: Floor lamp on").waitFor();
    await btn(p, "Back").click(); await btn(p, "Back").click(); await btn(p, "Back").click(); await tab(p, "Rooms"); await p.locator('[data-key="room:living"]').click(); await btn(p, "Clean").click(); await p.locator("[data-key='vacuum.robot:clean']", { hasText: "Pause" }).waitFor(); await btn(p, "More about Robot vacuum").click();
    await fits(p, "The vacuum's page"); await shot(p, "vacuum"); await btn(p, "Clean bedroom").click(); await btn(p, "Back").click(); await btn(p, "More about Robot vacuum").waitFor(); await btn(p, "Back").click();
    // a plug: a lamp in it, and one that must stay on
    await p.locator('[data-key="room:bath"]').click(); await btn(p, "More about Geyser").click(); await p.getByText("Today 1.4 units, about ₹11").waitFor(); await fits(p, "A plug's page"); await shot(p, "plug");
    await p.getByRole("switch", { name: "It must stay on" }).click(); await until(() => p.getByText("Turns itself off").count(), 0, "a plug that stays on has no ideas for turning off");
    await p.getByRole("switch", { name: "Geyser", exact: true }).click(); await until(() => p.getByRole("switch", { name: "Geyser", exact: true }).getAttribute("aria-checked"), "true", "the plug is on"); await p.getByRole("switch", { name: "Geyser", exact: true }).click(); await p.getByText("marked to stay on").waitFor();
    await btn(p, "Back").click(); await btn(p, "Back").click(); await p.locator('[data-key="room:kitchen"]').click(); await btn(p, "More about Kettle").click(); await btn(p, "Make it a light").click(); await p.getByText("On at sunset").waitFor();
    await p.locator("[data-key^='name:']").fill("Reading lamp"); await btn(p, "Rename").click(); await p.getByRole("heading", { name: "Reading lamp" }).waitFor();
    await btn(p, "Back").click(); await btn(p, "Back").click(); await tab(p, "Home"); await btn(p, "Leaving").click(); await btn(p, "Turn it all off").waitFor();
  },
  async "routines, setup and the PIN"() {
    const p = await open(915, 412);
    // routines
    await btn(p, "Setup").click(); await btn(p, "Routines and scenes").click();
    await p.locator("#at").fill("06:30"); await btn(p, "Sun").click(); await btn(p, "Sat").click();
    await p.locator("#what").selectOption({ label: "Bedroom lights on" }); await btn(p, "Save routine").click();
    await p.getByText("Weekdays at 06:30: Bedroom lights on").waitFor();
    await p.locator("#sceneName").fill("Reading"); await btn(p, "Save").click(); await btn(p, "Try").waitFor();
    await fits(p, "Routines"); await shot(p, "routines");
    await btn(p, "Back").click();
    // setup: a new room with a light Alexa controls
    await fits(p, "Setup"); await shot(p, "setup");
    await p.locator("#roomName").fill("Study"); await btn(p, "Add").click();
    await p.locator("summary").click();
    await p.locator("#btnName").fill("Desk lamp"); await btn(p, "Add it").click();
    await p.getByText("Desk lamp, Study").waitFor();
    await p.locator("#many").fill("Study: tube light, fan\nBalcony: Water pump"); await btn(p, "Add all").click(); await p.getByText("Water pump, Balcony").waitFor();
    // a PIN keeps guests out of Setup
    await p.locator("#pin").fill("2468"); await btn(p, "Save").click(); await btn(p, "Back").click(); await btn(p, "Setup").click();
    await p.locator("dialog").waitFor(); await shot(p, "pin");
    for (const n of "1111") await btn(p, n).click();
    await p.getByText("That's not it").waitFor(); for (const n of "2468") await btn(p, n).click();
    await p.locator("#roomName").waitFor(); assert.equal(await p.locator("dialog").count(), 0);
    // arranging by hand
    await btn(p, "Arrange rooms").click(); await fits(p, "Arrange"); await shot(p, "arrange");
    // Asked again when the page redraws the room in between, which leaves nothing to measure.
    const boxOf = async (n) => (await p.locator(".arranging .room", { hasText: n }).boundingBox()) || boxOf(n), a = await boxOf("Kitchen"), b = await boxOf("Bathroom");
    await p.mouse.move(a.x + 40, a.y + 40); await p.mouse.down(); await p.mouse.move(b.x + 40, b.y + 40, { steps: 5 }); await p.mouse.up();
    await until(async () => Math.abs((await boxOf("Kitchen")).x - b.x) < 3, true, "dropping one room on another swaps them");
    await btn(p, "Back").click();
    // left alone it becomes a clock; a swipe or an arrow changes the face, a touch opens the home
    await p.clock.runFor(61_000); await p.waitForSelector(".rest-view"); await shot(p, "rest");
    const face = () => p.locator(".faces").getAttribute("data-at");
    await p.keyboard.press("ArrowRight"); await until(face, "1", "the next face"); await shot(p, "rest-day"); await p.keyboard.press("ArrowRight"); await until(face, "2", "and the next"); await shot(p, "rest-home");
    await p.mouse.click(400, 200); await p.waitForSelector(".leaves-view"); await btn(p, "Show the clock").click(); await until(face, "2", "the face is remembered");
  },
  async "projector"() {
    // the projector, with a remote
    const t = await open(1920, 1080, { big: true });
    await fits(t, "Projector"); await shot(t, "projector");
    const at = () => t.evaluate(() => document.activeElement.dataset.key);
    await tab(t, "Rooms"); await t.locator('[data-key="go:plan"]').focus(); await t.keyboard.press("ArrowDown"); for (let i = 0; i < 5 && !(await at())?.startsWith("room:"); i++) await t.keyboard.press("ArrowLeft");
    assert.match(await at(), /^room:/); await t.keyboard.press("Enter"); await t.waitForSelector(".room-view");
    await shot(t, "projector-room"); await t.keyboard.press("Escape"); await t.waitForSelector(".leaves-view");
  },
  async "upright phone"() {
    const u = await open(412, 915);
    await fits(u, "Upright phone"); await shot(u, "upright");
    for (const v of ["Rooms", "Today", "House", "Home"]) { await tab(u, v); await fits(u, `Upright ${v}`); await shot(u, `upright-${v.toLowerCase()}`); }
    for (const v of ["Talk", "Leaving", "Setup"]) { await btn(u, v).click(); await fits(u, `Upright ${v}`); await shot(u, `upright-${v.toLowerCase()}`); await btn(u, "Back").click(); }
  },
  async "alarm"() {
    const u = await open(412, 915);
    // an alarm rings on its day, and can wait nine more minutes
    await btn(u, "Talk").click(); await typing(u); await u.locator("#words").fill("set an alarm for 7:20 pm"); await u.locator("[data-key=send]").click(); await until(() => u.locator(".reply").first().innerText(), /7:20 pm/, "alarm set");
    await u.clock.runFor(9 * 60_000); await until(() => u.locator("#over").innerText(), /Alarm[\s\S]*Nine more minutes/, "alarm rings"); await shot(u, "alarm");
    await btn(u, "Nine more minutes").click(); await until(() => u.locator("#over").isHidden(), true, "snoozed"); await u.clock.runFor(9 * 60_000 + 2000); await until(() => u.locator("#over").innerText(), /Alarm/, "rings again");
  },
  async "small window"() {
    // the small window for a laptop
    const d = await open(420, 760, null, "?small&sample"); await fits(d, "Small window"); await shot(d, "laptop");
    await d.locator("#words").fill("movie night"); await d.locator("#words").press("Enter"); await until(() => d.locator(".reply").first().innerText(), /Movie night is on/, "asking from the small window"); await shot(d, "laptop-talk");
  },
  };
  // The parts don't depend on each other, so they run side by side.
  const failed = (await Promise.all(Object.entries(parts).map(([name, part]) => part().then(() => null, (e) => `${name}: ${e.message}`)))).filter(Boolean);
  if (failed.length || errors.length) { console.error([...failed, ...errors].join("\n\n")); process.exitCode = 1; } else console.log("All good");
  await browser.close(); server.close();
});
