// Worklist split by study type (3 Dec 2026): Clinical / Retrospective / Basic science / All, each
// with its own columns; prospective studies gain Follow-up and Closeout / Data Lock.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, title, design, phase, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, title, nickname: title, pi: "Adam Yanke", team: [], design, phase, milestones: [], noteEntries: [] }, extra || {}) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  st("p1", "Trial A", "Prospective (Consented)", "Enrolling", { enrollCurrent: "12", enrollTarget: "40", irbExpiry: "2027-06-01", nct: "NCT01234567", grant: { source: "Arthrex", enabled: true } }),
  st("p2", "Trial B", "Prospective (Consented)", "Follow-up", { followUp: [{ label: "1 yr", due: 10, done: 6 }] }),
  st("r1", "Retro A", "Retrospective (Non-Consented)", "Data Extraction"),
  st("b1", "Bench A", "Basic Science / Exempt", "Experiments", { grant: { source: "OREF", enabled: true } }),
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
const main = () => d.getElementById("main");
(async () => {
  await wait(700); w.eval("syncOnline = true;");
  check("prospective track has Follow-up and Closeout", JSON.stringify(w.eval(`TRACK_PHASES["Prospective (Consented)"]`)).includes("Follow-up") && w.eval(`TRACK_PHASES["Prospective (Consented)"].indexOf("Closeout / Data Lock")`) > 0);
  check("a study already in Follow-up keeps its phase", w.eval(`studyById("p2").phase`) === "Follow-up");
  w.eval(`worklistPerson = "all"; tab = "worklist"; render()`); await wait(50);
  const typeBtns = [...main().querySelectorAll("[data-wl-type]")].map(b => b.textContent.replace(/\s+/g, " ").trim());
  check("four type buttons with counts", typeBtns.length === 4 && /Clinical 2/.test(typeBtns[0]) && /Retrospective 1/.test(typeBtns[1]) && /Basic science 1/.test(typeBtns[2]), typeBtns);
  main().querySelector('[data-wl-type="clinical"]').onclick(); await wait(40);
  const heads = [...main().querySelectorAll("th")].map(t => t.textContent);
  check("Clinical shows only prospective studies", /Trial A/.test(main().textContent) && !/Retro A|Bench A/.test(main().textContent));
  check("...with clinical columns", ["IRB Expires", "Start-up", "Follow-up", "ClinicalTrials.gov", "Sponsor / Funding"].every(h => heads.some(x => x.indexOf(h) === 0)), heads);
  check("...showing the data", /NCT01234567/.test(main().textContent) && /Arthrex/.test(main().textContent) && /60%/.test(main().textContent));
  check("the type status buttons still work", !!main().querySelector('.seg button[data-wl="going"]'));
  main().querySelector('[data-wl-layout="enrolling"]').onclick(); await wait(40);
  check("Enrolling & follow-up includes the Follow-up trial", /Trial B/.test(main().textContent) && /Trial A/.test(main().textContent));
  main().querySelector('[data-wl-type="basic"]').onclick(); await wait(40);
  check("Basic science leaves the clinical layout and shows its own columns", w.eval("worklistLayout") === "table" && /Bench A/.test(main().textContent) && !/IRB Expires/.test(main().textContent));
  check("each type remembers its own columns", JSON.stringify(w.eval("worklistColumns")) === JSON.stringify(w.eval("WL_TYPE_DEFAULT_COLUMNS.basic")));
  w.eval(`setWorklistColumns(["nickname","phase"])`);
  main().querySelector && w.eval(`setWorklistType("clinical"); render()`); await wait(30);
  check("...switching type doesn't carry another type's columns", w.eval("worklistColumns").indexOf("irbExpiry") >= 0);
  w.eval(`setWorklistType("basic")`);
  check("...and coming back restores the custom set", JSON.stringify(w.eval("worklistColumns")) === '["nickname","phase"]');
  const sa = (() => { try { return fs.readFileSync(PROJECT + "/supabase/functions/stage-alerts/index.ts", "utf8"); } catch (e) { return ""; } })();
  if (sa) check("IRB expiry alerts cover Follow-up and Closeout", /LIVE_PHASES = \[[^\]]*"Follow-up", "Closeout \/ Data Lock"\]/.test(sa));
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
