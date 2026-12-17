const { app, BrowserWindow, Tray, Menu, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");

// Local loopback bridge from an OpenAI-compatible endpoint to the DeepSeek web
// chat UI. The logged-in web session lives only in this app's private profile.
const BASE = __dirname;
const PORT = 11436;
const HOST = "127.0.0.1";
const WEB_URL = "https://chat.deepseek.com/";
const MODEL_ID = "deepseek-web-chat";
const MODEL_NAME = "DeepSeek 网页端";
const COMPLETION_URL = "https://chat.deepseek.com/api/v0/chat/completion";
const UPLOAD_URL = "https://chat.deepseek.com/api/v0/file/upload_file";
const ICON = path.join(BASE, "icon.ico");
const LOG = path.join(BASE, "bridge.log");
const STATUS_FILE = path.join(BASE, "bridge-status.json");
const DEBUG_DIR = path.join(BASE, "debug");

fs.mkdirSync(DEBUG_DIR, { recursive: true });
app.setPath("userData", path.join(BASE, "profile"));
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion,IntensiveWakeUpThrottling");

let win = null;
let tray = null;
let isQuitting = false;
let parked = false;
let savedBounds = null;
let loggedIn = false;
let busy = false;
let activeJob = null;
let queue = [];
let requestSeq = 0;
const pendingCompletionWaiters = new Set();
const net = { started: 0, completed: 0, failed: 0, lastStartedAt: 0, lastCompletedAt: 0, lastStatus: null, lastError: null };
const uploadNet = { started: 0, completed: 0, failed: 0, lastStartedAt: 0, lastCompletedAt: 0, lastStatus: null, lastError: null };
let cdpNetworkBound = false;
let cdpNetworkEnabled = false;
let cdpCompletionRequestId = null;
let cdpCompletionBody = "";
let cdpCompletionFinishedAt = 0;
const status = {
  version: 1,
  pid: process.pid,
  startedAt: new Date().toISOString(),
  updatedAt: null,
  port: PORT,
  model: MODEL_ID,
  loggedIn: false,
  busy: false,
  queueLength: 0,
  lastRequestAt: null,
  lastSuccessAt: null,
  lastError: null,
  lastRequestSeconds: null,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" ")}\n`;
  try {
    fs.appendFileSync(LOG, line);
  } catch {}
}

function saveStatus(patch) {
  if (patch) Object.assign(status, patch);
  status.updatedAt = new Date().toISOString();
  status.queueLength = queue.length + (busy ? 1 : 0);
  try {
    fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2), "utf8");
  } catch {}
}

function debugFile(name, value) {
  try {
    fs.writeFileSync(path.join(DEBUG_DIR, name), JSON.stringify(value, null, 2), "utf8");
  } catch {}
}

async function pageEval(fn, ...args) {
  if (!win || win.isDestroyed()) throw new Error("web window is unavailable");
  const code = `(${fn.toString()})(${args.map((a) => JSON.stringify(a === undefined ? null : a)).join(",")})`;
  return await win.webContents.executeJavaScript(code, true);
}

const READY_FN = () => {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const inputs = [...document.querySelectorAll("textarea")].filter(vis);
  const primary = [...document.querySelectorAll('[role="button"], button')].filter(vis).find((e) => {
    const c = String(e.className || "");
    return c.includes("ds-button--primary") && c.includes("ds-button--circle");
  });
  return {
    href: location.href,
    title: document.title,
    hasInput: inputs.length > 0,
    inputCount: inputs.length,
    primaryClass: primary ? String(primary.className) : null,
    primaryDisabled: primary ? String(primary.className).includes("ds-button--disabled") : null,
    viewport: [innerWidth, innerHeight],
  };
};

async function readReady() {
  try {
    return await pageEval(READY_FN);
  } catch (e) {
    return { href: "", title: "", hasInput: false, error: String(e && e.message || e) };
  }
}

async function waitForInput(timeoutMs = 25000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const s = await readReady();
    if (s.hasInput) return s;
    await sleep(400);
  }
  return await readReady();
}

async function refreshLogin() {
  const s = await readReady();
  const nowLoggedIn = !!s.hasInput && !String(s.href).includes("/sign_in");
  if (nowLoggedIn !== loggedIn) {
    loggedIn = nowLoggedIn;
    log(nowLoggedIn ? "logged in to DeepSeek web" : "DeepSeek web is not signed in");
    saveStatus({ loggedIn });
    if (nowLoggedIn) {
      // The login window was deliberately visible; tuck it away after login.
      setTimeout(() => {
        if (loggedIn && !busy && win && !win.isDestroyed() && win.isVisible()) parkBridgeWindow("login complete");
      }, 3000);
    } else if (win && !win.isDestroyed()) {
      restoreBridgeWindow();
    }
  }
  return nowLoggedIn;
}

function setupNetworkMonitor(ses) {
  const filter = { urls: [COMPLETION_URL + "*", UPLOAD_URL + "*"] };
  ses.webRequest.onBeforeRequest(filter, (details, callback) => {
    if (details.method === "POST" && details.url.startsWith(COMPLETION_URL)) {
      net.started += 1;
      net.lastStartedAt = Date.now();
    } else if (details.method === "POST" && details.url.startsWith(UPLOAD_URL)) {
      uploadNet.started += 1;
      uploadNet.lastStartedAt = Date.now();
    }
    callback({});
  });
  ses.webRequest.onCompleted(filter, (details) => {
    if (details.method === "POST" && details.url.startsWith(COMPLETION_URL)) {
      net.completed += 1;
      net.lastCompletedAt = Date.now();
      net.lastStatus = details.statusCode;
    } else if (details.method === "POST" && details.url.startsWith(UPLOAD_URL)) {
      uploadNet.completed += 1;
      uploadNet.lastCompletedAt = Date.now();
      uploadNet.lastStatus = details.statusCode;
    }
    for (const wake of [...pendingCompletionWaiters]) wake();
  });
  ses.webRequest.onErrorOccurred(filter, (details) => {
    if (details.method === "POST" && details.url.startsWith(COMPLETION_URL)) {
      net.failed += 1;
      net.lastError = details.error || "network error";
    } else if (details.method === "POST" && details.url.startsWith(UPLOAD_URL)) {
      uploadNet.failed += 1;
      uploadNet.lastError = details.error || "network error";
    }
    for (const wake of [...pendingCompletionWaiters]) wake();
  });
}

function parkBridgeWindow(reason) {
  if (!win || win.isDestroyed()) return;
  if (!parked) {
    const b = win.getNormalBounds();
    if (b.width > 0 && b.height > 0) savedBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  if (win.isMinimized()) win.restore();
  if (savedBounds) win.setBounds(savedBounds);
  win.setSkipTaskbar(true);
  // Keep WS_VISIBLE and on-screen so Chromium continues rendering, but make
  // it fully transparent and click-through. Off-screen or minimized windows
  // are treated as hidden by Chromium and finish with an empty DOM reply.
  win.setIgnoreMouseEvents(true);
  win.setFocusable(false);
  win.showInactive();
  win.setOpacity(0);
  win.blur();
  parked = true;
  log(`bridge window parked transparent (${reason})`);
}

function restoreBridgeWindow() {
  if (!win || win.isDestroyed()) return;
  if (parked) {
    win.setSkipTaskbar(false);
    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    win.setOpacity(1);
    if (savedBounds) win.setBounds(savedBounds);
    parked = false;
  }
  win.show();
  win.focus();
}

function wireWindow(win) {
  win.webContents.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0"
  );
  // Keep timers and the renderer alive when the bridge is hidden or covered.
  win.webContents.setBackgroundThrottling(false);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://chat.deepseek.com/")) return { action: "allow" };
    return { action: "deny" };
  });
  win.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      parkBridgeWindow("close button");
    }
  });
  // A minimized Chromium window can finish the DeepSeek request without
  // painting the answer into the DOM. A merely hidden/off-screen window has
  // the same problem once it was visible before. Keep it on-screen, visible
  // to Chromium, but fully transparent and click-through.
  win.on("minimize", (event) => {
    if (isQuitting) return;
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    log("bridge window minimize intercepted; parking transparent");
    parkBridgeWindow("minimize");
    setTimeout(() => {
      if (!win.isDestroyed() && !isQuitting && win.isMinimized()) parkBridgeWindow("minimize retry");
    }, 80);
  });
}

async function normalizeWindowState() {
  // Defensive recovery for a minimize done by Windows itself.
  if (win && !win.isDestroyed() && win.isMinimized()) {
    log("bridge window was minimized; parking transparent");
    parkBridgeWindow("recover minimized");
    await sleep(100);
  }
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 900,
    show: false,
    title: "大肥鱼 · DeepSeek 网页桥接",
    autoHideMenuBar: true,
    webPreferences: {
      backgroundThrottling: false,
      partition: "persist:deepseek-web",
    },
  });
  wireWindow(win);
  setupNetworkMonitor(win.webContents.session);
  await win.loadURL(WEB_URL);
  await waitForInput(20000);
  await refreshLogin();
  try {
    await ensureCdpNetwork();
    log("cdp network enabled");
  } catch (e) {
    log("cdp network enable failed", String(e && e.message || e));
  }
  if (!loggedIn) {
    win.show();
  }
}

function createTray() {
  try {
    const image = nativeImage.createFromPath(ICON);
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
    tray.setToolTip("大肥鱼 · DeepSeek 网页桥接");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: "显示 DeepSeek 网页窗口",
          click: () => {
            restoreBridgeWindow();
          },
        },
        { type: "separator" },
        {
          label: "退出网页桥接",
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on("click", () => {
      restoreBridgeWindow();
    });
  } catch (e) {
    log("tray error", String(e && e.message || e));
  }
}

// ---------------------------------------------------------------------------
// DOM helpers

const PROBE_FN = () => {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const brief = (e) => ({
    tag: e.tagName,
    cls: String(e.className || "").slice(0, 180),
    role: e.getAttribute("role"),
    aria: e.getAttribute("aria-label"),
    title: e.getAttribute("title"),
    placeholder: e.getAttribute("placeholder"),
    disabled: String(e.className || "").includes("disabled") || e.getAttribute("aria-disabled") === "true",
    rect: (() => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    })(),
  });
  const all = (s) => [...document.querySelectorAll(s)].filter(vis);
  const markdown = all(".ds-markdown");
  return {
    href: location.href,
    visibility: document.visibilityState,
    hidden: document.hidden,
    hasFocus: document.hasFocus(),
    ready: all("textarea").length > 0,
    textareas: all("textarea").map(brief),
    buttons: all('button, [role="button"]').map(brief).slice(0, 80),
    fileInputs: [...document.querySelectorAll('input[type="file"]')].map((e) => ({
      ...brief(e), accept: e.getAttribute("accept"), multiple: e.multiple, files: e.files ? e.files.length : 0,
    })),
    markdown: markdown.map((e) => ({
      text: (e.innerText || "").slice(0, 8000),
      len: (e.innerText || "").length,
      cls: String(e.className || "").slice(0, 120),
    })),
    // Only non-secret UI preferences; never include auth tokens.
    flags: {
      thinkingEnabled: (() => {
        try { return JSON.parse(localStorage.getItem("thinkingEnabled") || "null"); } catch { return null; }
      })(),
      searchEnabled: (() => {
        try { return JSON.parse(localStorage.getItem("searchEnabled") || "null"); } catch { return null; }
      })(),
    },
  };
};

async function probeDom() {
  return await pageEval(PROBE_FN);
}

const FILL_FN = (text) => {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const ta = [...document.querySelectorAll("textarea")].filter(vis).find((e) => (e.placeholder || "").includes("DeepSeek")) ||
    [...document.querySelectorAll("textarea")].filter(vis)[0];
  if (!ta) return { ok: false, error: "no textarea" };
  ta.focus();
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  descriptor.set.call(ta, text);
  ta.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  const btn = [...document.querySelectorAll('[role="button"], button')].filter(vis).find((e) => {
    const c = String(e.className || "");
    return c.includes("ds-button--primary") && c.includes("ds-button--circle");
  });
  return {
    ok: true,
    valueLength: ta.value.length,
    sendFound: !!btn,
    sendDisabled: btn ? String(btn.className).includes("ds-button--disabled") : null,
  };
};

const CLICK_SEND_FN = () => {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const btn = [...document.querySelectorAll('[role="button"], button')].filter(vis).find((e) => {
    const c = String(e.className || "");
    return c.includes("ds-button--primary") && c.includes("ds-button--circle");
  });
  if (!btn) return { ok: false, error: "send button missing" };
  if (String(btn.className).includes("ds-button--disabled")) return { ok: false, error: "send button disabled" };
  btn.click();
  return { ok: true, clickedAt: Date.now() };
};

async function waitForInputIdle(timeoutMs = 20000) {
  const s = await waitForInput(timeoutMs);
  if (!s.hasInput) throw new Error("DeepSeek web input is not ready");
  return s;
}

async function makeFreshChat() {
  await normalizeWindowState();
  // "/" is DeepSeek web's new-chat route; it does not touch any of the
  // user's existing conversations.
  try {
    await win.loadURL(WEB_URL);
  } catch (e) {
    log("loadURL warning", String(e && e.message || e));
  }
  await waitForInputIdle(25000);
  await sleep(600);
  await refreshLogin();
  if (!loggedIn) throw new Error("DeepSeek web login required");
}

function waitForNetCompletion(startedBefore, completedBefore, failedBefore, timeoutMs = 65000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      pendingCompletionWaiters.delete(wake);
      clearTimeout(timer);
      resolve(value);
    };
    const wake = () => {
      if (net.failed > 0 && net.started === startedBefore) {
        // An earlier request's error must not finish this wait.
      }
      if (net.completed > completedBefore && net.started > startedBefore) finish({ ok: true });
      else if (net.failed > failedBefore && net.started > startedBefore) finish({ ok: false, error: net.lastError || "network error" });
    };
    const timer = setTimeout(() => finish({ ok: false, timeout: true }), timeoutMs);
    pendingCompletionWaiters.add(wake);
  });
}

async function cdpSend(method, params = {}) {
  const dbg = win.webContents.debugger;
  if (!dbg.isAttached()) dbg.attach("1.3");
  return await dbg.sendCommand(method, params);
}

function onCdpMessage(_event, method, params) {
  if (method === "Network.requestWillBeSent") {
    const request = params.request || {};
    if (request.method === "POST" && String(request.url || "").startsWith(COMPLETION_URL)) {
      cdpCompletionRequestId = params.requestId;
      cdpCompletionBody = "";
      cdpCompletionFinishedAt = 0;
    }
  } else if (method === "Network.loadingFinished") {
    if (params.requestId && params.requestId === cdpCompletionRequestId) {
      const requestId = params.requestId;
      const dbg = win.webContents.debugger;
      dbg.sendCommand("Network.getResponseBody", { requestId }).then((result) => {
        if (requestId !== cdpCompletionRequestId) return;
        cdpCompletionBody = result.base64Encoded ? Buffer.from(result.body, "base64").toString("utf8") : result.body;
        cdpCompletionFinishedAt = Date.now();
        log(`cdp completion body captured, chars=${cdpCompletionBody.length}`);
      }).catch((e) => {
        log("cdp getResponseBody error", String(e && e.message || e));
      });
    }
  } else if (method === "Network.loadingFailed") {
    if (params.requestId && params.requestId === cdpCompletionRequestId) {
      log("cdp completion loading failed", String(params.errorText || "unknown"));
    }
  }
}

async function ensureCdpNetwork() {
  const dbg = win.webContents.debugger;
  if (!dbg.isAttached()) dbg.attach("1.3");
  if (!cdpNetworkBound) {
    dbg.on("message", onCdpMessage);
    cdpNetworkBound = true;
  }
  if (!cdpNetworkEnabled) {
    await dbg.sendCommand("Network.enable");
    cdpNetworkEnabled = true;
  }
}

async function uploadImagesToWeb(images) {
  if (!images.length) return { ok: true, count: 0 };
  const tmpDir = path.join(BASE, "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const ext = img.mime === "image/jpeg" ? "jpg" : img.mime === "image/webp" ? "webp" : img.mime === "image/gif" ? "gif" : "png";
    const file = path.join(tmpDir, `upload-${process.pid}-${Date.now()}-${i}.${ext}`);
    fs.writeFileSync(file, img.data);
    files.push({ file, mime: img.mime, bytes: img.data.length });
  }
  const before = { started: uploadNet.started, completed: uploadNet.completed, failed: uploadNet.failed };
  try {
    const info = await pageEval(() => {
      const inputs = [...document.querySelectorAll('input[type="file"]')];
      return inputs.map((e, i) => ({ i, accept: e.getAttribute("accept"), multiple: e.multiple, visible: !!(e.offsetWidth || e.offsetHeight) }));
    });
    if (!info.length) throw new Error("DeepSeek 网页上传控件不存在");
    if (!info[0].multiple && files.length > 1) throw new Error("DeepSeek 网页上传控件一次只允许一张图片");

    const doc = await cdpSend("DOM.getDocument", { depth: 1 });
    const query = await cdpSend("DOM.querySelectorAll", { nodeId: doc.root.nodeId, selector: 'input[type="file"]' });
    if (!query.nodeIds || !query.nodeIds.length) throw new Error("找不到 DeepSeek 网页文件上传控件");
    await cdpSend("DOM.setFileInputFiles", { nodeId: query.nodeIds[0], files: files.map((f) => f.file) });

    // setFileInputFiles normally fires input/change itself. Give the page a
    // moment; if nothing starts, dispatch change once on the same input.
    const startDeadline = Date.now() + 5000;
    while (Date.now() < startDeadline && uploadNet.started === before.started) await sleep(200);
    if (uploadNet.started === before.started) {
      await pageEval(() => {
        const e = document.querySelector('input[type="file"]');
        if (e) e.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      });
    }
    const waitStart = Date.now() + 10000;
    while (Date.now() < waitStart && uploadNet.started === before.started) await sleep(200);
    if (uploadNet.started === before.started) {
      debugFile("upload-not-started.json", { info, uploadNet });
      throw new Error("DeepSeek 网页没有开始上传图片");
    }
    const waitDone = Date.now() + 40000;
    while (Date.now() < waitDone && uploadNet.completed === before.completed && uploadNet.failed === before.failed) await sleep(200);
    if (uploadNet.failed > before.failed) throw new Error("DeepSeek 图片上传网络失败：" + uploadNet.lastError);
    if (uploadNet.completed === before.completed) throw new Error("DeepSeek 图片上传超时");
    if (uploadNet.lastStatus !== 200) throw new Error("DeepSeek 图片上传 HTTP " + uploadNet.lastStatus);
    await sleep(1200);
    const attached = await pageEval(() => {
      const e = document.querySelector('input[type="file"]');
      return { files: e && e.files ? e.files.length : 0, text: (document.body.innerText || "").includes("上传失败") ? "上传失败" : "" };
    });
    if (attached.text) throw new Error("DeepSeek 网页提示上传失败");
    log(`image uploaded, bytes=${files.reduce((a, f) => a + f.bytes, 0)}, count=${files.length}`);
    return { ok: true, count: files.length };
  } finally {
    for (const f of files) {
      try { fs.unlinkSync(f.file); } catch {}
    }
  }
}

async function sendPromptOnWeb(text, images = []) {
  await makeFreshChat();
  const beforeProbe = await probeDom();
  const startedBefore = net.started;
  const completedBefore = net.completed;
  const failedBefore = net.failed;
  if (images.length) await uploadImagesToWeb(images);
  const fill = await pageEval(FILL_FN, text);
  if (!fill.ok) throw new Error("cannot fill prompt: " + fill.error);
  await sleep(500);
  const filledProbe = await probeDom();
  const clicked = await pageEval(CLICK_SEND_FN);
  if (!clicked.ok) {
    debugFile("send-failed.json", { fill, filledProbe });
    throw new Error("cannot send prompt: " + clicked.error);
  }
  const sentAt = Date.now();
  cdpCompletionBody = "";
  cdpCompletionRequestId = null;
  cdpCompletionFinishedAt = 0;
  // Wait briefly for the page to navigate to the new conversation and for
  // the completion network request to be observed.
  let started = false;
  while (Date.now() - sentAt < 12000) {
    if (net.started > startedBefore) {
      started = true;
      break;
    }
    await sleep(200);
  }
  if (!started) {
    const failedProbe = await probeDom();
    debugFile("completion-not-started.json", { fill, clicked, after: failedProbe, net });
    throw new Error("DeepSeek web did not start the completion request");
  }
  const waited = await waitForNetCompletion(startedBefore, completedBefore, failedBefore, 60000);
  const cdpUntil = Date.now() + 3000;
  while (Date.now() < cdpUntil && !cdpCompletionBody) await sleep(100);
  await sleep(1000);
  const afterProbe = await probeDom();
  const result = {
    ok: waited.ok && net.lastStatus === 200,
    timeout: !!waited.timeout,
    error: waited.error || (net.lastStatus !== 200 ? `DeepSeek web HTTP ${net.lastStatus}` : undefined),
    netStatus: net.lastStatus,
    elapsedMs: Date.now() - sentAt,
    cdpBodyChars: cdpCompletionBody.length,
    cdpText: cdpCompletionBody ? parseDeepSeekSse(cdpCompletionBody) : "",
    href: afterProbe.href,
    before: beforeProbe,
    filled: filledProbe,
    after: afterProbe,
  };
  return result;
}

// ---------------------------------------------------------------------------
// HTTP endpoints

function sendJson(res, code, value) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("request too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function openAiError(code, message) {
  return { error: { message, type: "deepseek_web_bridge_error", code } };
}

function extractUserText(message) {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content
    .map((part) => (part && part.type === "text" ? part.text || "" : ""))
    .filter(Boolean)
    // dsh-llm-pi-ai puts an English "Image …; request preview WxHpx."
    // metadata line next to every image part. The web model already has
    // the actual image, so omit that provider-internal placeholder.
    .filter((text) => !(/^Image\s.+\brequest preview\s+\d+x\d+px\./i.test(text.trim())))
    .join("\n");
}

function imageFromPart(part) {
  if (!part || typeof part !== "object") return null;
  let url = null;
  let inline = null;
  if (part.type === "image_url") {
    url = typeof part.image_url === "string" ? part.image_url : part.image_url && part.image_url.url;
  } else if (part.type === "image") {
    if (typeof part.data === "string" && part.mimeType) inline = { mime: part.mimeType, data: part.data };
  } else {
    return null;
  }
  let mime;
  let b64;
  if (inline) {
    mime = inline.mime;
    b64 = inline.data;
  } else {
    const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(String(url || ""));
    if (!match) throw new Error("网页桥接只支持内联图片数据（DSH 图片附件）");
    mime = match[1].toLowerCase();
    b64 = match[2];
  }
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(mime)) throw new Error("网页桥接不支持这种图片类型：" + mime);
  const data = Buffer.from(String(b64).replace(/\s+/g, ""), "base64");
  if (!data.length) throw new Error("收到空图片");
  if (data.length > 24 * 1024 * 1024) throw new Error("图片超过 24 MB，网页桥接拒绝上传");
  return { mime: mime === "image/jpg" ? "image/jpeg" : mime.toLowerCase(), data };
}

function extractImagesFromMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (!m || !Array.isArray(m.content)) continue;
    for (const p of m.content) {
      const img = imageFromPart(p);
      if (img) out.push(img);
    }
  }
  if (out.length > 4) throw new Error("一次最多上传 4 张图片");
  return out;
}

function buildWebPrompt(messages) {
  const parts = [];
  const sys = [];
  for (const m of messages) {
    if (m.role === "system" || m.role === "developer") sys.push(extractUserText(m));
  }
  if (sys.filter(Boolean).length) {
    parts.push("【系统设定，请遵守】\n" + sys.filter(Boolean).join("\n"));
  }
  const dialogue = messages.filter((m) => m.role !== "system" && m.role !== "developer");
  if (dialogue.length) {
    parts.push("【对话】");
    for (const m of dialogue) {
      const txt = extractUserText(m);
      if (m.role === "assistant") parts.push("助手：" + txt);
      else parts.push("用户：" + txt);
    }
  }
  parts.push("请直接接着上面的用户消息回答；不要复述这段对话格式。");
  return parts.join("\n\n");
}

function sseChunk(model, id, created, delta, finishReason = null) {
  return {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
}

function streamAnswer(res, { model, text, usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }) {
  const id = "chatcmpl-web-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  const created = Math.floor(Date.now() / 1000);
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const write = (obj) => res.write("data: " + JSON.stringify(obj) + "\n\n");
  write(sseChunk(model, id, created, { role: "assistant", content: "" }));
  write(sseChunk(model, id, created, { content: text }));
  write(sseChunk(model, id, created, {}, "stop"));
  write({ id, object: "chat.completion.chunk", created, model, choices: [], usage });
  res.write("data: [DONE]\n\n");
  res.end();
}

function jsonAnswer(res, { model, text, usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }) {
  const id = "chatcmpl-web-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  sendJson(res, 200, {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage,
  });
}

function pickAssistantText(probe) {
  const md = Array.isArray(probe && probe.markdown) ? probe.markdown : [];
  if (!md.length) return "";
  return md[md.length - 1].text.trim();
}

function parseDeepSeekSse(body) {
  const lines = String(body || "").split(/\r?\n/);
  let eventName = "";
  let answer = "";
  let appendActive = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("data:")) continue;
    if (eventName !== "update_session") continue;
    let data;
    try {
      data = JSON.parse(line.slice(5).trim());
    } catch {
      continue;
    }
    if (!data) continue;
    const fragments = data && data.v && data.v.response && Array.isArray(data.v.response.fragments)
      ? data.v.response.fragments : null;
    if (fragments) {
      const content = fragments
        .filter((f) => f && f.type === "RESPONSE" && typeof f.content === "string")
        .map((f) => f.content)
        .join("");
      if (content.length >= answer.length) answer = content;
      appendActive = false;
      continue;
    }
    if (typeof data.p === "string" && data.p.startsWith("response/fragments/") && data.p.endsWith("/content")) {
      if (data.o === "APPEND" && typeof data.v === "string") {
        answer += data.v;
        appendActive = true;
      } else if (data.o === "SET" && typeof data.v === "string") {
        answer = data.v;
        appendActive = false;
      } else {
        appendActive = false;
      }
    } else if (typeof data.p === "string") {
      appendActive = false;
    } else if (appendActive && typeof data.v === "string") {
      answer += data.v;
    }
  }
  return answer.trim();
}

function acquireWebSlot(maxWaitMs = 15000) {
  if (!busy) {
    busy = true;
    return Promise.resolve(true);
  }
  if (queue.length >= 4) return Promise.resolve(false);
  return new Promise((resolve) => {
    const waiter = { resolve, timer: null };
    waiter.timer = setTimeout(() => {
      const index = queue.indexOf(waiter);
      if (index >= 0) {
        queue.splice(index, 1);
        resolve(false);
        saveStatus();
      }
    }, maxWaitMs);
    waiter.grant = () => {
      clearTimeout(waiter.timer);
      resolve(true);
    };
    queue.push(waiter);
    saveStatus();
  });
}

function releaseWebSlot() {
  const next = queue.shift();
  if (next) {
    next.grant();
    saveStatus();
  } else {
    busy = false;
    saveStatus({ busy: false });
  }
}

async function handleChatCompletion(req, res, body) {
  const id = ++requestSeq;
  const started = Date.now();
  if (!loggedIn) await refreshLogin();
  if (!loggedIn) {
    sendJson(res, 503, openAiError("web_not_logged_in", "DeepSeek 网页端尚未登录；请打开桌面上的“大肥鱼 · DeepSeek 网页桥接”窗口完成登录。"));
    saveStatus({ lastError: "web_not_logged_in" });
    return;
  }
  let images;
  try {
    images = extractImagesFromMessages(body.messages || []);
  } catch (e) {
    sendJson(res, 400, openAiError("web_image_invalid", String(e && e.message || e)));
    saveStatus({ lastError: "web_image_invalid" });
    return;
  }
  const admitted = await acquireWebSlot(15000);
  if (!admitted) {
    sendJson(res, 429, openAiError("web_bridge_busy", "DeepSeek 网页桥接排队超时，请稍后再试。"));
    return;
  }
  if (res.destroyed || res.writableEnded) {
    releaseWebSlot();
    return;
  }
  activeJob = { id, started };
  saveStatus({ lastRequestAt: new Date().toISOString(), busy: true, lastError: null });
  let result;
  let cleanupHref = "";
  try {
    const prompt = buildWebPrompt(body.messages || []);
    log(`request #${id} started, promptChars=${prompt.length}, messages=${(body.messages || []).length}, images=${images.length}`);
    result = await sendPromptOnWeb(prompt, images);
    if (!result.ok) throw new Error(result.error || (result.timeout ? "DeepSeek 网页端超时" : "DeepSeek 网页端没有返回结果"));
    const domText = pickAssistantText(result.after);
    const text = (result.cdpText && result.cdpText.length >= domText.length) ? result.cdpText : domText;
    const textSource = text === result.cdpText && result.cdpText ? "sse" : "dom";
    if (!text) {
      debugFile(`empty-answer-${id}.json`, result);
      throw new Error("DeepSeek 网页端回复为空");
    }
    const elapsed = Date.now() - started;
    log(`request #${id} succeeded, chars=${text.length}, ${elapsed}ms, source=${textSource}, domChars=${domText.length}`);
    saveStatus({ lastSuccessAt: new Date().toISOString(), lastRequestSeconds: +(elapsed / 1000).toFixed(2), lastError: null });
    cleanupHref = result.href;
    if (res.writableEnded) return;
    if (body.stream) streamAnswer(res, { model: body.model || MODEL_ID, text });
    else jsonAnswer(res, { model: body.model || MODEL_ID, text });
  } catch (e) {
    const msg = String(e && e.message || e);
    log(`request #${id} failed: ${msg}`);
    saveStatus({ lastError: msg });
    if (!res.headersSent && !res.writableEnded) sendJson(res, 503, openAiError("web_bridge_failed", msg));
    else if (!res.writableEnded) res.end();
    if (result) debugFile(`failed-${id}.json`, result);
  } finally {
    // Each request uses a fresh web chat. Remove it so the user's DeepSeek web
    // history does not fill up with pet chatter. Failure to clean up is logged
    // only; the chat answer has already been delivered.
    if (!cleanupHref) {
      try { cleanupHref = (await readReady()).href; } catch {}
    }
    const sessionId = extractSessionId(cleanupHref);
    if (sessionId) {
      try {
        const deleted = await pageEval(DELETE_SESSION_FN, sessionId);
        log(`cleanup ${sessionId.slice(0, 8)}… ${deleted.ok ? "ok" : "failed"}`);
      } catch (e) {
        log("cleanup error", String(e && e.message || e));
      }
    }
    activeJob = null;
    releaseWebSlot();
  }
}

