import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";

// The door on the internet and the phone each keep the list of open addresses. They must agree.
const at = (f) => new URL(f, import.meta.url);
const relay = (name) => eval(readFileSync(at("../relay/worker.js"), "utf8").match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\n\\]);`))[1]);
const open = relay("OPEN"), app = relay("APP");
const door = (paths, name = "OPEN") => JSON.parse(execFileSync("python3", ["-c", `
import json, re, sys
src = open(sys.argv[1]).read()
rule = eval(re.search(r"^" + sys.argv[3] + r" = (re\\.compile\\([\\s\\S]*?\\n\\))", src, re.M)[1])
print(json.dumps([bool(rule.fullmatch(p)) and ".." not in p and "%" not in p for p in json.loads(sys.argv[2])]))`, at("../server/home_screen/door.py").pathname, JSON.stringify(paths), name], { encoding: "utf8" }));

const LETS_IN = ["/auth/authorize", "/auth/token", "/auth/login_flow", "/auth/login_flow/ab12", "/auth/providers", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/api/mcp", "/api/mcp", `/api/webhook/${"a1".repeat(32)}`, "/api/google_assistant", "/api/alexa/smart_home", "/frontend_latest/authorize.ab.js", "/static/icons/favicon.ico"];
const KEEPS_OUT = ["/", "/api/", "/api/states", "/api/websocket", "/api/services/lock/unlock", "/api/config", "/local/home-screen/index.html", "/lovelace", "/auth/token/x", "/api/mcp/../states", "/api/mcpx", "/api/webhook/abc", "/media/local/x", "/auth/long_lived_access_token"];

test("the door lets in sign-in, Google, Alexa and AI apps", () => {
  assert.deepEqual(LETS_IN.filter((p) => !open.some((r) => r.test(p))), []);
  assert.deepEqual(door(LETS_IN), LETS_IN.map(() => true));
});
test("and nothing else", () => {
  assert.deepEqual(KEEPS_OUT.filter((p) => open.some((r) => r.test(p))), []);
  assert.deepEqual(door(KEEPS_OUT), KEEPS_OUT.map(() => false));
});

const SCREEN = ["/", "/local/home-screen/index.html", "/local/home-screen/v123/app.js", "/api/websocket", "/api/calendars/calendar.family", "/api/config/automation/config/hs_ab1", "/api/config/config_entries/flow/01ab", "/api/camera_proxy/camera.door", "/media/local/photos/Us in Goa.jpg"];
const NEVER = ["/api/states", "/api/config", "/api/config/core/check_config", "/api/config/automation/config/other", "/local/secret.txt", "/local/home-screen/../../secrets.yaml", "/api/hassio/x", "/api/error_log", "/media/local/other/x.jpg", "/api/config/config_entries/entry", "/lovelace", "/api/template"];
test("the home screen itself is on a second list, which the phone can shut", () => {
  assert.deepEqual(SCREEN.filter((p) => open.some((r) => r.test(p))), []);
  assert.deepEqual(SCREEN.filter((p) => !app.some((r) => r.test(p))), []);
  assert.deepEqual(door(SCREEN, "APP"), SCREEN.map(() => true));
  assert.deepEqual(NEVER.filter((p) => [...open, ...app].some((r) => r.test(p))), []);
  assert.deepEqual(door(NEVER, "APP"), NEVER.map(() => false));
});
