// End-to-end test: launches headless Chrome, injects src/content.js into
// test/fixture.html and sends *trusted* key events through the DevTools
// Protocol (synthetic DOM events cannot reproduce isTrusted === true).
//
// Requires Google Chrome. Override the binary with CHROME_PATH.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME_PATH =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const MODIFIERS = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const IME_PROCESS_KEY_CODE = 229;

let chrome;
let userDataDir;
let ws;
let nextId = 0;
const pending = new Map();

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.text);
  return result.value;
};

const pressEnter = async ({ modifiers = [], keyCode = 13 } = {}) => {
  const mask = modifiers.reduce((acc, m) => acc | MODIFIERS[m], 0);
  const base = { key: "Enter", code: "Enter", windowsVirtualKeyCode: keyCode, modifiers: mask };
  await send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...base });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
};

const waitForDevToolsPort = async (dir) => {
  const file = path.join(dir, "DevToolsActivePort");
  for (let i = 0; i < 100; i++) {
    if (existsSync(file)) {
      const [port] = (await readFile(file, "utf8")).split("\n");
      if (port) return port;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Chrome did not expose a DevTools port");
};

before(async () => {
  if (!existsSync(CHROME_PATH)) throw new Error(`Chrome not found: ${CHROME_PATH}`);
  userDataDir = await mkdtemp(path.join(tmpdir(), "chat-enter-control-"));
  chrome = spawn(CHROME_PATH, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ], { stdio: "ignore" });

  const port = await waitForDevToolsPort(userDataDir);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.addEventListener("message", ({ data }) => {
    const msg = JSON.parse(data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  const source = await readFile(path.join(ROOT, "src/content.js"), "utf8");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source });
});

after(async () => {
  ws?.close();
  if (chrome && chrome.exitCode === null) {
    // Chrome keeps writing to the profile until it exits; wait before removing it.
    const exited = new Promise((resolve) => chrome.once("exit", resolve));
    chrome.kill();
    await exited;
  }
  if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  const loaded = new Promise((resolve) => {
    const onMessage = ({ data }) => {
      if (JSON.parse(data).method === "Page.loadEventFired") {
        ws.removeEventListener("message", onMessage);
        resolve();
      }
    };
    ws.addEventListener("message", onMessage);
  });
  await send("Page.navigate", { url: pathToFileURL(path.join(ROOT, "test/fixture.html")).href });
  await loaded;
});

const focus = (id) => evaluate(`document.getElementById(${JSON.stringify(id)}).focus()`);
const actions = () => evaluate("window.actions");
const received = () => evaluate("window.received");

test("textarea: Enter inserts a newline and does not send", async () => {
  await focus("textarea");
  await pressEnter();
  assert.deepEqual(await actions(), []);
  assert.equal(await evaluate("document.getElementById('textarea').value"), "\n");
});

test("textarea: Shift+Enter sends", async () => {
  await focus("textarea");
  await pressEnter({ modifiers: ["shift"] });
  assert.deepEqual(await actions(), [{ id: "textarea", action: "send" }]);
  assert.equal(await evaluate("document.getElementById('textarea').value"), "");
});

test("contenteditable: Enter becomes the editor's newline and does not send", async () => {
  await focus("editor");
  await pressEnter();
  assert.deepEqual(await actions(), [{ id: "editor", action: "newline" }]);
});

test("contenteditable: Shift+Enter sends", async () => {
  await focus("editor");
  await pressEnter({ modifiers: ["shift"] });
  assert.deepEqual(await actions(), [{ id: "editor", action: "send" }]);
});

test("IME composition Enter is passed through untouched", async () => {
  for (const id of ["textarea", "editor"]) {
    await focus(id);
    await pressEnter({ keyCode: IME_PROCESS_KEY_CODE });
  }
  const events = await received();
  assert.equal(events.length, 2);
  for (const e of events) {
    assert.equal(e.trusted, true);
    assert.equal(e.keyCode, IME_PROCESS_KEY_CODE);
  }
  assert.deepEqual(await actions(), []);
});

test("Ctrl+Enter / Cmd+Enter are passed through untouched", async () => {
  await focus("editor");
  await pressEnter({ modifiers: ["ctrl"] });
  await pressEnter({ modifiers: ["meta"] });
  const events = await received();
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => e.trusted));
  assert.ok(events[0].ctrlKey);
  assert.ok(events[1].metaKey);
});

test("Enter outside a chat input is ignored", async () => {
  await evaluate(`(() => {
    const input = document.createElement("input");
    input.id = "plain";
    document.body.append(input);
    window.seen = [];
    input.addEventListener("keydown", (e) => window.seen.push(e.isTrusted));
    input.focus();
  })()`);
  await pressEnter();
  assert.deepEqual(await evaluate("window.seen"), [true]);
});
