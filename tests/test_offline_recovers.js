// "Why does this say Offline?" (Adam, 7 Dec 2026): a save that failed during a blip left the pill on
// Offline — and editing locked — even after the connection was back and fresh data had loaded.
const PROJECT = require("path").join(__dirname, "..");
const fs = require("fs");
const { JSDOM } = require("jsdom");
const { makeMockSupabase } = require(__dirname + "/supabase_mock.js");
const html = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
const now = new Date().toISOString();
const U = "test-user-1";
const items = [
  { id: U, kind: "profile", updated_at: now, workspace: "sports-yanke", data: { id: U, name: "Adam Yanke", email: "a@b.c", position: "Clinician", admin: true, alertEmailAsked: true, degreesAsked: true, tourSeen: 1, balloonsSeen: 999, fieldsChosen: true } },
  { id: "s1", kind: "study", updated_at: now, workspace: "sports-yanke", data: { id: "s1", title: "Study s1", pi: "Adam Yanke", team: [], phase: "Initiation", milestones: [], noteEntries: [] } }
];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  beforeParse(win) { win.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }); win.confirm = () => true; win.localStorage.setItem("rt-seeded", "1");
    win.supabase = { createClient: () => makeMockSupabase({ items }) }; } });
const w = dom.window, d = w.document;
let pass = 0, fail = 0;
const check = (n, c, x) => c ? (console.log("  ok  ", n), pass++) : (console.log("  FAIL", n, x === undefined ? "" : "->" + JSON.stringify(x)), fail++);
const wait = ms => new Promise(r => setTimeout(r, ms));
const pill = () => d.getElementById("sync-pill").textContent;
(async () => {
  await wait(700);
  w.eval(`setSyncPill(false, "Offline")`);
  check("starts Offline and blocks edits", pill() === "Offline" && w.eval("canEditData()") === false);
  w.dispatchEvent(new w.Event("online")); await wait(150);
  check("the browser's 'online' event brings it back", /Synced|Live/.test(pill()) && w.eval("canEditData()") === true, pill());
  w.eval(`setSyncPill(false, "Offline")`);
  d.dispatchEvent(new w.Event("visibilitychange")); await wait(150);
  check("returning to the tab with a good pull clears Offline", /Synced|Live/.test(pill()), pill());
  const src = fs.readFileSync(PROJECT + "/research-tracker.html", "utf8");
  const tail = src.slice(src.indexOf('setSyncPill(false, "Offline");\n      // Without this'), src.indexOf('setSyncPill(false, "Offline");\n      // Without this') + 300);
  check("a failed save schedules a reconnect", /scheduleReconnect\(\)/.test(tail));
  console.log(`\n${fail ? "FAILED" : "ALL CLEAR"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