function extractSessionId(href) {
  try {
    const m = String(href || "").match(/\/a\/chat\/s\/([a-zA-Z0-9-]+)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

async function handleAdminSend(body, res) {
  if (busy) {
    sendJson(res, 429, { ok: false, error: "busy" });
    return;
  }
  busy = true;
  saveStatus({ busy: true });
  try {
    const result = await sendPromptOnWeb(String(body.text || ""));
    debugFile("admin-send.json", result);
    sendJson(res, 200, { ok: result.ok, error: result.error, answer: pickAssistantText(result.after), href: result.href, elapsedMs: result.elapsedMs, netStatus: result.netStatus });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e && e.message || e) });
  } finally {
    busy = false;
    saveStatus({ busy: false });
  }
}

const DELETE_SESSION_FN = async (sessionId) => {
  const raw = localStorage.getItem("userToken");
  let token = raw;
  let shape = typeof raw;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      shape = typeof parsed;
      if (typeof parsed === "string") token = parsed;
      else if (parsed && typeof parsed === "object") {
        shape = Object.keys(parsed).join(",");
        token = parsed.value || parsed.token || parsed.userToken || parsed.data?.value || null;
      }
    } catch {}
  }
  if (!token) return { ok: false, error: "no user token in localStorage", shape };
  try {
    const response = await fetch("/api/v0/chat_session/delete", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ chat_session_ids: [sessionId] }),
    });
    let payload = null;
    try { payload = await response.json(); } catch {}
    return {
      ok: response.ok, shape,
      status: response.status,
      code: payload?.data?.biz_code ?? payload?.code ?? null,
      msg: payload?.data?.biz_msg ?? payload?.msg ?? null,
    };
  } catch (e) {
    return { ok: false, shape, error: String(e && e.message || e) };
  }
};

