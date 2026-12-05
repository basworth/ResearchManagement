// Progress to first patient (Adam, 4 Dec 2026): circles per stage with days, submitted/approved,
// whose court (Rush / Study team / Industry) from the portal history, waits per party, enrolling
// studies as bars, CRCM on the study, and "Ask … for an update" by whoever it's waiting on.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, title, phase, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, title, nickname: title, pi: "Adam Yanke", team: [], design: "Prospective (Consented)", phase, milestones: [], noteEntries: [] }, extra || {}) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  { id: "p-carla", kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: "p-carla", name: "Carla Edwards", email: "carla@x.edu", position: "CRCM" } },
  st("c", "COCA", "Initiation", { irb: "26040103", crcm: "Carla Edwards",
    initiationProgress: { irb: { status: "Passed", submitted: "2026-04-14", passed: "2026-06-10" }, contract: { status: "Passed", submitted: "2026-04-16", passed: "2026-09-28" }, sync: { status: "Submitted", submitted: "2026-09-28" } },
    stageHistory: { irb: [["2026-04-08","2026-04-14","Study team","drafting",true],["2026-04-14","2026-04-23","Rush","pre-review"],["2026-04-23","2026-04-27","Study team","changes"],["2026-04-27","2026-05-26","Rush","committee"],["2026-05-28","2026-06-09","Industry","sponsor revised"]],
      sync: [["2026-09-28","2026-11-04","Rush","in SYNC"],["2026-11-04","2026-11-24","Study team","budget"],["2026-11-25","","Rush","awaiting SYNC"]] } }),
  st("q", "Control Cohort", "Initiation", { crcm: "Carla Edwards", initiationProgress: { irb: { status: "Submitted", submitted: "2026-11-10" } },
    stageHistory: { irb: [["2026-11-10","2026-11-18","Rush","pre-review"],["2026-12-03","","Study team","making changes"]] } }),
  st("e", "Brace", "Enrolling", { enrollCurrent: "14", enrollTarget: "40" }),
  st("r", "Retro thing", "Initiation", { design: "Retrospective (Non-Consented)" })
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
  w.eval(`worklistPerson = "all"; worklistStatus = "all"; tab = "worklist"; setWorklistType("clinical"); render()`); await wait(40);
  const pbtn = main().querySelector('[data-wl-layout="progress"]');
  check("Clinical offers a Progress layout", !!pbtn);
  pbtn.onclick(); await wait(40);
  const t = main().textContent;
  check("enrolling studies sit on the left as bars", /Brace/.test(main().querySelector(".pg-enr").textContent) && /14 \/ 40/.test(t));
  check("only prospective studies before enrolling get circles", main().querySelectorAll(".pg-row").length === 2 && !/Retro thing/.test(t));
  const coca = [...main().querySelectorAll(".pg-row")].find(r => /COCA/.test(r.textContent));
  const dots = coca.querySelectorAll(".pg-st");
  check("seven stages in order", [...dots].map(x => x.querySelector(".pg-lbl").textContent).join(",") === "IRB,Coverage analysis,Contract,SYNC,OnCore open,SIV,First patient");
  check("a finished stage shows only how long it took", dots[0].classList.contains("done") && dots[0].querySelector(".pg-d").textContent === "57 days");
  check("a waiting stage is half-filled with days so far", dots[3].classList.contains("cur") && /days/.test(dots[3].querySelector(".pg-d").textContent));
  check("the row says where it's stuck", /SYNC: \d+ days/.test(coca.querySelector(".pg-stuck").textContent));
  check("CRCM shows on the row", /CRCM Carla Edwards/.test(coca.textContent));
  check("per-party waits under the study", /Rush/.test(coca.querySelector(".pg-strip").textContent) && /Industry/.test(coca.querySelector(".pg-strip").textContent));
  dots[0].onclick(); await wait(10);
  const det = coca.querySelector(".pg-detail");
  check("tapping a circle shows its dates", det.style.display === "block" && /Submitted/.test(det.textContent) && /Took 57 days/.test(det.textContent));
  check("...and whose court, with drafting not counted", /Longest wait: 29 days on Rush/.test(det.textContent) && /not counted/.test(det.textContent));
  check("drafting is left out of the averages", w.eval(`pgStat([4]).avg`) === 4 && /Study team\s*\d+ d avg \(4–20\)/.test(coca.querySelector(".pg-strip").textContent), coca.querySelector(".pg-strip").textContent);
  check("Who are we waiting on table", /Who are we waiting on/i.test(t) && main().querySelectorAll(".pg-who tr").length === 4);
  // Ask for an update
  dots[3].onclick(); await wait(10);
  const ask = det.querySelector("[data-pg-ask]");
  check("a waiting stage offers Ask … for an update", !!ask && /Ask .* for an update/.test(ask.textContent), ask && ask.textContent);
  ask.onclick({ stopPropagation(){} }); await wait(30);
  check("with no Rush contact it opens the contacts sheet", /Contacts for updates/.test(d.getElementById("sheet").textContent));
  d.getElementById("sc-sync-name").value = "Sam Sync"; d.getElementById("sc-sync-email").value = "sam@rush.edu";
  d.getElementById("sheet-save").click(); await wait(40);
  check("contacts are saved team-wide", w.eval("state.stageContacts.sync.email") === "sam@rush.edu" && w.eval("JSON.stringify(rosterPayload().stageContacts)").indexOf("sam@rush.edu") > 0);
  const q = [...main().querySelectorAll(".pg-row")].find(r => /Control Cohort/.test(r.textContent));
  q.querySelector(".pg-st").onclick(); await wait(10);
  const qa = q.querySelector("[data-pg-ask]");
  check("waiting on the study team asks the CRCM", qa && /Ask Carla for an update/.test(qa.textContent), qa && qa.textContent);
  check("the mail goes to the CRCM's address", w.eval(`askContact(studyById("q"), "irb", "Study team").email`) === "carla@x.edu");
  check("CRCM picker in Edit Study", (() => { w.eval(`openStudyForm(studyById("c"))`); const el = d.getElementById("f-crcm"); return el && el.value === "Carla Edwards" && /Kavita Ahuja/.test(el.innerHTML); })());
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
