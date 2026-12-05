// On the IRB (Adam, 5 Dec 2026): team members on the study's IRB application get ✓ IRB, anyone not on
// it is flagged, and a paper uses its protocol's list.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const st = (id, extra) => ({ id, kind: "study", updated_at: now, workspace: "sports-yanke", data: Object.assign({ id, title: "Study " + id, pi: "Jorge Chahla", team: ["Adam Yanke", "Max Lee"], design: "Prospective (Consented)", phase: "Initiation", milestones: [], noteEntries: [] }, extra || {}) });
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  st("p", { irb: "26040103", irbStaffAt: "2026-12-05", irbStaff: [{ name: "Jorge Chahla", role: "Principal Investigator" }, { name: "Carla Edwards", role: "Study Coordinator" }, { name: "Adam Yanke", role: "Co-Investigators" }] }),
  st("k", { protocolId: "p", team: ["Carla Edwards"] }),
  st("x", {})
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
  check("team member on the IRB is recognised", w.eval(`isOnIrb(studyById("p"), "Adam Yanke")`) === true);
  check("team member not on it isn't", w.eval(`isOnIrb(studyById("p"), "Max Lee")`) === false);
  w.eval(`openStudy("p"); tab = "studies"; render()`); await wait(60);
  const t = d.getElementById("main").textContent;
  check("study page marks ✓ IRB and not on IRB", /Adam Yanke ✓ IRB/.test(t) && /Max Lee not on IRB/.test(t), t.slice(0, 600));
  check("study page lists the IRB staff with roles", /On the IRB per the Rush Research Portal/.test(t) && /Carla Edwards \(Coordinator\)/.test(t));
  check("a paper uses its protocol's IRB list", w.eval(`isOnIrb(studyById("k"), "Carla Edwards")`) === true);
  w.eval(`openStudy("x"); render()`); await wait(40);
  check("a study with no IRB list shows no tags", !/not on IRB|✓ IRB/.test(d.getElementById("main").textContent));
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
