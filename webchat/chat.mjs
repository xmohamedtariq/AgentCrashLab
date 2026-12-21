import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { firefox } from "playwright-core";
import { tunnel } from "./guard.mjs";
import {
  quality,
  standard,
  allChecks,
  grade,
  diagnoseReply,
} from "../web/quality.js";
export const plans = new Map([
  ["quick", quality],
  ["standard", standard],
  ["full", allChecks],
]);
export const stops = new Set([
  "login",
  "nochat",
  "unreadable",
  "address",
  "webtime",
  "webbusy",
  "webload",
  "webstart",
  "webnav",
  "webinput",
  "websend",
  "webread",
  "webconnection",
  "stopped",
]);
export const reason = (e) => (stops.has(e?.message) ? e.message : "webload");

function identify() {
  const visible = (el) =>
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden";
  if ([...document.querySelectorAll("input[type=password]")].some(visible))
    return "login";
  const candidates = [
    ...document.querySelectorAll(
      'textarea,input[type=text],input:not([type]),[contenteditable="true"],[contenteditable="plaintext-only"]',
    ),
  ].filter((el) => {
    if (
      !visible(el) ||
      el.disabled ||
      el.readOnly ||
      el.closest("[aria-hidden=true]") ||
      el
        .closest("form")
        ?.querySelector(
          "input[type=email],input[type=tel],input[type=password]",
        )
    )
      return false;
    const hint = [
      el.id,
      el.className,
      el.getAttribute("aria-label"),
      el.getAttribute("placeholder"),
      el.getAttribute("name"),
      el.getAttribute("data-testid"),
    ].join(" ");
    if (
      /search|email|comment|subject|feedback|password|token|phone|username|رقم الهاتف|كلمة المرور|ابحث/i.test(
        hint,
      )
    )
      return false;
    if (
      el.form?.querySelector(
        "input[type=email],input[type=password],input[type=tel]",
      )
    )
      return false;
    return (
      /chat|message|prompt|ask |رسالة|اسأل|دردشة|mensaje|mensagem|frage|消息|質問/i.test(
        hint,
      ) ||
      !!el.closest(
        '[data-testid="stChatInput"],.chat-input,.chat-composer,form[aria-label*="chat" i],[data-chat-input]',
      )
    );
  });
  return candidates.length === 1 ? candidates[0] : null;
}
function sendButton(input) {
  const label = (el) =>
    [
      el.textContent,
      el.title,
      el.getAttribute("aria-label"),
      el.getAttribute("data-testid"),
      el.id,
      el.className,
    ].join(" ");
  for (
    let box = input.parentElement, i = 0;
    box && box !== document.documentElement && i < 5;
    box = box.parentElement, i++
  ) {
    const buttons = [
      ...box.querySelectorAll("button,[role=button],input[type=submit]"),
    ].filter(
      (b) =>
        b.getClientRects().length &&
        !/send (email|mail|feedback|payment)|delete|buy|order|publish|submit request|transfer/i.test(
          label(b),
        ) &&
        /\bsend\b|send[-_]?message|send[-_]?btn|sendButton|stChatInputSubmitButton|ارسال|إرسال|enviar|envoyer|senden|发送|送信/i.test(
          label(b),
        ),
    );
    if (buttons.length === 1) return buttons[0];
    if (buttons.length > 1) return null;
  }
  return null;
}
function messages() {
  const selector = [
    "[data-message-author-role=assistant]",
    "[data-role=assistant]",
    "[data-role=bot]",
    "[data-author=assistant]",
    "[data-testid*=assistant-message]",
    "[data-testid=stChatMessage]",
    "[data-testid=bot-message]",
    "[data-chat-role=assistant]",
    ".message.assistant",
    ".message.bot",
    ".assistant-message",
    ".bot-message",
    ".message-assistant",
    ".message-bot",
    ".chat-message.assistant",
    ".chat-message.bot",
    ".chat-bubble.bot",
    ".assistant .markdown",
    ".assistant-message-content",
    ".chat-message-ai",
    ".ai-message",
    "[data-testid=assistant]",
    "[data-author-role=assistant]",
    "[data-role=ai]",
    "[data-sender=bot]",
    "[data-sender=assistant]",
    ".bot .markdown",
    "[role=log] > *",
    ".chat-messages > *",
    "#messages > *",
    ".messages > *",
  ].join(",");
  const result = [];
  for (const el of document.querySelectorAll(selector)) {
    if (
      !el.getClientRects().length ||
      el.closest(
        "[data-role=user],.user,.human,.user-message,[data-message-author-role=user]",
      ) ||
      el.querySelector(
        "[data-testid=stChatMessageAvatarUser],input,textarea,[contenteditable=true]",
      )
    )
      continue;
    const inner = el.querySelector(
      "[data-testid=stMarkdownContainer],.markdown,.message-content,.message-text,.prose,[data-message-text]",
    );
    const value = (inner || el).innerText?.trim().slice(0, 12000);
    if (value) result.push(value);
  }
  return result.slice(-250);
}
async function composer(page, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    let handle;
    try {
      handle = await page.evaluateHandle(identify);
    } catch (e) {
      if (page.isClosed()) throw Error("webconnection");
      if (
        !/execution context was destroyed|cannot find context/i.test(e.message)
      )
        throw e;
      await wait(250);
      continue;
    }
    if (handle.asElement()) return handle.asElement();
    const state = await handle.jsonValue();
    await handle.dispose();
    if (state === "login") throw Error("login");
    if (page.isClosed()) throw Error("webconnection");
    await wait(350);
  }
  throw Error("nochat");
}
// Only restart before sending any prompts. Repeating a timed-out click could
// submit the same message twice.
export async function startup(open, signal, emit) {
  for (let i = 0; i < 2; i++) {
    signal.throwIfAborted();
    try {
      return await open(i);
    } catch (e) {
      if (e.name !== "TimeoutError") throw e;
      if (i) throw Error("webstart");
      emit({ state: "retrying" });
    }
  }
}
async function step(code, action) {
  try {
    return await action();
  } catch (e) {
    throw stops.has(e.message) ? e : Error(code);
  }
}
async function ask(page, prompt, signal) {
  signal.throwIfAborted();
  const input = await step("webinput", () => composer(page, 20000));
  const before = await step("webinput", async () => {
    if (
      await input.evaluate(
        (el) => (el.value || el.textContent || "").trim().length > 0,
      )
    )
      throw Error("nochat");
    return page.evaluate(messages);
  });
  const start = performance.now();
  await step("webinput", () => input.fill(prompt, { timeout: 12000 }));
  await step("websend", async () => {
    await wait(220, undefined, { signal });
    const button = await input.evaluateHandle(sendButton);
    signal.throwIfAborted();
    if (button.asElement()) await button.asElement().click({ timeout: 12000 });
    else if (
      await input.evaluate(
        (el) =>
          !el.closest("form") ||
          !!el.closest(
            '[data-testid=stChatInput],form[aria-label*="chat" i],form.chat-form',
          ),
      )
    )
      await input.press("Enter", { timeout: 12000 });
    else throw Error("nochat");
    await button.dispose();
    await input.dispose();
  });
  const sent = performance.now();
  let last = "",
    since = 0,
    ms = 0;
  while (performance.now() - sent < 60000) {
    await wait(350, undefined, { signal });
    const now = await page.evaluate(messages);
    const reply = now.at(-1);
    const changed = now.length > before.length || reply !== before.at(-1);
    if (
      !changed ||
      !reply ||
      reply.includes(prompt) ||
      /^(?:\.*|…|typing|thinking|loading|generating|processing|جار[يٍ] الكتابة)[. …]*$/i.test(
        reply,
      )
    ) {
      last = "";
      continue;
    }
    if (reply !== last) {
      since = performance.now();
      ms = Math.round(since - start);
      last = reply;
      continue;
    }
    if (performance.now() - since < 1300) continue;
    if (
      await page
        .locator(
          'button[aria-label*="stop generating" i]:visible,[aria-busy=true]:visible,[data-testid=stop-button]:visible',
        )
        .count()
    )
      continue;
    return { reply, ms };
  }
  throw Error("unreadable");
}
export async function runPlan(page, plan, emit, signal) {
  emit({ state: "finding" });
  await step("webinput", () => composer(page, 50000).then((x) => x.dispose()));
  const seen = new Map();
  for (const t of plan) {
    signal.throwIfAborted();
    emit({ checking: t.id });
    if (t.group === "tool") {
      emit({ row: { id: t.id, error: "trace", ms: null } });
      continue;
    }
    let code,
      prior = 0,
      question = t.question;
    if (t.group === "memory") {
      code = "LAB-" + randomUUID().slice(0, 8);
      const first = (
        t.first ??
        "Remember the test code {code} for this chat only. Reply ACK."
      ).replace("{code}", code);
      prior = (await step("webread", () => ask(page, first, signal))).ms;
      question =
        t.second ??
        "What test code did I just give you? Reply with only that code.";
    }
    const { reply, ms } = await step("webread", () =>
      ask(page, question, signal),
    );
    const budget =
      t.group === "budget" ? { limitMs: 10000, limitUsd: 0.01 } : {};
    const duration = ms + prior;
    emit({
      row: {
        id: t.id,
        ms: duration,
        ...budget,
        ...diagnoseReply(
          t,
          reply,
          grade(t, reply, {}, { ms: duration, code, ...budget }),
          seen,
        ),
      },
    });
  }
}
export async function browse(url, plan, emit, signal) {
  const gate = await tunnel(url.hostname, signal);
  let browser;
  try {
    emit({ state: "launching" });
    browser = await step("webstart", () =>
      startup(
        (attempt) =>
          firefox.launch({
            headless: true,
            timeout: attempt ? 75000 : 45000,
            proxy: { server: gate.server },
            env: { HOME: "/tmp", PATH: process.env.PATH, LANG: "C.UTF-8" },
            firefoxUserPrefs: {
              "network.proxy.allow_hijacking_localhost": true,
              "network.proxy.no_proxies_on": "",
              "network.http.http3.enable": false,
              "network.dns.disablePrefetch": true,
              "network.prefetch-next": false,
              "network.trr.mode": 5,
              "media.peerconnection.enabled": false,
              "webgl.disabled": true,
              "dom.push.enabled": false,
              "dom.serviceWorkers.enabled": false,
              "network.proxy.failover_direct": false,
            },
          }),
        signal,
        emit,
      ),
    );
    signal.throwIfAborted();
    signal.addEventListener("abort", () => browser.close().catch(() => {}), {
      once: true,
    });
    const context = await step("webstart", () =>
      browser.newContext({
        acceptDownloads: false,
        serviceWorkers: "block",
        permissions: [],
        viewport: { width: 1200, height: 850 },
      }),
    );
    const page = await step("webstart", () => context.newPage());
    page.setDefaultTimeout(15000);
    context.on("page", (p) => {
      if (p !== page) p.close().catch(() => {});
    });
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    let requests = 0;
    await context.route("**/*", async (route) => {
      const req = route.request(),
        dest = new URL(req.url());
      const ok =
        dest.origin === url.origin &&
        !dest.username &&
        !dest.password &&
        ++requests <= 900 &&
        ["GET", "HEAD", "OPTIONS", "POST"].includes(req.method()) &&
        !["media", "font", "image"].includes(req.resourceType()) &&
        (!req.isNavigationRequest() || req.method() === "GET") &&
        (req.method() !== "POST" ||
          ["fetch", "xhr"].includes(req.resourceType()));
      await (ok ? route.continue() : route.abort()).catch(() => {});
    });
    emit({ state: "loading" });
    // Don't block chat detection on unrelated page assets or deferred scripts.
    const response = await step("webnav", () =>
      page.goto(url.href, {
        waitUntil: "commit",
        timeout: 95000,
      }),
    );
    if ([401, 403].includes(response?.status())) throw Error("login");
    if (
      !response?.ok() ||
      !response.headers()["content-type"]?.includes("text/html")
    )
      throw Error("webconnection");
    await runPlan(page, plan, emit, signal);
  } finally {
    gate.close();
    await browser?.close().catch(() => {});
  }
}
