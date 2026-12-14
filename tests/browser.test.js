// Real-browser checks (Chromium through Playwright) for what needs a real screen:
// layout at phone and desktop size, quick taps, a real second tab, reload and reopening.
// Run with: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

const PAGE_FILE = path.join(__dirname, "..", "index.html");
// CORNERCUP_PAGE lets you point the checks at another copy of the page.
const pageHtml = () => fs.readFileSync(process.env.CORNERCUP_PAGE || PAGE_FILE, "utf8");

let server, url, browser;
before(async () => {
  server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(pageHtml());
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await new Promise((r) => server.close(r));
});

const SIZES = {
  phone: devices["iPhone 13"],
  "small phone": { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 800 } },
};

const total = (p) => p.textContent("#total");
const drink = (p, id) => p.locator(`li[data-id="${id}"]`);
const count = async (p, id) => Number(await drink(p, id).locator(".count").textContent());

// Where the bottom bar starts compared with the end of the page, scrolled all the way down.
async function endOfPage(p) {
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(100);
  return p.evaluate(() => {
    const bar = document.getElementById("orderbar").getBoundingClientRect();
    const box = (el) => el.getBoundingClientRect();
    const hours = [...document.querySelectorAll('section[aria-labelledby="hours"] li')];
    return {
      barTop: bar.top,
      lastHoursBottom: box(hours[hours.length - 1]).bottom,
      paymentBottom: box(document.querySelector(".payment")).bottom,
      footerBottom: box(document.querySelector("footer")).bottom,
      sideways: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
}

for (const [label, opts] of Object.entries(SIZES)) {
  test(`${label}: the bottom bar covers nothing when scrolled to the end`, async () => {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    await p.goto(url);
    for (const order of [[], ["latte", "latte", "espresso"]]) {
      for (const id of order) await drink(p, id).locator(".add").click();
      const m = await endOfPage(p);
      assert.ok(m.lastHoursBottom <= m.barTop, `Sunday hours hidden under the bar: ${JSON.stringify(m)}`);
      assert.ok(m.paymentBottom <= m.barTop, `cash and cards line hidden under the bar: ${JSON.stringify(m)}`);
      assert.ok(m.footerBottom <= m.barTop, `footer hidden under the bar: ${JSON.stringify(m)}`);
      assert.equal(m.sideways, false, "page scrolls sideways");
    }
    // With the "may be lost" warning showing, the bar is taller: still covers nothing.
    await p.evaluate(() => { document.getElementById("warning").hidden = false; });
    await p.waitForTimeout(100);
    const m = await endOfPage(p);
    assert.ok(m.footerBottom <= m.barTop, `footer hidden under the taller bar: ${JSON.stringify(m)}`);
    await ctx.close();
  });

  test(`${label}: quick taps, removing, reload and reopening keep $10.50`, async () => {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    await p.goto(url);
    const tapAdd = (id) =>
      opts.hasTouch ? drink(p, id).locator(".add").tap() : drink(p, id).locator(".add").click();
    await Promise.all([tapAdd("latte"), tapAdd("latte")]);
    await tapAdd("espresso");
    assert.equal(await count(p, "latte"), 2);
    assert.equal(await count(p, "espresso"), 1);
    assert.equal(await total(p), "$10.50");
    await drink(p, "latte").locator(".minus").click();
    assert.equal(await total(p), "$6.50");
    await drink(p, "latte").locator(".add").click();
    p.once("dialog", (d) => d.dismiss());
    await p.click("#empty");
    assert.equal(await total(p), "$10.50", "cancelled clear");
    await p.reload();
    assert.equal(await total(p), "$10.50", "after reload");
    await p.close();
    const again = await ctx.newPage();
    await again.goto(url);
    assert.equal(await total(again), "$10.50", "after closing and reopening");
    await ctx.close();
  });
}

test("a second tab follows changes and a confirmed clear reopens at $0.00", async () => {
  const ctx = await browser.newContext(SIZES.phone);
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  await a.goto(url);
  await b.goto(url);
  for (const id of ["latte", "latte", "espresso"]) await drink(a, id).locator(".add").click();
  await b.waitForFunction(() => document.getElementById("total").textContent === "$10.50");
  assert.equal(await count(b, "latte"), 2);
  b.once("dialog", (d) => d.accept());
  await b.click("#empty");
  await a.waitForFunction(() => document.getElementById("total").textContent === "$0.00");
  await a.close();
  await b.close();
  const c = await ctx.newPage();
  await c.goto(url);
  assert.equal(await total(c), "$0.00");
  await ctx.close();
});

test("when saving fails in a real browser the warning is visible and the pad works", async () => {
  const ctx = await browser.newContext(SIZES.phone);
  await ctx.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  });
  const p = await ctx.newPage();
  await p.goto(url);
  await drink(p, "latte").locator(".add").click();
  assert.equal(await p.isVisible("#warning"), true);
  assert.equal(await total(p), "$4.00");
  const m = await endOfPage(p);
  assert.ok(m.footerBottom <= m.barTop, `footer hidden under the bar with warning: ${JSON.stringify(m)}`);
  await ctx.close();
});
