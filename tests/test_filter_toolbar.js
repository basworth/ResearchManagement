// One filter toolbar (Adam, 7 Dec 2026): "too many filters/views". Search + Filters + Columns on one
// line, active filters as chips with ×, Who/Status/Phase/Design/Saved views inside the Filters panel,
// and the layout switch on the chip row (Clinical only) — no layouts in the saved-views dropdown.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, title: "Study " + id, pi: "Adam Yanke", team: [], design: "Prospective (Consented)", phase: "Enrolling", milestones: [], noteEntries: [] }, extra || {}) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  st("a"), st("b", { phase: "Analysis", design: "Retrospective" }), st("c", { phase: "Published", pi: "Jorge Chahla" })
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await wait(700); w.eval("syncOnline = true;");
  w.eval(`tab = "worklist"; setWorklistType("clinical"); worklistPerson = "mine"; worklistStatus = "active"; render()`); await wait(80);
  const panel = d.getElementById("fpanel-worklist");
  check("Worklist: one toolbar with search, Filters and Columns", !!d.querySelector(".fbar #worklist-search") && !!d.getElementById("filters-btn-worklist") && !!d.querySelector(".fbar #wl-columns"));
  check("filter panel starts closed and holds Who/Status/Phase/Saved", !panel.classList.contains("open") && panel.contains(d.getElementById("wl-person")) && panel.contains(d.querySelector("[data-wl=going]")) && panel.contains(d.getElementById("wl-phase")) && panel.contains(d.getElementById("fs-select-worklist")));
  d.getElementById("filters-btn-worklist").click();
  check("Filters opens the panel", panel.classList.contains("open"));
  const chips = () => [...d.querySelectorAll(".fchip")].map(c => c.textContent.replace("×", "").trim());
  check("chips show what's on", chips().join("|") === "Mine|Active", chips());
  check("badge counts them", /Filters\s*2/.test(d.getElementById("filters-btn-worklist").textContent));
  check("layout switch on the chip row (Clinical)", !!d.querySelector(".fchips [data-wl-layout=progress]"));
  d.querySelector('[data-fchip="worklist:1"]').click(); await wait(50);
  check("× on Active clears it", w.eval("worklistStatus") === "all" && chips().join("|") === "Mine", chips());
  check("panel stays open after a re-render", d.getElementById("fpanel-worklist").classList.contains("open"));
  d.getElementById("fclear-worklist").click(); await wait(50);
  check("Clear all shows everything", w.eval("worklistPerson") === "all" && !d.querySelector(".fchip"));
  d.getElementById("fdone-worklist").click();
  check("Done closes the panel", !d.getElementById("fpanel-worklist").classList.contains("open"));
  w.eval(`setWorklistType("retrospective"); render()`); await wait(50);
  check("no layout switch off Clinical", !d.querySelector("[data-wl-layout]"));
  w.eval(`tab = "studies"; studyFilter = "Active"; personFilter = "mine"; render()`); await wait(80);
  check("Studies: same toolbar", !!d.querySelector(".fbar #study-search") && !!d.getElementById("fpanel-studies").contains(d.getElementById("phase-filter")));
  check("Studies chips", chips().join("|") === "Mine|Active", chips());
  d.querySelector('[data-filter="Published"]').click(); await wait(50);
  check("status buttons inside the panel still work", w.eval("studyFilter") === "Published");
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
