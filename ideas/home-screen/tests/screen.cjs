// Walks through the sample home in a real browser, as a phone, a projector with a remote, and an upright phone.
// Needs Playwright with Chromium. Pictures go to the folder named in SHOTS, if given.
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");
const www = path.join(__dirname, "../www"), shots = process.env.SHOTS;
const types = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };
const server = http.createServer((q, r) => {
  const f = path.join(www, path.normalize(q.url.split("?")[0]) === "/" ? "index.html" : path.normalize(q.url.split("?")[0]));
  if (!f.startsWith(www) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": types[f.split(".").pop()] || "text/plain" }).end(fs.readFileSync(f));
});
server.listen(0, async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async (width, height, settings) => {
    const c = await browser.newContext({ viewport: { width, height }, locale: "en-IN" }), p = await c.newPage();
    if (settings) await c.addInitScript((s) => localStorage.setItem("home-screen-settings", JSON.stringify(s)), settings);
    await p.clock.install({ time: new Date("2026-12-22T19:12:00") });
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`http://localhost:${server.address().port}/`);
    await p.getByRole("button", { name: "Try a sample home" }).click();
    await p.waitForSelector(".room");
    return p;
  };
  const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const sum = (p, room) => p.locator(".room", { hasText: room }).locator(".sum").innerText();
  const fits = async (p, what) => { const [x, y] = await p.evaluate(() => [app.scrollWidth - app.clientWidth, app.scrollHeight - app.clientHeight]); assert.ok(x <= 0, `${what} is ${x}px too wide`); return y; };
  const until = async (f, want, what) => { let got; for (let i = 0; i < 40; i++) { got = await f(); if (want instanceof RegExp ? want.test(got) : got === want) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`${what}: wanted ${want}, got ${got}`); };
  try {
    const p = await open(915, 412);
    assert.ok(await fits(p, "Plan") <= 0, "the plan needs scrolling on a phone");
    await shot(p, "plan");
    // a light only Alexa controls
    await btn(p, "Balcony lights").click();
    await until(() => sum(p, "Balcony"), "1 light", "speaker-only light");
    await btn(p, "All off").click();
    await until(() => sum(p, "Kitchen"), "All off", "all off");
    await btn(p, "Undo").click();
    await until(() => sum(p, "Bedroom"), "Fan, AC 24°", "undo");
    for (const r of ["living", "bed", "hall"]) { await p.locator(`[data-key="room:${r}"]`).click(); await fits(p, r); await shot(p, r); if (r !== "hall") await btn(p, "Back").click(); }
    await btn(p, "Unlock").click(); await btn(p, "Press again to unlock").click(); await p.getByRole("button", { name: "Lock", exact: true }).waitFor();
    await btn(p, "Back").click();
    await until(() => p.locator(".glance").innerText(), /unlocked/, "an unlocked door is pointed out");
    // today
    await btn(p, "Today").click();
    await p.locator("#item").fill("Onions"); await p.locator("#item").press("Enter");
    await p.getByRole("checkbox", { name: "Onions" }).click();
    await until(() => p.getByRole("checkbox", { name: "Onions" }).getAttribute("aria-checked"), "true", "ticking an item");
    await p.locator("#minutes").fill("2"); await p.locator("#timerName").fill("Rice"); await btn(p, "Start").click();
    await until(() => p.locator(".count").innerText(), /^(2:00|1:5\d)$/, "timer");
    await fits(p, "Today"); await shot(p, "today");
    await btn(p, "Back").click();
    await p.clock.runFor(121_000);
    await until(() => p.locator("#over").innerText(), /Rice[\s\S]*Time's up/, "timer rings");
    await shot(p, "ring");
    await p.locator("#over button").click();
    await until(() => p.locator("#over").isHidden(), true, "timer stops");
    // the touch above woke the screen
    await p.waitForSelector(".plan-view");
    // ask
    await btn(p, "Ask").click();
    await p.locator("#words").fill("turn off the kitchen lights"); await p.locator("[data-key=send]").click();
    await until(() => p.locator(".reply").innerText(), "Turned off the lights", "asking the home");
    await fits(p, "Ask"); await shot(p, "ask");
    await btn(p, "Back").click();
    // routines
    await btn(p, "Routines").click();
    await p.locator("#at").fill("06:30"); await btn(p, "Sun").click(); await btn(p, "Sat").click();
    await p.locator("#what").selectOption({ label: "Bedroom lights on" }); await btn(p, "Save routine").click();
    await p.getByText("Weekdays at 06:30: Bedroom lights on").waitFor();
    await p.locator("#sceneName").fill("Reading"); await btn(p, "Save").click(); await btn(p, "Try").waitFor();
    await fits(p, "Routines"); await shot(p, "routines");
    await btn(p, "Back").click();
    // setup: a new room with a light Alexa controls
    await btn(p, "Setup").click(); await fits(p, "Setup"); await shot(p, "setup");
    await p.locator("#roomName").fill("Study"); await btn(p, "Add").click();
    await p.locator("#btnName").fill("Desk lamp"); await btn(p, "Add it").click();
    await p.getByText("Desk lamp, Study").waitFor();
    // arranging by hand
    await btn(p, "Arrange rooms").click(); await fits(p, "Arrange"); await shot(p, "arrange");
    const boxOf = (n) => p.locator(".room", { hasText: n }).boundingBox(), a = await boxOf("Kitchen"), b = await boxOf("Bathroom");
    await p.mouse.move(a.x + 40, a.y + 40); await p.mouse.down(); await p.mouse.move(b.x + 40, b.y + 40, { steps: 5 }); await p.mouse.up();
    await until(async () => Math.abs((await boxOf("Kitchen")).x - b.x) < 3, true, "dropping one room on another swaps them");
    await btn(p, "Back").click();
    await p.clock.runFor(61_000); await p.waitForSelector(".rest-view"); await shot(p, "rest");
    // the projector, with a remote
    const t = await open(1920, 1080, { big: true });
    await fits(t, "Projector"); await shot(t, "projector");
    const at = () => t.evaluate(() => document.activeElement.dataset.key);
    await t.keyboard.press("ArrowRight"); for (let i = 0; i < 5 && !(await at())?.startsWith("room:"); i++) await t.keyboard.press("ArrowRight");
    assert.match(await at(), /^room:/); await t.keyboard.press("Enter"); await t.waitForSelector(".room-view");
    await shot(t, "projector-room"); await t.keyboard.press("Escape"); await t.waitForSelector(".plan-view");
    const u = await open(412, 915);
    await fits(u, "Upright phone"); await shot(u, "upright");
    for (const v of ["Today", "Ask", "Routines", "Setup"]) { await btn(u, v).click(); await fits(u, `Upright ${v}`); await shot(u, `upright-${v.toLowerCase()}`); await btn(u, "Back").click(); }
    assert.deepEqual(errors, []);
    console.log("All good");
  } catch (e) { console.error(e.message, errors); process.exitCode = 1; }
  await browser.close(); server.close();
});
