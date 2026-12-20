import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const server = createServer((req, res) => {
  const name = {
    "/": "index.html",
    "/app.js": "app.js",
    "/app.css": "app.css",
  }[req.url];
  if (!name) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    name.endsWith("js")
      ? "application/javascript"
      : name.endsWith("css")
        ? "text/css"
        : "text/html; charset=utf-8",
  );
  res.end(readFileSync("dist/" + name));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ||
    (process.platform === "win32"
      ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
      : "/usr/bin/chromium"),
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 760 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => console.log(e));
  await page.addInitScript(() => {
    let calls = [],
      cancel;
    window.calls = calls;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (cmd, a) => {
        switch (cmd) {
          case "browser_sessions":
            return window.browserSites || [];
          case "close_browser":
            window.browserSites = [];
            return;
          case "manual_browser": {
            window.manualOrigin = a.origin;
            for (const action of ["takeover", "browser_draft"]) {
              a.channel.onmessage({
                ask: {
                  action,
                  detail: { text: "Manual sample" },
                  ticket: action,
                  target: "local",
                  folder: "",
                  model: "a",
                },
              });
              const approved = await new Promise((r) => (window.resume = r));
              if (!approved) throw "denied";
              a.channel.onmessage({ ask: null });
            }
            return "Manual sample";
          }
          case "browser_dns_check":
            window.dnsTarget = a.domain;
            if (a.domain === "www.bing.com") throw "browser_virtual";
            return;
          case "load":
            return {
              providers: JSON.parse(localStorage.ps || "[]"),
              state: JSON.parse(localStorage.state || "{}"),
            };
          case "save":
            localStorage.state = JSON.stringify(a.data);
            break;
          case "stage_key":
            return "mock-handle";
          case "discard_key":
            return;
          case "resolve":
            return "https://sample.example/v1/chat/completions";
          case "probe":
            window.probe = a.feature;
            return true;
          case "models":
            return ["a", "b"];
          case "configure":
            localStorage.ps = JSON.stringify([a.p]);
            break;
          case "plugin:dialog|open":
            return "C:/fixture";
          case "dropped":
            return { folder: a.path };
          case "inspect":
            return a.mode === "list"
              ? [{ name: "01.csv", dir: false, size: 30 }]
              : "sales";
          case "recover":
            return JSON.parse(localStorage.pending || "null");
          case "history_summary":
            window.summaryRequest = a;
            return {
              text: "Historical facts",
              usage: { prompt_tokens: 200, completion_tokens: 8 },
            };
          case "permissions":
            return [];
          case "journal":
            return [];
          case "decide":
            window.resume(a.allow);
            return;
          case "chat":
            if (a.options.folder) {
              window.agentPayload = { ...a, channel: null };
              a.channel.onmessage({
                log: {
                  kind: "intent",
                  time: Date.now(),
                  round: 1,
                  name: "summarize_csv",
                },
              });
              a.channel.onmessage({
                ask: {
                  ticket: "t",
                  action: "summarize",
                  folder: a.options.folder,
                  target: "https://sample.example",
                  model: "a",
                  detail: ["01.csv", "02.csv"],
                },
              });
              const allow = await new Promise((r) => (window.resume = r));
              a.channel.onmessage({ ask: null });
              if (!allow) throw "denied";
              a.channel.onmessage({
                log: {
                  kind: "artifact",
                  time: Date.now(),
                  round: 1,
                  folder: a.options.folder,
                  file: {
                    path: "outputs/Sales.xlsx",
                    verified: "xlsx",
                    size: 2048,
                    hash: "abc",
                    total: 300,
                    groups: 2,
                  },
                },
              });
              return { text: "Workbook" };
            }
            calls.push(a.history);
            if (a.history.at(-1).text === "slow")
              return new Promise((_, reject) => (cancel = reject));
            a.channel.onmessage({ text: "Streaming" });
            return { text: "Result " + calls.length };
          case "stop":
            cancel("stopped");
            break;
          default:
            throw Error(cmd);
        }
      },
    };
  });
  await page.goto("http://127.0.0.1:" + server.address().port);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  if (process.env.SHOTS) await page.screenshot({ path: "../first.png" });
  await page.getByText("配置模型", { exact: true }).click();
  await btn("下一步").click();
  await page.getByLabel("供应商名称").fill("Demo");
  await page.getByLabel("基础地址").fill("https://sample.example");
  await page.locator("input[type=password]").fill("not-a-key");
  await btn("下一步").click();
  await btn("测试连接并刷新模型").click();
  await btn("下一步").click();
  await page.locator(".wizard .advanced summary").click();
  page.once("dialog", (d) => d.accept());
  await btn("测试图片识别").click();
  await page.getByText(/样例通过/).waitFor();
  assert.equal(await page.evaluate(() => window.probe), "image");
  await btn("收藏").first().click();
  await btn("保存并开始聊天").click();
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.ps)[0].extra.caps.a.image,
    ),
    "yes",
  );
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.ps)[0].extra.favorites[0],
    ),
    "a",
  );
  await page.locator("aside select").selectOption("1");
  await btn("傳送").waitFor();
  await page.locator("aside select").selectOption("2");
  const send = async (s) => {
    await page.locator(".entry textarea").fill(s);
    await btn("Send").click();
  };
  await send("First");
  await page.getByText("Result 1", { exact: true }).waitFor();
  await send("Later");
  await page.getByText("Result 2", { exact: true }).waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: "../chat.png" });
  await btn("Regenerate").first().click();
  await page.getByText("Result 3", { exact: true }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => window.calls[2].map((x) => x.text)),
    ["First"],
  );
  await btn("Previous branch").click();
  await page.getByText("Result 2", { exact: true }).waitFor();
  await btn("Branch from here").nth(1).click();
  assert.equal(await page.locator("article").count(), 2);
  await btn("Previous branch").click();
  await btn("Previous branch").click();
  await btn("Branch from here").first().click();
  assert.equal(await page.locator("article").count(), 1);
  await page.locator(".entry textarea").fill("draft");
  await btn("Generate reply").click();
  await page.getByText("Result 4", { exact: true }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => window.calls.at(-1).map((x) => x.text)),
    ["First"],
  );
  assert.equal(await page.locator(".entry textarea").inputValue(), "draft");
  await btn("Edit in branch").first().click();
  assert.equal(await page.locator(".entry textarea").inputValue(), "First");
  await send("edited");
  await page.getByText("Result 5", { exact: true }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => window.calls.at(-1).map((x) => x.text)),
    ["edited"],
  );
  await page.locator(".title").click();
  await page.locator("input.rename").fill("Fork");
  await page.keyboard.press("Enter");
  await send("slow");
  await page.locator("header .red").click();
  await page.getByText("Stopped", { exact: false }).first().waitFor();
  await page.waitForTimeout(200);
  await page.reload();
  await page.locator("header .title").waitFor();
  assert.equal(await page.locator("header .title").textContent(), "Fork");
  assert.equal(await page.locator("aside select").inputValue(), "2");
  assert.equal(await page.locator(".thread").count(), 5);
  await page.setViewportSize({ width: 470, height: 600 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    470,
  );
  await page.setViewportSize({ width: 1320, height: 810 });
  await btn("Open folder").click();
  await page.locator(".modal .primary").click();
  await btn("01.csv").waitFor();
  await btn("Settings").click();
  await btn("Prompts").click();
  await page.getByText("Prompt modules and preview", { exact: true }).waitFor();
  await page.getByLabel("Workspace instructions").selectOption("custom");
  await page.getByLabel("Custom workspace prompt").fill("marker {{model}}");
  await page.keyboard.press("Escape");
  await send("Sum");
  await btn("Deny").click();
  await page
    .getByText("Denied. Task stopped.", { exact: false })
    .first()
    .waitFor();
  assert.equal(await page.locator("article strong").count(), 0);
  await send("Try");
  await btn("Allow").click();
  await page.getByText("outputs/Sales.xlsx", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => window.agentPayload.prompt),
    "marker a",
  );
  assert.equal(
    await page.evaluate(() => window.agentPayload.options.search),
    "",
  );
  await btn("Preview").click();
  await page
    .getByText("sales", { exact: true })
    .first()
    .waitFor()
    .catch(async () => {
      assert.ok(
        (await page.locator("article").last().innerText()).includes("sales"),
      );
    });
  if (process.env.SHOTS) await page.screenshot({ path: "../work.png" });
  await page.waitForTimeout(250);
  await page.reload();
  await page.getByText("outputs/Sales.xlsx", { exact: true }).waitFor();
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.state),
      c = d.threads.find((t) => t.id === d.current);
    localStorage.pending = JSON.stringify({
      run: "old-task",
      provider: c.provider,
      model: c.model,
      known: true,
      folder: c.folder,
      files: [{ path: "outputs/Sales.xlsx", matches: true }],
      pending: [],
    });
  });
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await btn("Resume file steps").click();
  await btn("Deny").click();
  const opts = await page.evaluate(() => window.agentPayload.options);
  assert.equal(opts.previous_run, "old-task");
  assert.equal(opts.resume_files, true);
  assert.equal(opts.recovery, true);
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    delete localStorage.pending;
    const ps = JSON.parse(localStorage.ps);
    ps[0].extra.modelContext = { a: 180 };
    localStorage.ps = JSON.stringify(ps);
    const d = JSON.parse(localStorage.state),
      c = d.threads.find((t) => t.id === d.current);
    delete c.folder;
    c.messages = [
      { role: "user", text: "pin", pinned: true },
      { role: "assistant", text: "protected" },
      { role: "user", text: "attached".repeat(60), fileText: true },
      { role: "assistant", text: "old answer" },
      { role: "user", text: "later" },
      { role: "assistant", text: "recent" },
    ];
    c.partial = { role: "assistant", text: "Saved partial" };
    localStorage.state = JSON.stringify(d);
  });
  await page.reload();
  await page.getByText("Saved partial", { exact: true }).waitFor();
  await send("test context");
  await page.locator(".historyReview").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator(".entry textarea").inputValue(),
    "test context",
  );
  await btn("Send").click();
  await page
    .getByText("Summarize with current model (optional)", { exact: true })
    .click();
  page.once("dialog", (d) => d.accept());
  await btn("Generate summary, may incur charges").click();
  await page
    .getByText(/Summary usage/)
    .first()
    .waitFor();
  const summary = await page.evaluate(() => window.summaryRequest.text);
  assert.equal(summary, "assistant: old answer");
  await page.locator(".historyReview .primary").click();
  await page.getByText("Result 1", { exact: true }).waitFor();
  const submitted = await page.evaluate(() =>
    window.calls.at(-1).map((m) => m.text),
  );
  assert.deepEqual(submitted.slice(0, 4), [
    "pin",
    "protected",
    "later",
    "recent",
  ]);
  assert.ok(submitted.at(-1).includes("Historical facts"));
  assert.ok(!JSON.stringify(submitted).includes("attached"));
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const ps = JSON.parse(localStorage.ps);
    ps[0].extra.modelContext.a = 0;
    localStorage.ps = JSON.stringify(ps);
  });
  await page.reload();
  await page.locator(".entry textarea").fill("draft preserved");
  await btn("Compress context").click();
  await page.locator(".compactRange input").fill("1");
  await page.locator(".historyReview textarea").last().fill("Local notes only");
  await btn("Save compression").click();
  assert.equal(await page.evaluate(() => window.calls.length), 0);
  assert.equal(
    await page.locator(".entry textarea").inputValue(),
    "draft preserved",
  );
  await page.waitForTimeout(250);
  await page.reload();
  await btn("Send").click();
  await page.waitForFunction(() => window.calls.length === 1);
  const compacted = await page.evaluate(() =>
    window.calls[0].map((m) => m.text),
  );
  assert.ok(compacted.at(-1).includes("Local notes only"));
  assert.ok(!compacted.join("").includes("attached"));
  assert.ok(compacted.includes("protected"));
  await btn("Compress context").click();
  await btn("Restore context").click();
  await send("after restoring");
  await page.waitForFunction(() => window.calls.length === 2);
  assert.ok(
    await page.evaluate(() =>
      window.calls.at(-1).some((m) => m.text.includes("attached")),
    ),
  );
  console.log(
    "PASS: manual compression without budget, no automatic request, draft, restart, pinned turns and undo",
  );
  console.log(
    "PASS: interrupted turn, file resume, pinned pairs, summary consent and attachment exclusion (mock IPC)",
  );
  console.log(
    "PASS: approval approve/deny, prompt substitution, web disabled, artifact preview and persistence (mock IPC)",
  );
  console.log(
    "PASS: wizard, three languages, middle reroll, both branch types, generate with draft, edit, original, rename, stop, reload, narrow view (mock IPC)",
  );
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.state);
    const c = d.threads.find((x) => x.id === d.current);
    d.prefs = { ...d.prefs, browser: "msedge", naming: false };
    Object.assign(c, {
      folder: "",
      mode: "auto",
      rules: "",
      search: "",
      panelOpen: false,
      compression: undefined,
      messages: [],
      draft: "",
    });
    localStorage.state = JSON.stringify(d);
  });
  await page.reload();
  await page.getByLabel("Reasoning effort").selectOption("medium");
  await page.evaluate(() => {
    const ipc = window.__TAURI_INTERNALS__,
      orig = ipc.invoke;
    ipc.invoke = async (cmd, a) => {
      if (cmd === "scan_apps") return { Playwright: "test" };
      if (cmd !== "chat") return orig(cmd, a);
      window.payload = { opts: a.options, prompt: a.prompt };
      window.feed = a.channel;
      return new Promise((resolve) => (window.finish = resolve));
    };
  });
  const atBottom = () =>
    page
      .waitForFunction(() => {
        const el = document.querySelector(".messages");
        return (
          el.scrollHeight > el.clientHeight &&
          el.scrollHeight - el.clientHeight - el.scrollTop <= 2 &&
          !document.querySelector(".jump")
        );
      })
      .catch(async (e) => {
        console.log(
          "Feed geometry",
          await page.locator(".messages").evaluate((el) => ({
            height: el.clientHeight,
            width: el.clientWidth,
            offset: el.scrollTop,
            total: el.scrollHeight,
            jump: !!document.querySelector(".jump"),
            articles: el.querySelectorAll("article").length,
            viewport: [innerWidth, innerHeight],
          })),
        );
        throw e;
      });
  for (let i = 0; i < 3; i++) {
    await send("turn " + i);
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate((i) => {
      window.finish({
        thought: i === 0 ? "visible summary" : "",
        usage: { reasoning_tokens: 3 },
        text: ("### News\n\n" + "- **News** item\n".repeat(12) + "\n").repeat(
          3,
        ),
      });
      window.finish = null;
    }, i);
    await btn("Send").waitFor();
    await atBottom();
  }
  assert.equal(await page.evaluate(() => window.payload.opts.effort), "medium");
  const feed = page.locator(".messages");
  assert.equal(await feed.locator("article").count(), 6);
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, -30000);
  await page.waitForFunction(
    () => document.querySelector(".messages").scrollTop === 0,
  );
  await page.locator(".reasoning summary").first().click();
  assert.equal(
    await page.locator(".reasoning pre").first().innerText(),
    "visible summary",
  );
  assert.equal(
    await page.getByText(/No readable reasoning returned/).count(),
    2,
  );
  await btn("Jump to latest").click();
  await atBottom();
  // Simulate a delayed jump event on the same frame as a shrinking viewport.
  await feed.evaluate((el) => {
    el.style.bottom = "80px";
    el.dispatchEvent(new Event("scroll"));
  });
  await atBottom();
  await feed.evaluate((el) => el.style.removeProperty("bottom"));
  await atBottom();
  await page.setViewportSize({ width: 980, height: 520 });
  await atBottom();
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("Web", { exact: true }).selectOption("browser");
  await send("stream");
  await page.waitForFunction(() => !!window.finish);
  const req = await page.evaluate(() => window.payload);
  assert.equal(req.opts.search, "browser");
  assert.equal(req.opts.browser, "msedge");
  assert.match(req.prompt, /Edge/);
  const emit = (n) =>
    page.evaluate(
      (n) =>
        window.feed.onmessage({
          thought: "public",
          text: "long paragraph\n\n".repeat(n),
        }),
      n,
    );
  for (const allow of [false, true]) {
    await page.evaluate((allow) => {
      window.decision = null;
      window.resume = (value) => {
        window.decision = value;
        window.feed.onmessage({ ask: null });
      };
      window.feed.onmessage({
        ask: {
          ticket: "hop-" + allow,
          action: "browser_redirect_review",
          model: "a",
          target: "https://sample.example",
          folder: "",
          detail: {
            browser: "msedge",
            action: "read",
            hop: 1,
            from: "https://www.example.org",
            to: "https://other.example",
            url: "https://other.example/?q=redirect-private-marker",
          },
        },
      });
    }, allow);
    const card = page.locator(".redirect-review");
    await card.waitFor();
    assert.match(await card.innerText(), /https:\/\/other\.example/);
    assert.equal(await card.locator("pre").isVisible(), false);
    await card.locator("summary").click();
    assert.match(
      await card.locator("pre").innerText(),
      /redirect-private-marker/,
    );
    await btn(allow ? "Open new site once" : "Deny").click();
    await card.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.decision), allow);
  }
  console.log("PASS: redirect preview, explicit accept and deny (mock IPC)");
  await emit(30);
  await atBottom();
  await page.mouse.move(620, 230);
  await page.mouse.wheel(0, -50);
  await btn("Jump to latest").waitFor();
  const held = await feed.evaluate((el) => el.scrollTop);
  await emit(44);
  await page.waitForFunction(
    () =>
      document.querySelector("article:last-child .markdown").textContent
        .length > 600,
  );
  assert.equal(await feed.evaluate((el) => el.scrollTop), held);
  await page.mouse.wheel(0, -30000);
  await page.waitForFunction(
    () => document.querySelector(".messages").scrollTop === 0,
  );
  await emit(60);
  await btn("Jump to latest").click();
  await atBottom();
  await page.evaluate(() =>
    window.finish({ thought: "public", text: "Final answer" }),
  );
  await page.getByText("Final answer", { exact: true }).waitFor();
  await atBottom();
  await page.reload();
  await page.getByText("Final answer", { exact: true }).waitFor();
  await atBottom();
  assert.equal(await feed.locator("article").count(), 8);
  assert.ok(
    !(await page.evaluate(() =>
      localStorage.state.includes("redirect-private-marker"),
    )),
  );
  await feed.focus();
  await page.keyboard.press("Home");
  await page.waitForFunction(
    () => document.querySelector(".messages").scrollTop === 0,
  );
  await page.keyboard.press("End");
  await atBottom();
  console.log(
    "PASS: long history, resize, scroll during streaming, keyboard, jump, restart, reasoning, browser-only chat (mock IPC)",
  );
  await page.setViewportSize({ width: 1320, height: 810 });
  await page.evaluate(() => (window.browserSites = ["https://other.example"]));
  await btn("Take control").click();
  await btn("Hand back to AI").click();
  await btn("Add to draft").click();
  await page.waitForFunction(() =>
    document.querySelector(".compose textarea").value.includes("Manual sample"),
  );
  assert.equal(
    await page.evaluate(() => window.manualOrigin),
    "https://other.example",
  );
  await btn("Close browser").click();
  await page.locator(".browser-bar").waitFor({ state: "detached" });
  await page.locator(".compose textarea").fill("");
  console.log(
    "PASS: visible session, manual handoff, review to draft without model, close",
  );
  await btn("Settings").click();
  await btn("Local apps").click();
  assert.equal(await page.evaluate(() => window.dnsTarget), undefined);
  await btn("Check DNS").click();
  await page.getByText(/DNS returned a 198/).waitFor();
  assert.equal(await page.evaluate(() => window.dnsTarget), "www.bing.com");
  await page.getByText("- 'www.bing.com'", { exact: true }).waitFor();
  await page.getByLabel("Domain to check").fill("example.org");
  await btn("Check DNS").click();
  await page.getByText(/Public IPv4 resolved/).waitFor();
  assert.equal(await page.evaluate(() => window.calls.length), 0);
  console.log("PASS: explicit DNS check, fake-IP help, no chat request");
  await page.evaluate(() => {
    const ps = JSON.parse(localStorage.ps);
    const d = JSON.parse(localStorage.state);
    const c = d.threads.find((x) => x.id === d.current);
    ps.find((x) => x.id === c.provider).protocol = "claude";
    c.effort = "";
    c.search = "";
    localStorage.ps = JSON.stringify(ps);
    localStorage.state = JSON.stringify(d);
  });
  await page.reload();
  const effort = page.getByLabel("Reasoning effort");
  assert.equal(
    await effort.locator("option:checked").textContent(),
    "Provider default",
  );
  await effort.selectOption("adaptive");
  await page.waitForFunction(() => {
    const d = JSON.parse(localStorage.state);
    return d.threads.find((x) => x.id === d.current).effort === "adaptive";
  });
  await page.reload();
  assert.equal(await effort.inputValue(), "adaptive");
  console.log(
    "PASS: explicit Claude adaptive summary selection survives restart",
  );
} finally {
  await browser.close();
  server.close();
}
