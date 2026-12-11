// Import an old tracker (Adam, 11 Dec 2026): a new lab's previous spreadsheet becomes proposed studies,
// reviewed before anything is saved; PHI columns dropped; duplicates unticked; leftovers kept in notes.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  { id: "s1", kind: "study", updated_at: now, workspace: "sports-yanke", data: { id: "s1", title: "Hip Arthroscopy Outcomes in Adolescents", pi: "Adam Yanke", team: [], phase: "Analysis", milestones: [], noteEntries: [] } }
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
  const csv = 'Old lab tracker,,,\n' +
    'Project Name,PI,Residents,Status,Type,IRB #,MRN,Date of Birth,Journal,Next steps\n' +
    'Hip arthroscopy outcomes in adolescents,Adam Yanke,,writing,retro,,,,,\n' +
    'FAI and labral repair at 10 years,Shane Nho,"Jack Yang, Ryan Rutherford",submitted,retrospective chart review,21050401,1234567,1/2/1960,AJSM,awaiting reviews\n' +
    'Capsular closure RCT,Shane Nho,Jack Yang,enrolling,RCT,25010308,,,,"enrolled 40/120"\n' +
    'Gluteus medius repair biomechanics,Shane Nho,,idea,cadaver,,,,,find funding\n';
  w.__csv = csv;
  const plan = w.eval(`importPlan([{ name: "tracker.csv", rows: importCsvRows(__csv) }], state.studies, "tracker.csv")`);
  check("found the four studies under the header row", plan.rows.length === 4, plan.rows.length);
  check("PHI columns dropped and named", plan.dropped.includes("MRN") && plan.dropped.includes("Date of Birth"), plan.dropped);
  check("no row carries the MRN or DOB", !JSON.stringify(plan.rows.map(r => ({ ...r, dup: null }))).match(/1234567|1960/));
  const fai = plan.rows[1];
  check("title, PI and team mapped", fai.title === "FAI and labral repair at 10 years" && fai.pi === "Shane Nho" && fai.team.join("|") === "Jack Yang|Ryan Rutherford", fai);
  check("phase and design understood", fai.phase === "Submitted" && fai.design === "Retrospective (Non-Consented)" && plan.rows[2].phase === "Enrolling" && plan.rows[2].design === "Prospective (Consented)" && plan.rows[3].phase === "Concept" && plan.rows[3].design === "Basic Science / Exempt");
  check("IRB # and journal mapped", fai.irb === "21050401" && fai.journal === "AJSM");
  check("unmatched column kept for notes", fai.extras.some(x => /Next steps: awaiting reviews/.test(x)), fai.extras);
  check("existing study flagged as duplicate and unticked", plan.rows[0].dup && plan.rows[0].on === false && plan.rows[1].on === true);
  // Review sheet and Add
  w.__plan = plan;
  w.eval(`openImportReview(__plan)`); await wait(50);
  check("review sheet lists the rows with Add count", d.querySelectorAll(".imp-row").length === 4 && /Add 3/.test(d.getElementById("sheet-save").textContent), d.getElementById("sheet-save").textContent);
  check("review sheet names the dropped columns", /Left out \(possible patient information\)/.test(d.getElementById("sheet").textContent));
  const before = w.eval("state.studies.length");
  d.getElementById("sheet-save").click(); await wait(80);
  const added = w.eval(`state.studies.filter(s => s.importedFrom === "tracker.csv")`);
  check("three studies added, the duplicate skipped", added.length === 3 && w.eval("state.studies.length") === before + 3, added.length);
  const a = added.find(s => /FAI/.test(s.title));
  check("added study carries notes with leftovers and source", a && /Imported from tracker\.csv/.test(a.noteEntries[0].text) && /awaiting reviews/.test(a.noteEntries[0].text));
  await wait(400); check("the sheet closes after Add", !d.getElementById("sheet") || !d.getElementById("sheet").classList.contains("open"));
  // Word-style table / plain list
  const t2 = w.eval(`importHtmlTables('<ul><li>Study one about the knee</li><li>Study two about the hip</li></ul>')`);
  const p2 = w.eval(`importPlan(${JSON.stringify(t2)}, [], "list.docx")`);
  check("a Word list without a table still gives one study per line", p2.rows.length === 2 && p2.rows[0].title === "Study one about the knee", p2.rows.length);
  check("Excel serial dates become ISO", w.eval(`importDate(46000)`) === "2025-12-09", w.eval(`importDate(46000)`));
  w.eval(`tab = "settings"; render()`); await wait(50);
  check("Settings shows Import for a lab admin", !!d.getElementById("settings-import"));
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
