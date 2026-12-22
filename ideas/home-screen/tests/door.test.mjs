import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";

// The door on the internet and the phone each keep the list of open addresses. They must agree.
const at = (f) => new URL(f, import.meta.url);
const open = eval(readFileSync(at("../relay/worker.js"), "utf8").match(/const OPEN = (\[[\s\S]*?\n\]);/)[1]);
const door = (paths) => JSON.parse(execFileSync("python3", ["-c", `
import json, re, sys
src = open(sys.argv[1]).read()
rule = eval(re.search(r"OPEN = (re\\.compile\\([\\s\\S]*?\\n\\))", src)[1])
print(json.dumps([bool(rule.fullmatch(p)) and ".." not in p and "%" not in p for p in json.loads(sys.argv[2])]))`, at("../server/home_screen/door.py").pathname, JSON.stringify(paths)], { encoding: "utf8" }));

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