async function handleAdminDeleteSession(body, res) {
  try {
    const sessionId = String(body.sessionId || "");
    if (!/^[a-zA-Z0-9-]{8,}$/.test(sessionId)) {
      sendJson(res, 400, { ok: false, error: "invalid sessionId" });
      return;
    }
    const result = await pageEval(DELETE_SESSION_FN, sessionId);
    log("delete session", sessionId.slice(0, 8) + "…", result.ok ? "ok" : String(result.error || result.status));
    sendJson(res, 200, result);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e && e.message || e) });
  }
}

async function route(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (req.method === "GET" && url.pathname === "/health") {
    await refreshLogin();
    sendJson(res, 200, { ...status, loggedIn, net });
    return;
  }
  if (req.method === "GET" && (url.pathname === "/v1/models" || url.pathname === "/models")) {
    sendJson(res, 200, { object: "list", data: [{ id: MODEL_ID, object: "model", created: 0, owned_by: "deepseek-web-local", name: MODEL_NAME }] });
    return;
  }
  if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (e) {
      sendJson(res, 400, openAiError("invalid_json", "invalid JSON request"));
      return;
    }
    await handleChatCompletion(req, res, body);
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/probe") {
    try {
      const probe = await probeDom();
      debugFile("probe-latest.json", probe);
      sendJson(res, 200, probe);
    } catch (e) {
      sendJson(res, 500, { error: String(e && e.message || e) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/send") {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (e) {
      sendJson(res, 400, { ok: false, error: "invalid json" });
      return;
    }
    await handleAdminSend(body, res);
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/delete-session") {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (e) {
      sendJson(res, 400, { ok: false, error: "invalid json" });
      return;
    }
    await handleAdminDeleteSession(body, res);
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/show") {
    restoreBridgeWindow();
    sendJson(res, 200, { ok: true });
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/quit") {
    sendJson(res, 200, { ok: true });
    setTimeout(() => { isQuitting = true; app.quit(); }, 200);
    return;
  }
  sendJson(res, 404, { error: "not found" });
}

