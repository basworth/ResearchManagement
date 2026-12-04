// Protocols and papers (Adam, 4 Dec 2026): "it will need a manuscript title that will almost never
// match the IRB title, [and] multiple manuscripts coming from the same data set, such as Misha".
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, pi: "Adam Yanke", team: [], design: "Prospective (Consented)", milestones: [], noteEntries: [] }, extra) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  st("pr", { title: "MISHA Knee System Evaluation for Medial Knee Osteoarthritis", nickname: "MISHA trial", phase: "Enrolling", irb: "24112603", irbStatus: "Approved", irbExpiry: "2027-05-01" }),
  st("p1", { title: "MISHA six month data", nickname: "MISHA 6 Month", phase: "Submitted", protocolId: "pr", manuscriptTitle: "Early Outcomes of an Implantable Shock Absorber for Medial Knee Osteoarthritis", irbStatus: "Not Submitted", journal: "AJSM", journalTrackingId: "AJSM-26-9999" }),
  st("x", { title: "Unrelated retro study", phase: "Analysis", design: "Retrospective (Non-Consented)" }),
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
const main = () => d.getElementById("main");
const match = (t) => w.eval(`(function(){ var m = matchStudyFromText(${JSON.stringify(t)}); return m ? m.study.id : ""; })()`);
(async () => {
  await wait(700); w.eval("syncOnline = true;");
  check("paper finds its protocol", w.eval(`protocolOf(studyById("p1")).id`) === "pr");
  check("protocol lists its paper", w.eval(`papersOf(studyById("pr")).map(function(x){return x.id}).join()`) === "p1");
  check("paper inherits the IRB number and status", w.eval(`irbFieldOf(studyById("p1"),"irb")`) === "24112603" && w.eval(`irbFieldOf(studyById("p1"),"irbStatus")`) === "Approved");
  check("an email quoting the manuscript title reaches the paper", match("Re: Early Outcomes of an Implantable Shock Absorber for Medial Knee Osteoarthritis — decision") === "p1");
  check("an email quoting the IRB number reaches the protocol, not the paper", match("Continuing review due for 24112603") === "pr");
  w.eval(`openStudy("pr"); tab = "studies"; render()`); await wait(80);
  check("protocol page shows Papers from this protocol", /PAPERS FROM THIS PROTOCOL/.test(main().textContent) && /MISHA 6 Month/.test(main().textContent));
  check("...with an Add paper button", !!d.getElementById("add-paper-btn"));
  const row = main().querySelector('[data-open-paper="p1"]'); row.onclick(); await wait(60);
  check("tapping a paper opens it", w.eval("detailStudyId") === "p1");
  check("paper page shows its protocol and inherited IRB", /PAPER FROM PROTOCOL/.test(main().textContent) && /IRB 24112603/.test(main().textContent) && /from its protocol/.test(main().textContent));
  check("paper page shows the manuscript title", /Manuscript: Early Outcomes/.test(main().textContent));
  check("Manuscript title field in the submission section", !!d.getElementById("ms-title") && d.getElementById("ms-title").value.indexOf("Early Outcomes") === 0);
  check("paper page offers no Add paper (papers don't nest)", !d.getElementById("add-paper-btn"));
  w.eval(`openStudy("pr"); render()`); await wait(60);
  d.getElementById("add-paper-btn").onclick(); await wait(80);
  check("Add paper preselects this protocol", d.getElementById("f-protocol") && d.getElementById("f-protocol").value === "pr");
  d.getElementById("f-title").value = "MISHA two year outcomes";
  d.getElementById("sheet-save").click(); await wait(120);
  const kids = JSON.parse(w.eval(`JSON.stringify(papersOf(studyById("pr")).map(function(x){return [x.title, x.pi, x.phase]}))`));
  check("new paper saved under the protocol", kids.length === 2 && kids.some(k => k[0] === "MISHA two year outcomes" && k[1] === "Adam Yanke"), kids);
  w.eval(`openStudy("x"); render()`); await wait(60);
  check("a study with no IRB # and no papers shows no papers card", !/PAPERS FROM THIS PROTOCOL/.test(main().textContent));
  w.eval(`worklistPerson = "all"; worklistStatus = "all"; tab = "worklist"; setWorklistType("all"); render()`); await wait(60);
  check("Worklist shows the paper's inherited IRB #", (main().textContent.match(/24112603/g) || []).length >= 2);
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
