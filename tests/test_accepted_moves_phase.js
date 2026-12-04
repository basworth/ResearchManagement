// William Lee, 4 Dec 2026: "When a manuscript submission decision is set as accepted, the study status
// should also be set to Accepted/In Press." Agreed by Adam: by hand it moves at once with Undo; by
// email one approval does both; On Hold never moves; revisions keep the offer box.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, title: "Study " + id, pi: "Adam Yanke", team: [], design: "Retrospective (Non-Consented)", phase: "Submitted", journal: "AJSM", decision: "Awaiting decision", milestones: [], noteEntries: [] }, extra || {}) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  st("a", { journalTrackingId: "AJSM-26-1111" }), st("h", { phase: "On Hold" }), st("r", {}), st("e", { journalTrackingId: "ASMAR-26-278", journal: "ASMAR" })
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
const phase = id => w.eval(`studyById("${id}").phase`);
const pick = async (id, v) => { w.eval(`openStudy("${id}"); tab = "studies"; studySectionState = {}; sectionStateForStudy = "${id}"; studySectionState.manuscript = true; render()`); await wait(60); const sel = d.getElementById("ms-decision"); sel.value = v; sel.onchange(); await wait(60); };
(async () => {
  await wait(700); w.eval("syncOnline = true;");
  await pick("a", "Accepted");
  check("Accepted by hand moves the study at once", phase("a") === "Accepted / In Press", phase("a"));
  check("...no offer box left behind", !d.getElementById("phase-offer-yes"));
  const undo = d.querySelector("#toast .toast-action");
  check("...with an Undo on the toast", !!undo && /Undo/.test(undo.textContent));
  if (undo) undo.onclick(); await wait(40);
  check("Undo puts the phase back and keeps the decision", phase("a") === "Submitted" && w.eval(`studyById("a").decision`) === "Accepted");
  await pick("h", "Accepted");
  check("On Hold is never moved", phase("h") === "On Hold");
  await pick("r", "Minor revision");
  check("A revision still offers the box instead of moving", phase("r") === "Submitted" && !!d.getElementById("phase-offer-yes"));
  w.eval(`studyById("a").phase = "Submitted"; studyById("a").decision = "Awaiting decision";`);
  const r = JSON.parse(w.eval(`JSON.stringify(readEmail("Ref AJSM-26-1111. We are pleased to inform you that your manuscript has been accepted for publication.", "Decision").changes)`));
  const dc = r.find(c => c.field === "decision");
  check("An emailed acceptance proposes the decision with the status move", dc && dc.to === "Accepted" && dc.alsoPhase === "Accepted / In Press" && !dc.safe, r);
  w.eval(`studyById("a").phase = "Submitted"; studyById("a").decision = "Awaiting decision";`);
  const ap = JSON.parse(w.eval(`JSON.stringify(applyChange(studyById("a"), ${JSON.stringify(dc)}))`));
  check("One approval records both", phase("a") === "Accepted / In Press" && w.eval(`studyById("a").decision`) === "Accepted" && /Accepted \/ In Press/.test(ap.to), ap);
  const e = JSON.parse(w.eval(`JSON.stringify(readEmail("Re ASMAR-26-278. It has now been reviewed and acceptance will be based on your completing satisfactory revisions as outlined in the comments below.", "Your Submission (ASMAR-26-278)").changes)`));
  const ed = e.find(c => c.field === "decision");
  check("Conditional acceptance reads as a revision, not an acceptance", ed && ed.to === "Minor revision" && !ed.alsoPhase, e);
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
