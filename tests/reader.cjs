// Inject fixtures only in the test process. The shipped bridge has no mock mode.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { Readable } = require("node:stream");
const [scenario, action] = process.argv.slice(2);
const script = path.resolve(process.env.TEST_BRIDGE || "scripts/reader.cjs");
if (!scenario) {
  const cases = [
    ["dns", "read", "dns"],
    ["reserved", "read", "virtual"],
    ["reserved", "links", "virtual"],
    ["reserved", "dns_check", "virtual"],
    ["mixed", "links", "address"],
    ["public", "dns_check", "public-ipv4"],
    ["public", "read", "launch"],
    ["connection", "read", "connection"],
    ["tls", "links", "tls"],
    ["redirect", "read", "redirect"],
    ["redirect", "links", "redirect"],
    ["redirect", "takeover", "redirect"],
    ["insecure", "read", "redirect"],
    ["credentials", "read", "redirect"],
    ["post", "read", "redirect"],
  ];
  if (process.env.TEST_BRIDGE) {
    for (const browser of ["msedge", "chrome"]) {
      cases.push(
        [browser, "read", "Example text"],
        [browser + "-session", "read", "Session reused"],
        [browser, "links", "Example link"],
        [browser + "-302", "read", "redirect"],
        [browser + "-script", "links", "redirect"],
      );
    }
  }
  for (const [name, action, expect] of cases) {
    const parent = fs.mkdtempSync(
      path.join(require("node:os").tmpdir(), "aether-check-"),
    );
    try {
      const result = spawnSync(process.execPath, [__filename, name, action], {
        encoding: "utf8",
        timeout: 45000,
        env: { ...process.env, TEST_PROFILE: parent },
      });
      if (result.error) throw result.error;
      const ok = [
        "public-ipv4",
        "Example text",
        "Example link",
        "Session reused",
      ].includes(expect);
      const proposed = name === "redirect" || /-(302|script)$/.test(name);
      assert.equal(result.status, ok ? 0 : proposed ? 2 : 1, result.stderr);
      assert.equal(
        result.stderr.trim(),
        ok ? "" : "AETHER_BRIDGE:browser_" + expect,
      );
      assert.equal(result.stdout.includes("private-marker"), false);
      if (ok) assert.ok(result.stdout.includes(expect), result.stdout);
      else if (proposed) {
        assert.deepEqual(JSON.parse(result.stdout), {
          redirect: "https://other.example/search?q=term",
        });
        assert.ok(!fs.existsSync(path.join(parent, "page.png")));
      } else assert.equal(result.stdout, "");
      if (action !== "dns_check" && ok)
        assert.ok(fs.statSync(path.join(parent, "page.png")).size > 0);
      console.log("PASS: browser", name, action, expect);
    } finally {
      fs.rmSync(parent, {
        recursive: true,
        force: true,
        maxRetries: 6,
        retryDelay: 250,
      });
    }
  }
} else {
  const [channel, mode] = scenario.split("-");
  const realBrowser = ["msedge", "chrome"].includes(channel);
  const { chromium } = createRequire(script)("playwright-core");
  const dns = require("node:dns").promises;
  dns.lookup = async (hostname, options) => {
    assert.equal(hostname, "www.bing.com");
    assert.deepEqual(options, { family: 4, all: true });
    if (scenario === "dns") throw Error("private-marker");
    const addresses =
      scenario === "reserved"
        ? ["198.18.0.9"]
        : scenario === "mixed"
          ? ["93.184.216.34", "127.0.0.1"]
          : ["93.184.216.34"];
    return addresses.map((address) => ({ address, family: 4 }));
  };
  let session,
    launches = 0;
  const launch = chromium.launchPersistentContext.bind(chromium);
  chromium.launchPersistentContext = async (dir, opts) => {
    if (
      [
        "connection",
        "tls",
        "redirect",
        "credentials",
        "insecure",
        "post",
      ].includes(scenario)
    ) {
      const page = {
        on(_, fn) {
          this.handler = fn;
        },
        off() {},
        isClosed: () => false,
        mainFrame: () => page,
        goto: async () => {
          if (!["connection", "tls"].includes(scenario))
            page.handler({
              isNavigationRequest: () => true,
              frame: () => page,
              method: () => (scenario === "post" ? "POST" : "GET"),
              url: () =>
                scenario === "credentials"
                  ? "https://user:pass@other.example/"
                  : scenario === "insecure"
                    ? "http://other.example/"
                    : "https://other.example/search?q=term#private-marker",
            });
          throw Error(
            scenario === "tls"
              ? "net::ERR_CERT_AUTHORITY_INVALID private-marker"
              : "net::ERR_CONNECTION_RESET private-marker",
          );
        },
      };
      return {
        newCDPSession: async () => ({
          on() {},
          send: async () => ({ frameTree: { frame: { id: "main" } } }),
        }),
        pages: () => [page],
        route: async () => {},
        routeWebSocket: async () => {},
        close: async () => {},
      };
    }
    if (!realBrowser) {
      if (scenario !== "public" || action === "dns_check") process.exit(92);
      throw Error("private-marker");
    }
    assert.equal(opts.channel, channel);
    const context = await launch(dir, { ...opts, offline: true });
    session = context;
    launches++;
    const newRoute = context.route.bind(context);
    context.route = async (...args) => {
      await newRoute(...args);
      // Last registered route intercepts before network I/O. Never access the real site.
      await newRoute("**/*", (route) => {
        if (new URL(route.request().url()).origin !== "https://www.bing.com")
          return route.fallback();
        if (route.request().method() === "POST") return route.fallback();
        const target = "https://other.example/search?q=term#private-marker";
        if (mode === "302")
          return route.fulfill({
            status: 302,
            headers: { location: target },
            body: "",
          });
        if (mode === "script")
          return route.fulfill({
            contentType: "text/html",
            body:
              '<script>setTimeout(()=>location.href="' +
              target +
              '",100)</script>',
          });
        return route.fulfill({
          contentType: "text/html",
          body: '<html><title>Example</title><body>Example text <a href="/test">Example link</a></body></html>',
        });
      });
    };
    return context;
  };
  const p = process.env.TEST_PROFILE;
  const data = {
    channel: realBrowser ? channel : "msedge",
    reviewRedirect: true,
    action,
    wait: 2,
    profile: path.join(p, "profile"),
    url: "https://www.bing.com/?secret=private-marker",
    shot: path.join(p, "page.png"),
    selector: "",
  };
  if (mode === "session") {
    process.argv[2] = "--chat";
    const stream = new (require("node:stream").PassThrough)();
    Object.defineProperty(process, "stdin", { value: stream });
    const log = console.log;
    let accept;
    console.log = (line) => accept(JSON.parse(line));
    require(script);
    async function testSession() {
      const invoke = (op) =>
        new Promise((r) => {
          accept = r;
          stream.write(JSON.stringify({ ...data, ...op }) + "\n");
        });
      const waitFor = async (file) => {
        for (let i = 0; i < 140 && !fs.existsSync(path.join(p, file)); i++)
          await new Promise((r) => setTimeout(r, 70));
        assert.ok(fs.existsSync(path.join(p, file)), file);
      };
      const initial = await invoke({});
      assert.equal(initial.exit, 0);
      const page = session.pages()[0];
      const handoff = invoke({ action: "takeover", control: p, current: true });
      await waitFor("ready");
      await page.evaluate(() => {
        document.body.textContent = "After manual interaction";
        history.pushState({}, "", "/results");
        fetch("/check", { method: "POST", body: "private-marker" }).catch(
          () => {},
        );
      });
      await waitFor("post");
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(p, "post"), "utf8")),
        { method: "POST", origin: "https://www.bing.com", id: 1 },
      );
      fs.writeFileSync(path.join(p, "answer-1"), "deny");
      await page.waitForTimeout(250);
      fs.writeFileSync(path.join(p, "resume"), "1");
      assert.match((await handoff).stdout, /After manual interaction/);
      const again = await invoke({ action: "current", current: true });
      assert.equal(again.exit, 0);
      assert.match(again.stdout, /After manual interaction/);
      assert.equal(launches, 1);
      assert.ok(!page.isClosed());
      assert.equal(page.url(), "https://www.bing.com/results");
      await page.setContent('<input type="password" value="private-marker">');
      const sensitive = await invoke({ action: "current", current: true });
      assert.equal(sensitive.stderr, "AETHER_BRIDGE:browser_sensitive");
      assert.equal(sensitive.stdout, "");
      assert.ok(!page.isClosed());
      log("Session reused");
      await session.close();
    }
    testSession().catch((e) => {
      console.error(e.name, e.message.slice(0, 200));
      process.exit(1);
    });
  } else {
    Object.defineProperty(process, "stdin", {
      value: Readable.from([JSON.stringify(data)]),
    });
    require(script);
  }
}