async function startServer() {
  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      log("route error", String(e && e.stack || e));
      if (!res.headersSent) sendJson(res, 500, openAiError("bridge_internal_error", String(e && e.message || e)));
      else try { res.end(); } catch {}
    });
  });
  server.listen(PORT, HOST, () => {
    log(`bridge listening at http://${HOST}:${PORT}`);
    saveStatus();
  });
  server.on("error", (e) => {
    log("server error", String(e && e.stack || e));
    saveStatus({ lastError: "listen: " + String(e && e.message || e) });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    // Starting the bridge again while it is already healthy should be silent.
    // Only bring up the web window if the saved web login is actually missing.
    if (!loggedIn && win && !win.isDestroyed()) {
      restoreBridgeWindow();
    }
  });
  app.whenReady().then(async () => {
    try {
      saveStatus({ loggedIn: false });
      await startServer();
      await createWindow();
      createTray();
      setInterval(() => {
        refreshLogin().catch(() => {});
      }, 2000);
      log("bridge ready");
    } catch (e) {
      log("startup error", String(e && e.stack || e));
      saveStatus({ lastError: "startup: " + String(e && e.message || e) });
      if (win && !win.isDestroyed()) win.show();
    }
  });
  app.on("before-quit", () => {
    isQuitting = true;
  });
  // An installed listener keeps the app alive in the tray after all windows close.
  app.on("window-all-closed", () => {});
}
