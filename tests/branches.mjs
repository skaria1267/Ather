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
            return null;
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
  await page.getByText("Prompt modules and preview", { exact: true }).click();
  await page
    .locator(".pref")
    .first()
    .locator("select")
    .last()
    .selectOption("custom");
  await page
    .locator(".pref")
    .first()
    .locator("textarea")
    .last()
    .fill("marker {{model}}");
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
  console.log(
    "PASS: approval approve/deny, prompt substitution, web disabled, artifact preview and persistence (mock IPC)",
  );
  console.log(
    "PASS: wizard, three languages, middle reroll, both branch types, generate with draft, edit, original, rename, stop, reload, narrow view (mock IPC)",
  );
} finally {
  await browser.close();
  server.close();
}
