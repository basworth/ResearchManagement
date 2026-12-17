// Authors on each abstract, Manuscript Authors suggested from them, and the team following both
// (requested 17 Dec 2026, forwarded by Adam).
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  { id: "00000000-0000-0000-0000-000000000001", kind: "meta", updated_at: now, workspace: "sports-yanke", data: { id: "00000000-0000-0000-0000-000000000001", names: ["Adam Yanke", "Cade Smelley", "Anna Yum", "Divesh Sachdev"], degrees: {} } },
  { id: "s1", kind: "study", updated_at: now, workspace: "sports-yanke", data: { id: "s1", title: "Abstract Author Study", pi: "Adam Yanke", team: ["Cade Smelley"], design: "Retrospective (Non-Consented)", phase: "Manuscript", milestones: [], noteEntries: [],
    abstracts: [{ id: "a1", meeting: "AAOS 2027", date: "2026-10-01", status: "Accepted" }, { id: "a2", meeting: "AOSSM 2027", date: "2026-11-01", status: "Submitted" }] } }
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.prompt = () => ""; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
const S = () => w.eval("studyById('s1')");
const J = (expr) => w.eval("JSON.stringify(" + expr + ")");
(async () => {
  await wait(700); w.eval("syncOnline = true;");
  w.eval(`tab = "studies"; render()`); await wait(60);
  w.eval(`openStudy("s1"); render();`); await wait(120);
  const open = (key) => { const t = d.querySelector(`[data-sec-toggle="${key}"]`); if (t && !w.eval(`studySectionState[${JSON.stringify(key)}]`)) t.click(); };
  open("abstracts"); open("authors"); await wait(60);
  check("each abstract has its own author area", d.querySelectorAll("[data-abs-authors]").length === 2);
  check("section is called Manuscript Authors", [...d.querySelectorAll("[data-sec-toggle]")].some(t => t.textContent.includes("Manuscript Authors")));

  const sel = d.querySelector('[data-absau-add="a1"]');
  sel.value = "Anna Yum"; sel.dispatchEvent(new w.Event("change")); await wait(60);
  check("pick a lab member onto an abstract", J("abstractAuthorsOf(studyById('s1').abstracts.find(a=>a.id==='a1'))") === '["Anna Yum"]');
  check("a lab member on an abstract joins the team", S().team.includes("Anna Yum"), S().team);

  d.querySelector('[data-absau-name="a1"]').value = "Jane Outside";
  d.querySelector('[data-absau-addname="a1"]').click(); await wait(60);
  check("type an outside co-author onto an abstract", J("abstractAuthorsOf(studyById('s1').abstracts.find(a=>a.id==='a1'))") === '["Anna Yum","Jane Outside"]');
  check("an outside name does NOT join the team", !S().team.includes("Jane Outside"), S().team);

  const sel2 = d.querySelector('[data-absau-add="a2"]');
  sel2.value = "Divesh Sachdev"; sel2.dispatchEvent(new w.Event("change")); await wait(60);
  d.querySelector('[data-absau-up="a1:1"]').click(); await wait(60);
  check("reorder abstract authors", J("abstractAuthorsOf(studyById('s1').abstracts.find(a=>a.id==='a1'))") === '["Jane Outside","Anna Yum"]');

  open("authors"); await wait(40);
  const sugg = [...d.querySelectorAll("[data-author-suggest]")].map(b => b.dataset.authorSuggest);
  check("lab authors are already in via the team; outside ones are suggested", sugg.join("|") === "Jane Outside", sugg);
  d.querySelector('[data-author-suggest="Jane Outside"]').click(); await wait(60);
  check("tap a suggestion to add it", w.eval("authorsFor(studyById('s1'))").includes("Jane Outside"));
  ["Lee Guest", "Sam Guest"].forEach(n => { d.querySelector('[data-absau-name="a2"]').value = n; d.querySelector('[data-absau-addname="a2"]').click(); });
  await wait(60); open("authors"); await wait(40);
  d.getElementById("author-suggest-all").click(); await wait(60);
  const ms = w.eval("authorsFor(studyById('s1'))");
  check("Add all adds every remaining abstract author", ["Lee Guest", "Sam Guest"].every(n => ms.includes(n)), ms);
  w.eval(`(function(){ const x = studyById('s1'); x.authors = ["Cade Smelley","Adam Yanke"]; x.abstracts[0].authors = ["Zed Extra"]; upsertStudy(x); })()`); await wait(60);
  open("authors"); await wait(40);
  d.querySelector('[data-author-suggest="Zed Extra"]') && d.querySelector('[data-author-suggest="Zed Extra"]').click(); await wait(40);
  w.eval(`(function(){ const x = studyById('s1'); x.authors = ["Cade Smelley","Adam Yanke"]; upsertStudy(x); })()`); await wait(60);
  open("authors"); await wait(40);
  const allBtn = d.getElementById("author-suggest-all");
  if (allBtn) allBtn.click(); else { const one = d.querySelector('[data-author-suggest]'); }
  await wait(60);
  const ms2 = w.eval("authorsFor(studyById('s1'))");
  check("Add all goes in ahead of the PI when the PI is last", ms2[ms2.length - 1] === "Adam Yanke", ms2);
  check("no suggestions left once all are added", !d.querySelector("[data-author-suggest]"));

  open("authors"); await wait(40);
  d.getElementById("author-add-name").value = "Pat Visiting";
  d.getElementById("author-add-name-btn").click(); await wait(60);
  check("type a name straight into the manuscript list", w.eval("authorsFor(studyById('s1'))").includes("Pat Visiting"));

  open("abstracts"); await wait(40);
  [0, 0, 0].forEach(() => { const b = d.querySelector('[data-absau-del^="a2:"]'); if (b) b.click(); });
  await wait(60);
  check("removing an abstract author keeps them on the team", S().team.includes("Divesh Sachdev") && J("abstractAuthorsOf(studyById('s1').abstracts.find(a=>a.id==='a2'))") === "[]");
  const cp = d.querySelector('[data-absau-copyms="a2"]');
  check("empty abstract offers the manuscript list", !!cp);
  cp.click(); await wait(60);
  check("copy manuscript authors onto an abstract", J("abstractAuthorsOf(studyById('s1').abstracts.find(a=>a.id==='a2'))") === J("authorsFor(studyById('s1'))"));
  check("roster unchanged by outside names", !w.eval("state.roster").includes("Jane Outside"));
  check("New balloon for the release", w.eval("balloonsVersion()") >= 22);
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
