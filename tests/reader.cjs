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
  ];
  if (process.env.TEST_BRIDGE) {
    for (const browser of ["msedge", "chrome"]) {
      cases.push(
        [browser, "read", "Example text"],
        [browser, "links", "Example link"],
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
      const ok = ["public-ipv4", "Example text", "Example link"].includes(
        expect,
      );
      assert.equal(result.status, ok ? 0 : 1, result.stderr);
      assert.equal(
        result.stderr.trim(),
        ok ? "" : "AETHER_BRIDGE:browser_" + expect,
      );
      assert.equal(result.stdout.includes("private-marker"), false);
      if (ok) assert.ok(result.stdout.includes(expect), result.stdout);
      else assert.equal(result.stdout, "");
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
  const realBrowser = ["msedge", "chrome"].includes(scenario);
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
  const launch = chromium.launchPersistentContext.bind(chromium);
  chromium.launchPersistentContext = async (dir, opts) => {
    if (["connection", "tls", "redirect"].includes(scenario)) {
      const page = {
        on(_, fn) {
          this.handler = fn;
        },
        off() {},
        isClosed: () => false,
        mainFrame: () => page,
        goto: async () => {
          if (scenario === "redirect")
            page.handler({
              isNavigationRequest: () => true,
              frame: () => page,
              url: () => "https://other.example/private-marker",
            });
          throw Error(
            scenario === "tls"
              ? "net::ERR_CERT_AUTHORITY_INVALID private-marker"
              : "net::ERR_CONNECTION_RESET private-marker",
          );
        },
      };
      return {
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
    assert.equal(opts.channel, scenario);
    const context = await launch(dir, { ...opts, offline: true });
    const newRoute = context.route.bind(context);
    context.route = async (...args) => {
      await newRoute(...args);
      // Last registered route intercepts before network I/O. Never access the real site.
      await newRoute("**/*", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<html><title>Example</title><body>Example text <a href="/test">Example link</a></body></html>',
        }),
      );
    };
    return context;
  };
  const p = process.env.TEST_PROFILE;
  const data = {
    channel: realBrowser ? scenario : "msedge",
    action,
    wait: 2,
    profile: path.join(p, "profile"),
    url: "https://www.bing.com/?secret=private-marker",
    shot: path.join(p, "page.png"),
    selector: "",
  };
  Object.defineProperty(process, "stdin", {
    value: Readable.from([JSON.stringify(data)]),
  });
  require(script);
}
