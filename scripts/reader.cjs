// Optional visible browser bridge. No access to the default profile.
const { chromium } = require("playwright-core");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const dns = require("node:dns").promises;
const blocked = new net.BlockList();
for (const [a, n] of [
  ["0.0.0.0", 8],
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
  ["168.63.129.16", 32],
])
  blocked.addSubnet(a, n);
async function run() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const {
    url,
    channel,
    wait,
    shot,
    action,
    selector,
    download,
    submission,
    exe,
    profile,
    control,
    interactive,
  } = JSON.parse(input);
  const launch = exe ? { executablePath: exe } : { channel };
  if (action === "availability") {
    const instance = await chromium.launchPersistentContext(profile, {
      ...launch,
      headless: false,
      chromiumSandbox: true,
      offline: true,
      serviceWorkers: "block",
      args: ["--disable-background-networking"],
    });
    try {
      const page = instance.pages()[0] || (await instance.newPage());
      await page.setContent("<title>Aether</title><main>Aether</main>");
      if ((await page.locator("main").innerText()) !== "Aether")
        throw Error("Control unavailable");
      console.log(instance.browser()?.version() || channel);
    } finally {
      await instance.close();
    }
    return;
  }
  const target = new URL(url);
  const answers = await dns.lookup(target.hostname, { family: 4, all: true });
  if (
    target.protocol !== "https:" ||
    target.port ||
    target.username ||
    target.password ||
    !answers.length ||
    answers.some((a) => blocked.check(a.address))
  )
    throw Error("Blocked address");
  const context = await chromium.launchPersistentContext(profile, {
    ...launch,
    headless: false,
    chromiumSandbox: true,
    serviceWorkers: "block",
    acceptDownloads: false,
    args: [
      "--disable-background-networking",
      "--no-proxy-server",
      "--host-resolver-rules=MAP " +
        target.hostname +
        " " +
        answers[0].address +
        ", MAP * ~NOTFOUND",
    ],
  });
  try {
    let handling = false;
    const manual = interactive && action === "takeover";
    let awaiting = false,
      attempts = 0;
    await context.route("**/*", async (route) => {
      const r = route.request(),
        to = new URL(r.url());
      if (to.origin !== target.origin || to.username || to.password)
        return route.abort();
      if (["GET", "HEAD"].includes(r.method())) return route.continue();
      // Only the destination origin and method leave the browser. Never inspect login data.
      if (
        !handling ||
        !manual ||
        r.method() !== "POST" ||
        awaiting ||
        ++attempts > 12 ||
        r.redirectedFrom()
      )
        return route.abort();
      awaiting = true;
      try {
        const request = path.join(control, "post");
        const response = path.join(control, "answer-" + attempts);
        const temp = path.join(control, "new-post");
        fs.writeFileSync(
          temp,
          JSON.stringify({
            origin: target.origin,
            method: "POST",
            id: attempts,
          }),
          { flag: "wx" },
        );
        fs.renameSync(temp, request);
        const deadline = Date.now() + 90000;
        while (handling && Date.now() < deadline && !fs.existsSync(response)) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        if (
          !handling ||
          !fs.existsSync(response) ||
          fs.readFileSync(response, "utf8") !== "allow"
        )
          return route.abort();
        return route.continue();
      } finally {
        awaiting = false;
      }
    });
    await context.routeWebSocket("**/*", (ws) => ws.close());
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    if (action === "submit") {
      const endpoint = new URL(submission.endpoint);
      if (
        endpoint.origin !== target.origin ||
        endpoint.username ||
        endpoint.password ||
        endpoint.hash
      )
        throw Error("Blocked endpoint");
      const keys = Object.keys(submission.fields);
      const forms = await page.locator("form").evaluateAll((nodes) =>
        nodes.map((f) => ({
          action: f.action,
          method: f.method,
          inputs: Array.from(f.elements, (e) => [e.name, e.type]),
        })),
      );
      const matches = forms.filter(
        (f) =>
          f.method === "post" &&
          f.action === endpoint.href &&
          keys.every((k) =>
            f.inputs.some(
              ([name, type]) =>
                name === k &&
                [
                  "text",
                  "textarea",
                  "search",
                  "email",
                  "number",
                  "select-one",
                  "tel",
                  "url",
                ].includes(type),
            ),
          ) &&
          (!submission.file ||
            f.inputs.some(([n, t]) => n === "file" && t === "file")),
      );
      if (matches.length !== 1) throw Error("Ambiguous form");
      // The site receives no file handles, browser credentials or access to approved bytes.
      const form = submission.file ? new FormData() : new URLSearchParams();
      for (const [k, v] of Object.entries(submission.fields)) form.append(k, v);
      if (submission.file)
        form.append(
          "file",
          new Blob([Buffer.from(submission.file, "base64")]),
          submission.name,
        );
      const payload = new Response(form);
      const bytes = Buffer.from(await payload.arrayBuffer());
      await page.screenshot({ path: shot, timeout: 8000 });
      const status = await new Promise((resolve, reject) => {
        const req = require("node:https").request(
          endpoint,
          {
            method: "POST",
            agent: false,
            family: 4,
            lookup: (_host, opts, cb) =>
              opts.all
                ? cb(null, [answers[0]])
                : cb(null, answers[0].address, 4),
            headers: {
              "content-type": payload.headers.get("content-type"),
              "content-length": bytes.length,
            },
            signal: AbortSignal.timeout(20000),
          },
          (response) => {
            resolve(response.statusCode);
            response.destroy();
          },
        );
        req.on("error", reject);
        req.end(bytes);
      });
      console.log(status);
      return;
    }
    let source = page.locator("body");
    if (action === "takeover") {
      handling = true;
      fs.writeFileSync(path.join(control, "ready"), "1", { flag: "wx" });
      const until = Date.now() + 600000;
      while (!fs.existsSync(path.join(control, "resume"))) {
        if (page.isClosed() || Date.now() >= until)
          throw Error("Session closed");
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      handling = false;
      if (
        new URL(page.url()).origin !== target.origin ||
        (await page.locator('input[type="password"]:visible').count())
      )
        throw Error("Finish login before resuming");
    }
    if (action === "follow") {
      if (!selector || selector.includes(">>") || selector.length > 350)
        throw Error("Invalid selector");
      const link = page.locator("css=" + selector);
      if ((await link.count()) !== 1) throw Error("Expected one link");
      const href = await link.getAttribute("href");
      if (!href) throw Error("Missing link");
      const next = new URL(href, page.url());
      if (
        next.origin !== target.origin ||
        next.username ||
        next.password ||
        next.protocol !== "https:"
      )
        throw Error("Blocked target");
      await page.goto(next.href, {
        waitUntil: "domcontentloaded",
        timeout: 25000,
      });
    }
    if (action === "locate" || action === "download") {
      if (
        selector.includes(">>>") ||
        selector.includes(">>") ||
        selector.length > 350
      )
        throw Error("Invalid selector");
      const element = page.locator("css=" + selector);
      await element.waitFor({ state: "visible", timeout: 9000 });
      await element.scrollIntoViewIfNeeded();
      if (action === "locate") source = element;
      else {
        const href = await element.getAttribute("href");
        if (!href) throw Error("Expected a link");
        const file = new URL(href, page.url());
        if (file.origin !== target.origin || file.username || file.password)
          throw Error("Blocked target");
        const bytes = await page.evaluate(async (href) => {
          const r = await fetch(href, {
            redirect: "error",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.timeout(20000),
          });
          if (
            !r.ok ||
            !r.headers
              .get("content-type")
              ?.toLowerCase()
              .startsWith("application/pdf")
          )
            throw Error("Expected PDF");
          let body = r.body.getReader(),
            size = 0,
            parts = [];
          for (;;) {
            let { done, value } = await body.read();
            if (done) break;
            size += value.length;
            if (size > 8 * 1024 * 1024) {
              await body.cancel();
              throw Error("Size limit");
            }
            for (let i = 0; i < value.length; i += 8192)
              parts.push(String.fromCharCode(...value.subarray(i, i + 8192)));
          }
          return btoa(parts.join(""));
        }, file.href);
        const buf = Buffer.from(bytes, "base64");
        if (
          buf.length > 8 * 1024 * 1024 ||
          buf.subarray(0, 5).toString() !== "%PDF-"
        )
          throw Error("Invalid download");
        require("node:fs").writeFileSync(download, buf, { flag: "wx" });
      }
    }
    if (action !== "takeover")
      await page.waitForTimeout(1000 * Math.max(2, Math.min(60, wait)));
    if (new URL(page.url()).origin !== target.origin)
      throw Error("Origin changed");
    if (await page.locator('input[type="password"]:visible').count())
      throw Error("Sensitive page");
    await page.screenshot({
      path: shot,
      timeout: 8000,
      mask: [page.locator('input, textarea, [contenteditable="true"], iframe')],
    });
    if (action === "links") {
      const links = await page
        .locator("a[href]")
        .evaluateAll((nodes) =>
          nodes.slice(0, 100).map((a) => [a.innerText.slice(0, 100), a.href]),
        );
      const safe = links.flatMap(([text, url]) => {
        try {
          const u = new URL(url);
          return u.protocol === "https:" &&
            u.origin === target.origin &&
            !u.username &&
            !u.password
            ? [[text, u.pathname]]
            : [];
        } catch {
          return [];
        }
      });
      console.log(JSON.stringify(safe).slice(0, 5000));
      return;
    }
    console.log((await page.title()).slice(0, 200));
    const text = await source.evaluate(
      (el) => {
        const copy = el.cloneNode(true);
        if (
          copy.matches("input,textarea,script,style,iframe,[contenteditable]")
        )
          return "";
        copy
          .querySelectorAll(
            "input,textarea,script,style,iframe,noscript,[contenteditable],[hidden],[aria-hidden=true]",
          )
          .forEach((n) => n.remove());
        return (copy.textContent || "").replace(/\s+/g, " ").slice(0, 5000);
      },
      undefined,
      { timeout: 4000 },
    );
    if (new URL(page.url()).origin !== target.origin)
      throw Error("Origin changed");
    console.log(text);
  } finally {
    await context.close();
  }
}
run().catch(() => {
  console.error("Browser closed, missing or blocked");
  process.exitCode = 1;
});
