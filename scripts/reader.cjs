// Optional visible browser bridge. No access to the default profile.
const { chromium } = require("playwright-core");
const path = require("node:path");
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
  const { url, channel, wait, shot } = JSON.parse(input);
  const target = new URL(url);
  const answers = await dns.lookup(target.hostname, { family: 4, all: true });
  if (
    target.protocol !== "https:" ||
    target.port ||
    !answers.length ||
    answers.some((a) => blocked.check(a.address))
  )
    throw Error("Blocked address");
  const context = await chromium.launchPersistentContext(
    path.join(
      process.env.LOCALAPPDATA,
      "com.skaria1267.aether",
      "browser",
      channel,
    ),
    {
      channel,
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
    },
  );
  try {
    await context.route("**/*", (route) => {
      const r = route.request();
      if (
        !["GET", "HEAD"].includes(r.method()) ||
        new URL(r.url()).origin !== target.origin
      )
        return route.abort();
      return route.continue();
    });
    await context.routeWebSocket("**/*", (ws) => ws.close());
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(1000 * Math.max(2, Math.min(60, wait)));
    if (new URL(page.url()).origin !== target.origin)
      throw Error("Origin changed");
    await page.screenshot({ path: shot, timeout: 8000 });
    console.log((await page.title()).slice(0, 200));
    console.log(
      (await page.locator("body").innerText({ timeout: 4000 })).slice(0, 5000),
    );
  } finally {
    await context.close();
  }
}
run().catch(() => {
  console.error("Browser closed, missing or blocked");
  process.exitCode = 1;
});
