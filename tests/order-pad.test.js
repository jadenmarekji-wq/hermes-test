// Checks for the Corner Cup order pad. Run with: npm test
// Each "open" is a fresh page load, like opening the page again in the same browser.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const PAGE = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const KEY = "cornercup-order";

// saved: text already in this browser's storage (null = nothing saved).
// confirmAnswer: what the person answers when asked to confirm a clear.
// storage: "ok", "blocked" (no access at all) or "full" (reading works, saving fails).
function open({ saved = null, html = PAGE, storage = "ok", confirmAnswer = true } = {}) {
  const asked = [];
  const dom = new JSDOM(html, {
    url: "https://cornercup.test/",
    runScripts: "dangerously",
    beforeParse(w) {
      w.confirm = (msg) => { asked.push(msg); return page.confirmAnswer; };
      if (saved !== null) w.localStorage.setItem(KEY, saved);
      if (storage === "blocked") {
        Object.defineProperty(w, "localStorage", {
          configurable: true,
          get() { throw new w.DOMException("Storage is blocked", "SecurityError"); },
        });
      }
      if (storage === "full") {
        w.Storage.prototype.setItem = function () {
          throw new w.DOMException("Quota exceeded", "QuotaExceededError");
        };
      }
    },
  });
  const w = dom.window;
  const doc = w.document;
  const row = (name) => {
    const li = [...doc.querySelectorAll("li.drink")].find(
      (l) => l.querySelector(".name").firstChild.textContent.trim() === name
    );
    assert.ok(li, "drink on the menu: " + name);
    return li;
  };
  const page = {
    confirmAnswer,
    asked,
    window: w,
    tap: (name) => row(name).querySelector(".add").click(),
    minus: (name) => row(name).querySelector(".minus").click(),
    minusDisabled: (name) => row(name).querySelector(".minus").disabled,
    count: (name) => Number(row(name).querySelector(".count").textContent),
    total: () => doc.getElementById("total").textContent,
    empty: () => doc.getElementById("empty").click(),
    warningShown: () => !doc.getElementById("warning").hidden,
    saved: () => {
      try { return w.localStorage.getItem(KEY); } catch { return undefined; }
    },
    counts: () =>
      Object.fromEntries(
        [...doc.querySelectorAll("li.drink")].map((l) => [
          l.querySelector(".name").firstChild.textContent.trim(),
          Number(l.querySelector(".count").textContent),
        ])
      ),
  };
  return page;
}

// Reopen with whatever the previous page left in storage.
const reopen = (page, opts = {}) => open({ saved: page.saved(), ...opts });

function tenFifty() {
  const p = open();
  p.tap("Latte");
  p.tap("Latte");
  p.tap("Espresso");
  return p;
}

// ---- Step 1: the menu is tappable ----

test("menu, prices and hours are unchanged from the original page", () => {
  const p = open();
  const doc = p.window.document;
  const menu = [...doc.querySelectorAll("li.drink")].map((l) => [
    l.querySelector(".name").firstChild.textContent.trim(),
    l.querySelector(".note").textContent,
    l.querySelector(".price").textContent,
  ]);
  assert.deepEqual(menu, [
    ["Espresso", "A short, strong shot", "$2.50"],
    ["Americano", "Espresso with hot water", "$3.00"],
    ["Cappuccino", "Espresso, steamed milk, thick foam", "$3.75"],
    ["Latte", "Smooth and milky", "$4.00"],
    ["Mocha", "Latte with dark chocolate", "$4.50"],
    ["Iced Cold Brew", "Steeped slow for 18 hours", "$4.25"],
  ]);
  const hours = [...doc.querySelectorAll('section[aria-labelledby="hours"] li')].map((l) => [
    l.querySelector(".name").textContent,
    l.querySelector(".time").textContent,
  ]);
  assert.deepEqual(hours, [
    ["Mon – Fri", "7:00 am – 1:00 pm"],
    ["Saturday", "8:00 am – 2:00 pm"],
    ["Sunday", "Closed"],
  ]);
  const payment = doc.querySelector('section[aria-labelledby="hours"] ul + p.payment');
  assert.equal(payment?.textContent, "We take cash and cards.", "payment line right under the hours");
});

test("a fresh page starts at $0.00 with every count at zero", () => {
  const p = open();
  assert.equal(p.total(), "$0.00");
  for (const n of Object.values(p.counts())) assert.equal(n, 0);
});

test("two lattes and an espresso show counts 2 and 1 and $10.50", () => {
  const p = tenFifty();
  assert.equal(p.count("Latte"), 2);
  assert.equal(p.count("Espresso"), 1);
  assert.equal(p.total(), "$10.50");
});

test("removing one latte gives $6.50", () => {
  const p = tenFifty();
  p.minus("Latte");
  assert.equal(p.count("Latte"), 1);
  assert.equal(p.total(), "$6.50");
});

test("the − button stops at zero", () => {
  const p = open();
  assert.equal(p.minusDisabled("Mocha"), true);
  p.minus("Mocha");
  assert.equal(p.count("Mocha"), 0);
  p.tap("Espresso");
  p.minus("Espresso");
  p.minus("Espresso");
  assert.equal(p.count("Espresso"), 0);
  assert.equal(p.total(), "$0.00");
  assert.equal(p.minusDisabled("Espresso"), true);
});

test("cancelling the clear keeps the order; confirming empties it", () => {
  const p = tenFifty();
  p.confirmAnswer = false;
  p.empty();
  assert.equal(p.asked.length, 1, "the person is asked first");
  assert.equal(p.total(), "$10.50");
  assert.equal(p.count("Latte"), 2);
  assert.equal(reopen(p).total(), "$10.50", "a cancelled clear is not saved either");
  p.confirmAnswer = true;
  p.empty();
  assert.equal(p.total(), "$0.00");
  assert.equal(p.count("Latte"), 0);
});

