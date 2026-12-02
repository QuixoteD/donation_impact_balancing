/* Self-check for GISI dashboard version 11.2, 2 December 2026.
   Run from the repository root:  node claude/v11/selfcheck_v11-2_2026-12-02.js
   Compares v9 against the unchanged v7 source (index.html) and exercises every control.
   Reads only; writes nothing except screenshots into claude/v11/screens/. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const V7 = path.join(ROOT, "claude", "v07", "index_v07_2026-11-18.html");
const V9 = path.join(__dirname, "gisi_allocation_dashboard_v11-2_2026-12-02.html");
const SHOTS = path.join(__dirname, "screens");
// Prices for the two new items supplied by the user on 1 December 2026.
const NEW_PRICES = { garden: 400, sensitise: 50 };
let fails = 0;
function check(ok, msg) { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) fails++; }

(async () => {
  const src9 = fs.readFileSync(V9, "utf8");
  check([...src9].every(c => c.charCodeAt(0) < 128), "v9 file is ASCII only");
  ["localStorage", "sessionStorage", "indexedDB", "fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "document.cookie", "<link", "src=\"http", "@import",
   "GISI's role", "TO CONFIRM", "ideaList", "ICT equipment", "(10-1)", "Your mix", "[draft]", "draft rule", "Moyamba", "sandbox"].forEach(b => check(src9.indexOf(b) < 0, "v9 source does not contain " + b));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const requests = [];
  ctx.on("request", r => { if (!r.url().startsWith("file:")) requests.push(r.url()); });
  const p7 = await ctx.newPage(); await p7.goto("file://" + V7);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", e => errors.push(String(e)));
  p.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  p.on("dialog", d => d.accept());
  await p.goto("file://" + V9);

  // 1. Prices, ratings and texts unchanged against v7
  const v7 = await p7.evaluate(() => ({ costs: COSTS, parts: PARTS.map(q => ({ id: q.id, ev: q.ev, what: q.what, cost: q.cost, why: q.why, evidence: q.evidence, name: q.name, menu: !!q.menu })), refs: REFS, start: START, presets: PRESETS }));
  const v9 = await p.evaluate(() => ({ items: DATA.items, refs: DATA.references.map(r => r.text), keys: DATA.references.map(r => r.key), pk: DATA.packages, presets: DATA.presets }));
  v7.parts.forEach(q => {
    const i = v9.items.find(x => x.id === q.id);
    check(!!i && i.price === v7.costs[q.id] && i.ev === q.ev && i.label === q.name && (i.status !== "run") === q.menu &&
      ["what", "cost", "why", "evidence"].every(f => i[f] === q[f]), "item " + q.id + ": price " + v7.costs[q.id] + ", rating " + q.ev + ", texts and run status unchanged");
  });
  const flex = v9.items.find(i => i.id === "corus");
  check(!!flex && flex.flex && flex.price === null && flex.status === "na" && flex.ev === "na" && flex.group === "corus", "flexible share 'Give where most needed' present, unpriced, outside run status and ratings");
  v9.items.filter(i => !v7.parts.find(q => q.id === i.id) && i.id !== "corus").forEach(i =>
    check(i.price === NEW_PRICES[i.id] && i.ev === "unrated" && i.status === "not-run", "new item " + i.id + ": price " + i.price + " as supplied, unrated, not yet run"));
  check(JSON.stringify(v7.refs) === JSON.stringify(v9.refs), "reference list identical to v7 (" + v9.refs.length + ")");
  check(JSON.stringify(v7.presets) === JSON.stringify(v9.presets), "gift presets unchanged");
  const rec = v9.pk.find(k => k.id === "recommended").mix;
  check(Object.keys(v7.start).every(k => v7.start[k] === rec[k]), "recommended mix unchanged from v7");
  v9.items.forEach(i => i.refs.forEach(k => { if (v9.keys.indexOf(k) < 0) check(false, "missing reference key " + k); }));
  const ids = await p.evaluate(() => IDS);
  v9.pk.forEach(k => check(ids.reduce((s, i) => s + (k.mix[i] || 0), 0) === 100 && Object.keys(k.mix).every(i => ids.indexOf(i) >= 0), "package " + k.id + " totals 100% over known items"));

  // 2. Totals sum to 100% under all controls
  async function totals(label) {
    const t = await p.evaluate(() => {
      const cents = Math.round(state.amount * 100), parts = allocCents(cents, state.alloc, IDS);
      return { pct: sumAlloc(state.alloc), cents, sum: parts.reduce((a, b) => a + b, 0), bad: IDS.some(i => state.alloc[i] < 0 || state.alloc[i] > 100), ribbon: document.getElementById("rtotal").textContent };
    });
    const ok = t.pct === 100 && t.sum === t.cents && !t.bad && t.ribbon.indexOf("100% shared out") >= 0;
    if (!ok) check(false, "totals after " + label + " " + JSON.stringify(t));
    return ok;
  }
  await p.evaluate(() => { document.getElementById("customise").open = true; document.querySelectorAll(".fold").forEach(d => d.open = true); });
  let all = await totals("opening");
  for (const k of v9.pk) { await p.check("input[name=pkgOpt][value=" + k.id + "]"); all = (await totals("package " + k.id)) && all;
    const same = await p.evaluate(id => IDS.every(i => state.alloc[i] === (PKG[id].mix[i] || 0)), k.id);
    if (!same) check(false, "package " + k.id + " not loaded exactly"); }
  const chips = await p.$$eval("#presetBtns .chip", bs => bs.map(b => b.textContent));
  for (const c of chips) { await p.click("#presetBtns >> text=" + c); all = (await totals("button " + c)) && all; }
  for (const a of ["US$10,000", "US$250,000", "US$1,000,000"]) { await p.click("#presets >> text=" + a); all = (await totals("gift " + a)) && all; }
  await p.fill("#custom", "12345.67"); all = (await totals("custom amount")) && all; await p.fill("#custom", "");
  let seed = 7; const rnd = n => { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); };
  for (let k = 0; k < 300; k++) {
    const gidsR = ["family", "school", "community", "system", "corus"];
    if (k % 2 === 0) {
      const g = gidsR[rnd(4)], before = await p.evaluate(() => JSON.stringify(state.alloc));
      await p.evaluate(([g, v]) => { const r = document.getElementById("rng-pw-" + g); r.value = String(v); r.dispatchEvent(new Event("input", { bubbles: true })); }, [g, rnd(101)]);
    } else {
      const id = ids[rnd(ids.length)];
      const pre = await p.evaluate(id => groupShares(state.alloc).pct[BYID[id].group], id);
      await p.evaluate(([id, v]) => { const r = document.getElementById("rng-" + id); if (!r.disabled) { r.value = String(v); r.dispatchEvent(new Event("input", { bubbles: true })); } }, [id, rnd(101)]);
      const post = await p.evaluate(id => groupShares(state.alloc).pct[BYID[id].group], id);
      if (pre !== post) check(false, "moving " + id + " changed its pathway total from " + pre + " to " + post);
    }
    if (k % 3 === 0) { const b = "#" + (rnd(2) ? "mn-" : "pl-") + ids[rnd(ids.length)]; if (await p.$eval(b, x => !x.disabled)) await p.click(b); }
    if (k % 25 === 0) all = (await totals("random move " + k)) && all;
  }
  for (const g of ["family", "school", "community", "system", "corus"]) for (const v of ["100", "0", "35"]) {
    await p.evaluate(([g, v]) => { const r = document.getElementById("rng-pw-" + g); r.value = v; r.dispatchEvent(new Event("input", { bubbles: true })); }, [g, v]);
    all = (await totals("pathway " + g + " at " + v)) && all;
  }
  for (const id of ids) for (const v of ["100", "0"]) {
    await p.evaluate(([id, v]) => { const r = document.getElementById("rng-" + id); if (!r.disabled) { r.value = v; r.dispatchEvent(new Event("input", { bubbles: true })); } }, [id, v]);
    all = (await totals("item " + id + " at " + v)) && all;
  }
  check(all, "totals 100% and cents reconcile after every package, pathway button, gift size, 300 random pathway and part moves, and each slider at its limits");
  // within-pathway behaviour
  await p.check("input[name=pkgOpt][value=recommended]");
  await p.evaluate(() => { const r = document.getElementById("rng-case"); r.value = "30"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  const gsA = await p.evaluate(() => groupShares(state.alloc).pct);
  check(gsA.family === 70 && gsA.school === 20 && gsA.system === 10, "moving home visits leaves the pathway shares at 70/20/0/10");
  check(await p.evaluate(() => document.getElementById("rng-garden").disabled && document.getElementById("pl-garden").disabled), "parts of a pathway with no share are disabled until the pathway has one");
  await p.evaluate(() => { const r = document.getElementById("rng-pw-community"); r.value = "12"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  const com = await p.evaluate(() => groupIds("community").map(i => state.alloc[i]));
  check(com.reduce((a, b) => a + b, 0) === 12 && com.every(x => x === 4), "a pathway raised from zero is split equally between its parts: " + com.join(", "));

  // 3. Interests change text, profiles, comparison and highlights, never amounts or the mix
  await p.check("input[name=pkgOpt][value=recommended]");
  const before = await p.$$eval(".iunits", e => e.map(x => x.textContent).join("|"));
  const allocBefore = await p.evaluate(() => JSON.stringify(state.alloc));
  const intIds = await p.evaluate(() => DATA.interests.map(i => i.id));
  for (const id of intIds) {
    await p.check("input[name=interest][value=" + id + "]");
    const hl = await p.$$eval(".item.hl", e => e.map(x => x.id.replace("item-", "")));
    const prof = await p.$$eval(".prof h3", e => e.map(x => x.textContent));
    const cols = await p.$$eval("#cmpTable thead .pk", e => e.map(x => x.textContent));
    const same = (await p.$$eval(".iunits", e => e.map(x => x.textContent).join("|"))) === before && (await p.evaluate(() => JSON.stringify(state.alloc))) === allocBefore;
    check(same, "interest " + id + " leaves amounts and mix unchanged; profiles: " + prof.length + "; packages compared: " + cols.join(", ") + "; highlighted: " + hl.join(", "));
    await p.uncheck("input[name=interest][value=" + id + "]");
  }
  // profile and comparison buttons load a package
  await p.check("input[name=interest][value=labour]");
  await p.click(".prof >> text=Use the Away from child labour package");
  check((await p.textContent("#rtotal")).indexOf("Package: Away from child labour") >= 0, "profile button opens its package in the builder");
  await p.uncheck("input[name=interest][value=labour]");
  const cmpCols = await p.$$eval("#cmpTable thead .pk", e => e.length);
  check(cmpCols === v9.pk.length, "with no interest chosen, all " + v9.pk.length + " packages are compared");

  // flexible share
  await p.check("input[name=pkgOpt][value=recommended]");
  await p.click("#presets >> text=US$50,000");
  await p.evaluate(() => { const r = document.getElementById("rng-pw-corus"); r.value = "30"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  const flexOut = await p.textContent("#un-corus"), rowsTxt = await p.textContent("#sumRows");
  const gsF = await p.evaluate(() => groupShares(state.alloc).pct);
  check(gsF.corus === 30 && flexOut.indexOf("US$15,000 for Corus to direct where it is most needed") >= 0 && rowsTxt.indexOf("Give where most needed (Corus decides)") >= 0, "30% left for Corus to direct shows as US$15,000 in the part and the summary; pathways now " + JSON.stringify(gsF));
  check(await p.evaluate(() => document.getElementById("fold-corus").hidden), "the single-part share has no fold");
  check((await p.textContent("#evbars")).indexOf("Not applicable (Corus decides): 30% of the gift") >= 0, "research panel shows the flexible share as not applicable");

  // 4. Core indicator for each package
  for (const k of v9.pk) console.log("CORE " + k.name + ": " + await p.evaluate(id => coreStatus(PKG[id].mix).text, k.id));

  // 5. Goal
  await p.check("input[name=pkgOpt][value=recommended]");
  await p.check("input[name=goalType][value=cashGirls]");
  await p.fill("#goalVal", "100");
  const g1 = await p.textContent("#goalOut");
  check(g1.indexOf("US$29,000") >= 0 && g1.indexOf("US$58,000") >= 0, "100 girls with cash at 50% gives a US$58,000 goal");
  await p.check("input[name=goalType][value=amount]");
  await p.fill("#goalVal", "35000"); await p.fill("#raised", "20000");
  check((await p.textContent("#goalOut")).indexOf("57%") >= 0, "US$20,000 of US$35,000 reads 57%");

  // 5b. CLC interest highlights only community sensitisation
  await p.check("input[name=interest][value=clc]");
  check(JSON.stringify(await p.$$eval(".item.hl", e => e.map(x => x.id))) === JSON.stringify(["item-sensitise"]), "CLC interest highlights only community sensitisation");
  await p.uncheck("input[name=interest][value=clc]");

  // 6. Record of GISI-influenced income
  await p.check("input[name=interest][value=secondary]");
  await p.fill("#tDate", "2027-02-14"); await p.fill("#tEvent", "February congregation event"); await p.fill("#tBy", "Parish partner");
  await p.fill("#tAmt", "2500"); await p.selectOption("#tStatus", "Pledged"); await p.click("#tAdd");
  await p.fill("#tEvent", "Christmas appeal"); await p.fill("#tAmt", "1200.50"); await p.selectOption("#tStatus", "Received");
  await p.click("#tAdd");
  await p.fill("#tAmt", "10"); await p.click("#tAdd");
  check((await p.textContent("#tStatusMsg")).indexOf("Enter the event") >= 0, "entry without an event is refused with a message");
  const tot = await p.$$eval("#totals .tot", e => e.map(x => x.textContent));
  check(tot[0].indexOf("US$3,700.50") >= 0 && tot.some(t => t.indexOf("US$2,500") >= 0 && t.indexOf("Pledged") >= 0) && tot.some(t => t.indexOf("US$1,200.50") >= 0 && t.indexOf("Received") >= 0), "totals by status: " + tot.join(" | "));
  const tsv = await p.evaluate(() => logTsv());
  console.log("----- record copied for a spreadsheet -----\n" + tsv);
  await p.click("#logRows .rm >> nth=0");
  check(await p.evaluate(() => LOG.length) === 1, "remove button deletes one entry");
  await p.evaluate(() => { document.querySelector("details.paste").open = true; });
  await p.fill("#pasteBox", tsv + "\nbad line"); await p.click("#pasteGo");
  check(await p.evaluate(() => LOG.length) === 3 && (await p.textContent("#cpStatus")).indexOf("1 line could not be read") >= 0, "pasted record adds 2 entries and skips 1 unreadable line");
  await p.click("#cpTsv");
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  check(clip.split("\n").length === 4, "copy for a spreadsheet puts header and 3 rows on the clipboard");
  const sum = await p.textContent("#logPrint");
  check([...sum].every(c => c.charCodeAt(0) < 128) && sum.indexOf("Amount potentially attributable to education: US$4,901") >= 0 && sum.indexOf("Package type selling best: GISI recommended mix (US$4,901)") >= 0, "draft email is ASCII, totals the amount and names the best-selling package type");
  console.log("----- summary for the education team -----\n" + sum + "\n------------------------------------------");
  await p.click("#clrLog");
  check(await p.evaluate(() => LOG.length) === 0, "clear empties the record");
  const stored = await p.evaluate(() => { try { return localStorage.length + sessionStorage.length; } catch (e) { return 0; } });
  check(stored === 0, "nothing stored in browser storage");

  // plain language on the visible page and in labels
  const visible = await p.evaluate(() => { document.querySelectorAll("details").forEach(d => d.open = true); return document.body.innerText + " " + [...document.querySelectorAll("[aria-label],[aria-valuetext]")].map(e => (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("aria-valuetext") || "")).join(" "); });
  ["pathway", "Your mix", "GISI core", "Total allocated", "Ideas", "ideas", "under consideration", "under discussion", "ICT", "Start-up capital"].forEach(w => check(visible.indexOf(w) < 0, "page text and labels do not use \"" + w + "\""));

  // 7. Layout
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const w of [320, 375, 768, 1280]) {
    await p.setViewportSize({ width: w, height: 900 });
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= w, "no horizontal page scroll at " + w + "px (scrollWidth " + sw + ")");
  }
  check(errors.length === 0, "no console or page errors " + errors.join("; "));
  check(requests.length === 0, "no network requests " + requests.join(", "));
  await browser.close();
  console.log(fails ? fails + " check(s) failed" : "All checks passed");
  process.exit(fails ? 1 : 0);
})();
