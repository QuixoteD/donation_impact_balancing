/* Self-check for GISI dashboard version 8 draft, 1 December 2026.
   Run from the repository root:  node claude/v08/selfcheck_v08_2026-12-01.js
   Compares v8 against the unchanged v7 source (index.html) and exercises the controls.
   Reads only; writes nothing except screenshots into claude/v08/screens/. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const V7 = path.join(ROOT, "index.html");
const V8 = path.join(__dirname, process.argv[2] || "gisi_allocation_dashboard_v08-1_draft_2026-12-01.html");
// Prices for new items supplied by the user on 1 December 2026 (null = not yet set).
const NEW_PRICES = process.argv[2] ? { garden: null, sensitise: null } : { garden: 400, sensitise: 50 };
const SHOTS = path.join(__dirname, "screens");
let fails = 0;
function check(ok, msg) { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) fails++; }

(async () => {
  const src7 = fs.readFileSync(V7, "utf8"), src8 = fs.readFileSync(V8, "utf8");

  // 1. ASCII only
  const nonAscii = [...src8].filter(c => c.charCodeAt(0) > 127);
  check(nonAscii.length === 0, "v8 file is ASCII only (" + nonAscii.length + " non-ASCII characters)");

  // 2. No storage or network APIs in the v8 source
  const banned = ["localStorage", "sessionStorage", "indexedDB", "fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "document.cookie", "<link", "src=\"http", "@import"];
  banned.concat(["TO CONFIRM", "[draft]", "draft rule", "Moyamba"]).forEach(b => check(src8.indexOf(b) < 0, "v8 source does not use " + b));

  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const requests = [];
  ctx.on("request", r => { if (!r.url().startsWith("file:")) requests.push(r.url()); });
  const p7 = await ctx.newPage(); await p7.goto("file://" + V7);
  const p8 = await ctx.newPage();
  const errors = [];
  p8.on("pageerror", e => errors.push(String(e)));
  p8.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await p8.goto("file://" + V8);

  // 3. Prices, evidence ratings and texts unchanged against v7
  const v7 = await p7.evaluate(() => ({ costs: COSTS, parts: PARTS.map(p => ({ id: p.id, ev: p.ev, what: p.what, cost: p.cost, why: p.why, evidence: p.evidence, name: p.name, menu: !!p.menu, level: p.level })), refs: REFS, start: START, presets: PRESETS }));
  const v8 = await p8.evaluate(() => ({ items: DATA.items, refs: DATA.references.map(r => r.text), rec: DATA.recommended, presets: DATA.presets }));
  v7.parts.forEach(p => {
    const q = v8.items.find(i => i.id === p.id);
    check(!!q, "item " + p.id + " present in v8");
    if (!q) return;
    check(q.price === v7.costs[p.id], "price unchanged for " + p.id + " (v7 " + v7.costs[p.id] + ", v8 " + q.price + ")");
    check(q.ev === p.ev, "evidence rating unchanged for " + p.id + " (" + p.ev + ")");
    ["what", "cost", "why", "evidence"].forEach(f => check(q[f] === p[f], f + " text unchanged for " + p.id));
    check(q.label === p.name, "label unchanged for " + p.id);
    check((q.status !== "run") === p.menu, "not-yet-run flag unchanged for " + p.id);
    if (q.group !== p.level) console.log("NOTE group changed for " + p.id + ": " + p.level + " -> " + q.group);
    check(v8.rec[p.id] === v7.start[p.id], "recommended share unchanged for " + p.id);
  });
  v8.items.filter(i => !v7.parts.find(p => p.id === i.id)).forEach(i => {
    check(i.price === NEW_PRICES[i.id] && i.ev === "unrated" && i.status === "not-run" && v8.rec[i.id] === 0, "new item " + i.id + " price " + i.price + " as supplied, no rating, not-run, 0% by default");
  });
  check(JSON.stringify(v7.refs) === JSON.stringify(v8.refs), "reference list identical to v7 (" + v8.refs.length + " entries)");
  check(JSON.stringify(v7.presets) === JSON.stringify(v8.presets), "gift presets unchanged");
  const allKeys = await p8.evaluate(() => DATA.references.map(r => r.key));
  v8.items.forEach(i => i.refs.forEach(k => check(allKeys.indexOf(k) >= 0, "reference key " + k + " for " + i.id + " exists")));

  // 4. Totals sum to 100% under all controls
  async function totals(label) {
    const t = await p8.evaluate(() => {
      const cents = Math.round(state.amount * 100);
      const parts = allocCents(cents, state.alloc, IDS);
      return { pct: sumAlloc(state.alloc), cents, sumCents: parts.reduce((a, b) => a + b, 0), neg: IDS.some(i => state.alloc[i] < 0 || state.alloc[i] > 100), ribbon: document.getElementById("rtotal").textContent, foot: document.getElementById("sumPct").textContent };
    });
    const ok = t.pct === 100 && t.sumCents === t.cents && !t.neg && t.ribbon.indexOf("Total allocated: 100%") >= 0 && t.foot === "100%";
    check(ok, "totals 100% and cents reconcile after: " + label + (ok ? "" : " " + JSON.stringify(t)));
  }
  await totals("opening");
  const shares = await p8.evaluate(() => groupShares(state.alloc).pct);
  check(shares.family === 70 && shares.school === 20 && shares.system === 10 && shares.community === 0, "recommended mix is 70/20/0/10: " + JSON.stringify(shares));
  const chips = await p8.$$eval(".chip", bs => bs.map(b => b.textContent));
  for (const c of chips.filter(c => !/summary/.test(c))) { await p8.click("text=" + c); await totals("button '" + c + "'"); }
  for (const amt of ["US$10,000", "US$250,000", "US$1,000,000"]) { await p8.click("#presets >> text=" + amt); await totals("gift " + amt); }
  await p8.fill("#custom", "12345.67"); await totals("custom amount 12345.67");
  await p8.fill("#custom", "");
  // random slider moves through the real input events, plus minus/plus buttons
  let seed = 7; const rnd = n => { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); };
  const ids = await p8.evaluate(() => IDS);
  for (let k = 0; k < 300; k++) {
    const id = ids[rnd(ids.length)], v = rnd(101);
    await p8.evaluate(([id, v]) => { const r = document.getElementById("rng-" + id); r.value = String(v); r.dispatchEvent(new Event("input", { bubbles: true })); }, [id, v]);
    if (k % 3 === 0) await p8.click("#item-" + ids[rnd(ids.length)] + " .ctrl button:" + (rnd(2) ? "first-child" : "last-child"));
    const t = await p8.evaluate(() => sumAlloc(state.alloc));
    if (t !== 100) { check(false, "random move " + k + " total " + t); break; }
  }
  await totals("300 random slider and button moves");
  for (const id of ids) {
    await p8.evaluate(id => { const r = document.getElementById("rng-" + id); r.value = "100"; r.dispatchEvent(new Event("input", { bubbles: true })); }, id);
    await totals("slider " + id + " at 100%");
    await p8.evaluate(id => { const r = document.getElementById("rng-" + id); r.value = "0"; r.dispatchEvent(new Event("input", { bubbles: true })); }, id);
    await totals("slider " + id + " back to 0%");
  }

  // 5. Lens changes text and highlights only
  await p8.click("text=GISI recommended mix");
  const before = await p8.$$eval(".iunits", e => e.map(x => x.textContent).join("|"));
  const allocBefore = await p8.evaluate(() => JSON.stringify(state.alloc));
  for (const L of ["secondary", "labour", "clc", "disability", "need"]) {
    await p8.check("input[name=lens][value=" + L + "]");
    const after = await p8.$$eval(".iunits", e => e.map(x => x.textContent).join("|"));
    const hl = await p8.$$eval(".item.hl", e => e.map(x => x.id));
    check(after === before && (await p8.evaluate(() => JSON.stringify(state.alloc))) === allocBefore, "lens " + L + " leaves amounts and mix unchanged; highlights: " + (hl.join(", ") || "none"));
  }

  // 6. Core indicator
  const coreText = async () => p8.textContent("#core");
  await p8.click("text=GISI recommended mix"); console.log("CORE recommended: " + await coreText());
  await p8.click("text=All to schools"); console.log("CORE all to schools: " + await coreText());
  await p8.click("text=All to girls and families"); console.log("CORE all to families: " + await coreText());
  await p8.click("text=All to government systems"); console.log("CORE all to government: " + await coreText());

  // 7. Goal mode
  await p8.click("text=GISI recommended mix");
  await p8.check("input[name=goalType][value=cashGirls]");
  await p8.fill("#goalVal", "100");
  const g1 = await p8.textContent("#goalOut");
  check(g1.indexOf("US$29,000") >= 0 && g1.indexOf("US$58,000") >= 0, "100 girls with cash at 50% gives US$58,000 goal: " + g1);
  const cashRow = await p8.$$eval("#goalRows tr", r => r.map(x => x.textContent).find(t => t.indexOf("Monthly cash") === 0));
  check(/100 girls supported/.test(cashRow), "goal row shows 100 girls supported: " + cashRow);
  await p8.check("input[name=goalType][value=amount]");
  await p8.fill("#goalVal", "35000"); await p8.fill("#raised", "20000");
  const g2 = await p8.textContent("#goalOut");
  check(g2.indexOf("57%") >= 0, "US$20,000 of US$35,000 reads 57%: " + g2);

  // 8. Export summary
  await p8.fill("#eventName", "February congregation event");
  const sum = await p8.textContent("#fsum");
  check(sum.indexOf("February congregation event") >= 0 && sum.indexOf("Fundraising goal: US$35,000") >= 0, "summary carries event name and goal");
  check([...sum].every(c => c.charCodeAt(0) < 128), "summary text is ASCII only");
  console.log("----- summary -----\n" + sum + "\n-------------------");
  const stored = await p8.evaluate(() => { try { return localStorage.length + sessionStorage.length; } catch (e) { return 0; } });
  check(stored === 0, "nothing stored in browser storage");

  // 9. Layout: no horizontal page scroll at 320px and above
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const w of [320, 375, 768, 1280]) {
    await p8.setViewportSize({ width: w, height: 900 });
    const sw = await p8.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= w, "no horizontal page scroll at " + w + "px (scrollWidth " + sw + ")");
    await p8.screenshot({ path: path.join(SHOTS, "v08_" + w + "px.png"), fullPage: true });
  }

  check(errors.length === 0, "no console or page errors " + (errors.join("; ")));
  check(requests.length === 0, "no network requests " + requests.join(", "));
  await browser.close();
  console.log(fails ? fails + " check(s) failed" : "All checks passed");
  process.exit(fails ? 1 : 0);
})();