test("every drink adds its own price in whole cents", () => {
  const p = open();
  for (const name of ["Espresso", "Americano", "Cappuccino", "Latte", "Mocha", "Iced Cold Brew"]) p.tap(name);
  // 2.50 + 3.00 + 3.75 + 4.00 + 4.50 + 4.25
  assert.equal(p.total(), "$22.00");
  for (let i = 0; i < 9; i++) p.tap("Cappuccino");
  assert.equal(p.total(), "$55.75");
});

test("the page says nothing is sent", () => {
  const p = open();
  assert.match(p.window.document.body.textContent, /Show this list at the cart\. Nothing is sent\./);
});

// ---- Step 2: each change is remembered ----

test("the $10.50 order is back after a reload", () => {
  const p = tenFifty();
  const again = reopen(p);
  assert.equal(again.total(), "$10.50");
  assert.equal(again.count("Latte"), 2);
  assert.equal(again.count("Espresso"), 1);
});

test("only drink IDs and counts are saved", () => {
  const p = tenFifty();
  assert.deepEqual(JSON.parse(p.saved()), { latte: 2, espresso: 1 });
});

test("a confirmed clear reopens at $0.00", () => {
  const p = tenFifty();
  p.empty();
  const again = reopen(p);
  assert.equal(again.total(), "$0.00");
  for (const n of Object.values(again.counts())) assert.equal(n, 0);
});

test("a change in another tab shows up in this tab", () => {
  const a = open();
  const b = open();
  a.tap("Latte");
  a.tap("Latte");
  a.tap("Espresso");
  // The browser shares storage between tabs and tells the other tab; do the same here.
  const tell = (from, to) => {
    to.window.localStorage.setItem(KEY, from.saved());
    to.window.dispatchEvent(new to.window.StorageEvent("storage", { key: KEY, newValue: from.saved() }));
  };
  tell(a, b);
  assert.equal(b.total(), "$10.50");
  assert.equal(b.count("Latte"), 2);
  // B clears; A follows, and reopening shows $0.00.
  b.empty();
  tell(b, a);
  assert.equal(a.total(), "$0.00");
  assert.equal(reopen(a).total(), "$0.00");
});

test("a whole storage wipe in another tab empties this tab", () => {
  const p = tenFifty();
  p.window.localStorage.clear();
  p.window.dispatchEvent(new p.window.StorageEvent("storage", { key: null }));
  assert.equal(p.total(), "$0.00");
});

test("when two tabs edit, the last save wins", () => {
  const a = open();
  const b = open();
  a.tap("Latte");
  b.tap("Mocha");
  b.tap("Mocha");
  // Same storage: A saved first, B saved last.
  const last = b.saved();
  assert.equal(open({ saved: last }).total(), "$9.00");
  assert.equal(open({ saved: last }).count("Latte"), 0);
});

test("unreadable saved data starts empty and the pad still works", () => {
  for (const junk of ["{not json", "null", "[1,2]", "42", '"latte"', ""]) {
    const p = open({ saved: junk });
    assert.equal(p.total(), "$0.00", "for saved text " + JSON.stringify(junk));
    p.tap("Latte");
    assert.equal(p.total(), "$4.00");
    assert.deepEqual(JSON.parse(p.saved()), { latte: 1 });
  }
});

test("unknown drinks and invalid counts are ignored", () => {
  const saved = JSON.stringify({
    latte: 2,
    espresso: 1,
    tea: 5,
    mocha: -1,
    americano: 1.5,
    cappuccino: "3",
    "cold-brew": 1e9,
    ["__proto__"]: 4,
  });
  const p = open({ saved });
  assert.equal(p.total(), "$10.50");
  assert.deepEqual(p.counts(), {
    Espresso: 1, Americano: 0, Cappuccino: 0, Latte: 2, Mocha: 0, "Iced Cold Brew": 0,
  });
});

test("saved items use the prices shown on the page now", () => {
  const p = tenFifty();
  const newPrices = PAGE.replace("$4.00</span>", "$4.25</span>");
  assert.notEqual(newPrices, PAGE);
  const again = reopen(p, { html: newPrices });
  // 2 x 4.25 + 2.50
  assert.equal(again.total(), "$11.00");
  assert.equal(JSON.parse(p.saved()).latte, 2, "no prices are stored");
});

test("blocked storage: the pad works and warns that changes may be lost", () => {
  const p = open({ storage: "blocked" });
  assert.equal(p.warningShown(), true);
  p.tap("Latte");
  p.tap("Latte");
  p.tap("Espresso");
  assert.equal(p.total(), "$10.50");
  p.minus("Latte");
  assert.equal(p.total(), "$6.50");
  p.empty();
  assert.equal(p.total(), "$0.00");
  assert.equal(p.warningShown(), true);
});

test("when saving fails the warning appears and the pad keeps working", () => {
  const p = open({ saved: JSON.stringify({ latte: 1 }), storage: "full" });
  assert.equal(p.warningShown(), false, "reading worked, so no warning yet");
  assert.equal(p.total(), "$4.00");
  p.tap("Latte");
  assert.equal(p.warningShown(), true);
  assert.equal(p.total(), "$8.00");
  p.tap("Espresso");
  assert.equal(p.total(), "$10.50");
});

test("no warning when saving works", () => {
  const p = tenFifty();
  assert.equal(p.warningShown(), false);
});
