// Shared matching rules — a LITERAL COPY of the block in research-tracker.html that sits between
// "Bumped whenever these rules learn something new" and "The queue".
//
// It is duplicated because the app must read a pasted email with no network, and the server must
// read a forwarded one with no browser. Two copies of a rule is how rules quietly drift apart, so
// test_parser_parity.js runs the same fixtures through both and fails if they ever disagree. If
// you change one, copy it to the other and let the test confirm it.
//
// The only difference between the two: the app reads `state.studies`; here the studies are handed
// in as STUDIES.

// deno-lint-ignore-file no-explicit-any
let STUDIES: any[] = [];
export function setStudies(list: any[]) { STUDIES = list || []; }

// Bumped whenever these rules learn something new. A suggestion records the version that read it,
// so improving the parser re-reads everything it looked at before and got nothing from — otherwise
// a message read by an older, dumber version stays permanently misjudged, which is exactly what
// happened to the first Arthroscopy confirmation.
export const PARSER_VERSION = 13;

// ---------- Protected health information ----------
// The tracker is deliberately study-level and holds no PHI. A forwarded email might, so it is
// scrubbed BEFORE anything is stored — not before it is displayed, which would leave it in the
// database. Conservative on purpose: it would rather redact a grant number that looks like an MRN
// than store an MRN that looks like a grant number.
const PHI_PATTERNS = [
  { re: /\b\d{3}-\d{2}-\d{4}\b/g,                              as: "[ssn removed]" },
  { re: /\bMRN[:# ]*\d{4,12}\b/gi,                             as: "[mrn removed]" },
  { re: /\b(?:medical record(?: number)?|patient id)[:# ]*\d{4,12}\b/gi, as: "[mrn removed]" },
  // A bare 7–12 digit run. Journal tracking IDs carry letters and hyphens, and IRB numbers are
  // matched before this runs, so what's left at this length is usually an identifier.
  { re: /\b\d{7,12}\b/g,                                       as: "[number removed]" },
  { re: /\b(?:dob|date of birth)[:\s]*\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/gi, as: "[dob removed]" },
  { re: /\b\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g,                as: "[phone removed]" }
];
export function stripPHI(text) {
  let out = String(text || "");
  const found = [];
  PHI_PATTERNS.forEach(p => {
    out = out.replace(p.re, () => { found.push(p.as); return p.as; });
  });
  return { text: out, redacted: found.length, kinds: [...new Set(found)] };
}

// ---------- Which study is this about? ----------
// Ordered by how specific the evidence is. A journal tracking ID identifies one study and nothing
// else; a nickname appearing in prose might be a coincidence. Returning HOW it matched matters as
// much as the match: a suggestion you can't audit is one you have to re-check by hand anyway.
// ---------- What people have taught it ----------
// The matcher's real weakness was never its vocabulary — it was having no memory. The same
// journals, coordinators and shorthand recur constantly, so a correction made once should hold.
//
// A hint is: these words, or this sender, mean this study. Hints are data like anything else, so
// they sync to the team — a correction Carla makes helps everyone.
let MATCH_HINTS = [];
export function setMatchHints(list) { MATCH_HINTS = Array.isArray(list) ? list : []; }
// The deadline reader needs the meeting catalogue to know which deadline an email is about. The
// app passes state.meetings; the server loads them and passes the same.
let MEETINGS = [];
export function setMeetings(list) { MEETINGS = Array.isArray(list) ? list : []; }
// Phrases worth remembering out of a corrected email. Not every word — the ones that are rare
// enough to identify something, which is the same test the distinctive-word matcher uses.
//
// 6 Nov 2026 — what went wrong. Three hints taught on 30 Oct learned (a) the forwarder's own
// address ("adam.yanke@rushortho.com means the Osteonecrosis study"), (b) scrambled link tokens,
// the longest "words" in any email, and (c) "confidentiality", "confidential", "distribution" —
// words in every Rush email footer. From then on nearly every forward from the team was filed as a
// note on "Does Normalization Actually Improve…", even one that named its own study word for word.
// So: links are stripped before reading; footer, mailbox and link-junk words never count; our own
// addresses are never a sender hint; and a study the email names exactly beats any hint.
const HINT_IGNORE = new Set(("confidential confidentiality confidentially distribution distribute disclaimer intended recipient recipients " +
  "privileged prohibited notify immediately unauthorized dissemination copying communication communicate addressee " +
  "attachment attachments message messages email mail original forwarded sender received reply unsubscribe privacy policy " +
  "copyright reserved rights studypipeline studyupdate studyupdates tracker pipeline rushortho rush midwest orthopaedics " +
  "orthopedics appointment schedule thebest harrison chicago phone office fellow fellows research medicine sports professor " +
  "chair vice regards thanks thank best dear hello https http www mailto click link").split(/\s+/));
const HINT_OWN_DOMAINS = /@(rushortho\.com|rush\.edu|rushu\.rush\.edu|studypipeline\.com)$/i;
function hintTextOf(text) {
  return String(text || "").replace(/<?(https?:\/\/|www\.)[^\s>]+>?/gi, " ").replace(/\S+@\S+/g, " ");
}
function hintWordOk(w) {
  w = String(w || "");
  if (w.length < 5 || w.length > 18 || HINT_IGNORE.has(w)) return false;
  if (/\d/.test(w) && /[a-z]/.test(w) && w.length > 8) return false;   // link and tracking junk
  return /[aeiou]/.test(w);
}
function hintSenderOk(addr) {
  const a = String(addr || "").trim().toLowerCase();
  return !!a && a.indexOf("@") > 0 && !HINT_OWN_DOMAINS.test(a);
}
function hintPhrasesFrom(text, limit) {
  const freq = new Map();
  matchTokens(hintTextOf(text)).filter(hintWordOk).forEach(w => freq.set(w, (freq.get(w) || 0) + 1));
  return [...freq.keys()]
    .sort((a, b) => b.length - a.length)
    .slice(0, limit || 8);
}
function matchByHint(text, only) {
  // Hyphens kept: an address like editor@ortho-journal.org would otherwise be split in two and
  // never match the sender we recorded.
  const hay = " " + String(text || "").toLowerCase().replace(/[^a-z0-9@.\-]+/g, " ") + " ";
  const wordHay = " " + hintTextOf(text).toLowerCase().replace(/[^a-z0-9@.\-]+/g, " ") + " ";
  for (const h of MATCH_HINTS) {
    if (!h || !h.studyId || h.disabled) continue;
    // A sender is the strongest hint there is: an editorial system writes from one address about
    // one manuscript, and a coordinator emails about the studies they run.
    if (only !== "words" && h.sender && hintSenderOk(h.sender) && hay.indexOf(" " + String(h.sender).toLowerCase() + " ") >= 0) {
      return { studyId: h.studyId, basis: `you taught it that ${h.sender} means this study` };
    }
    if (only === "sender") continue;
    const words = (h.words || []).filter(w => hintWordOk(w) && wordHay.indexOf(" " + w + " ") >= 0);
    // Two matched words, not one: a single remembered word is how a hint starts matching things
    // it shouldn't.
    if (words.length >= 2) {
      return { studyId: h.studyId, basis: `you taught it that "${words.slice(0, 3).join('", "')}" means this study` };
    }
  }
  return null;
}

export function matchStudyFromText(text) {
  const t = String(text || "");
  const studies = STUDIES;
  // An outside sender someone taught it (an editorial office writing about one manuscript) still
  // comes first: that's a deliberate correction and the text may well quote the wrong study.
  const bySender = matchByHint(t, "sender");
  if (bySender) {
    const s = studies.find(x => x.id === bySender.studyId);
    if (s) return { study: s, basis: bySender.basis };
  }
  const normText = t.replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2014]/g, "-").replace(/\s+/g, " ");
  // Papers last: an IRB number in an email is about the protocol, not one of the papers sharing it.
  const ordered = studies.filter(s => !s.protocolId).concat(studies.filter(s => s.protocolId));
  const tryField = (field, label, minLen) => {
    for (const s of ordered) {
      const v = String(s[field] || "").trim();
      if (!v || v.length < (minLen || 4)) continue;
      // Escaped: IRB numbers and tracking IDs contain characters that are regex syntax. Spacing and
      // quote marks are evened out on both sides first: a journal wraps a long title over two lines
      // and writes Schöttle’s with a curly apostrophe (11 Nov 2026, ARTH-26-418R2 matched nothing).
      const norm = (x) => String(x).replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2014]/g, "-").replace(/\s+/g, " ");
      const re = new RegExp("(^|[^A-Za-z0-9])" + norm(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^A-Za-z0-9]|$)", "i");
      if (re.test(normText)) return { study: s, basis: `${label} ${v}` };
    }
    return null;
  };
  // Otherwise an identifier or the study's full title in the email beats a taught WORD hint: word
  // hints used to come before everything, and one bad one overruled emails naming their own study.
  const named = tryField("journalTrackingId", "tracking ID", 4)
      || tryField("irb", "IRB number", 4)
      || tryField("nct", "ClinicalTrials.gov number", 6)
      // Title before nickname: a full IRB title appearing in an email is unambiguous, whereas a
      // nickname like "Meniscus" could be any of several studies or just a word in a sentence.
      // The manuscript title first: it is what a journal quotes, and the IRB title rarely is.
      || tryField("manuscriptTitle", "manuscript title", 12)
      || tryField("title", "study title", 12);
  if (named) return named;
  const taught = matchByHint(t, "words");
  if (taught) {
    const s = studies.find(x => x.id === taught.studyId);
    if (s) return { study: s, basis: taught.basis };
  }
  return tryField("nickname", "nickname", 6)
      // Last resort, and the one that earns its keep in practice: an exact title match is brittle
      // because titles get edited between submission and decision, and journals reformat them. So
      // fall back to the distinctive WORDS — "STABLE" or "saddle" appears in one study and nowhere
      // else, which is stronger evidence than a title that's one comma different.
      || matchByDistinctiveWords(t)
      || null;
}
// Words too common to identify anything. Deliberately includes the vocabulary every orthopaedic
// title shares — "patients", "outcomes", "study" — because a match on those is no match at all.
const MATCH_STOPWORDS = new Set(("a an and are as at be by for from has have in into is it its of on or that the to with " +
  "study studies trial patients patient outcome outcomes clinical results analysis comparison versus vs " +
  "using based effect effects evaluation assessment review prospective retrospective randomized randomised " +
  "treatment surgical surgery repair reconstruction following after before during between among").split(/\s+/));
// The shorthand this team actually writes. An email saying "the MPFL saddle paper" should reach a
// study titled "medial patellofemoral ligament reconstruction", and no amount of word matching gets
// there without being told these are the same thing.
const MATCH_ACRONYMS = {
  mpfl: "medial patellofemoral ligament",
  tto: "tibial tubercle osteotomy",
  oca: "osteochondral allograft",
  aca: "anterior cruciate", acl: "anterior cruciate ligament",
  pcl: "posterior cruciate ligament", mcl: "medial collateral ligament",
  lcl: "lateral collateral ligament", plc: "posterolateral corner",
  ttpcl: "tibial tubercle posterior cruciate ligament",
  tttg: "tibial tubercle trochlear groove", sttg: "sagittal tibial tubercle trochlear groove",
  dfo: "distal femoral osteotomy", hto: "high tibial osteotomy",
  maci: "matrix autologous chondrocyte implantation",
  aci: "autologous chondrocyte implantation",
  bmac: "bone marrow aspirate concentrate", prp: "platelet rich plasma",
  oat: "osteochondral autograft transfer", rct: "rotator cuff",
  thaa: "total hip", tka: "total knee", uka: "unicompartmental knee",
  pros: "patient reported outcome", proms: "patient reported outcome measures"
};
// Crude, deliberately. A real stemmer would be a dependency and a source of surprises; what this
// needs is for "chondrocytes" and "chondrocyte" to be the same word, and for "reconstruction" to
// survive being written "reconstructions".
function stemWord(w) {
  return String(w || "")
    .replace(/(ies)$/, "y")
    .replace(/(sses|shes|ches|xes)$/, "")
    .replace(/([^s])s$/, "$1")
    .replace(/(ing|ed)$/, "")
    .replace(/(ation|ations)$/, "at");
}
function matchTokens(str) {
  const raw = String(str || "").toLowerCase().split(/[^a-z0-9]+/);
  const out = new Set();
  raw.forEach(w => {
    if (!w) return;
    // An acronym contributes the words it stands for, so either spelling matches the other.
    if (MATCH_ACRONYMS[w]) {
      MATCH_ACRONYMS[w].split(" ").forEach(x => { if (x.length >= 4 && !MATCH_STOPWORDS.has(x)) out.add(stemWord(x)); });
      out.add(w);
      return;
    }
    if (w.length >= 4 && !MATCH_STOPWORDS.has(w)) out.add(stemWord(w));
  });
  return [...out];
}
// Scores every study by the distinctive words it shares with the text, and returns a winner only if
// there is a clear one. Two rules do the work:
//
//   rarity — a word in ONE study's title is worth far more than one in thirty. This is what makes
//            "STABLE" decisive and "tibial" nearly worthless.
//   margin — the best study must be well clear of the runner-up. Where two studies are close, the
//            honest answer is "I don't know", because filing a decision against the wrong study is
//            worse than filing it against none.
function matchByDistinctiveWords(text) {
  const studies = STUDIES;
  if (studies.length < 2) return null;
  // Stemmed on both sides, or "chondrocytes" in the email would miss "chondrocyte" in the title.
  const haystack = " " + matchTokens(text).join(" ") + " ";
  // How many studies use each word, so rarity can be weighed.
  const docFreq = new Map();
  const perStudy = studies.map(s => {
    const toks = matchTokens((s.title || "") + " " + (s.manuscriptTitle || "") + " " + (s.nickname || ""));
    toks.forEach(w => docFreq.set(w, (docFreq.get(w) || 0) + 1));
    return { study: s, toks };
  });
  let best = null, second = 0;
  perStudy.forEach(({ study, toks }) => {
    let score = 0;
    const hits = [];
    toks.forEach(w => {
      if (haystack.indexOf(" " + w + " ") < 0) return;
      // Unique to one study: 3 points. Shared by a handful: proportionally less. Longer words are
      // worth slightly more, since a long word matching by chance is less likely.
      const rarity = 3 / (docFreq.get(w) || 1);
      score += rarity * (w.length >= 8 ? 1.4 : 1);
      hits.push(w);
    });
    if (!best || score > best.score) { second = best ? best.score : second; best = { study, score, hits }; }
    else if (score > second) second = score;
  });
  // Two distinct words, not one. A single long rare word clears the score threshold on its own —
  // "landmark" appearing anywhere was enough to claim a study — and one word is a coincidence
  // waiting to happen.
  if (!best || best.hits.length < 2 || best.score < 4) return null;
  if (second > 0 && best.score < second * 1.6) return null;  // too close to call
  // The words themselves go in the basis, so a wrong match is obvious rather than mysterious.
  const shown = best.hits.slice().sort((a, b) => (docFreq.get(a) - docFreq.get(b)) || b.length - a.length).slice(0, 4);
  return { study: best.study, basis: `wording — "${shown.join('", "')}"` };
}

// ---------- Transfer (cascade) offers — 11 Nov 2026 ----------
// "we are unable to accept your submission to Arthroscopy. However … we invite you to revise this
// paper for publication in Arthroscopy, Sports Medicine, and Rehabilitation (ASMAR)". That is not a
// major revision and not a plain rejection: it's a declined paper with an offer to move it to the
// journal's open-access sibling. Read as its own decision so the offer, our plan for it, and where
// the paper goes next are all on the study.
const CASCADE_JOURNALS = [
  { name: "ASMAR", re: /arthroscopy,? sports medicine,? (?:and|&) rehabilitation|\bASMAR\b/i },
  { name: "OJSM", re: /orthopa?edic journal of sports medicine|\bOJSM\b/i },
  { name: "JBJS Open Access", re: /JBJS Open Access|\bJBJS OA\b/i },
  { name: "JEO", re: /journal of experimental orthopa?edics|\bJEO\b/i },
  { name: "JAAOS Global", re: /JAAOS:? Global/i },
  { name: "JSES International", re: /JSES International/i },
  { name: "VJSM", re: /video journal of sports medicine|\bVJSM\b/i },
  { name: "Arthroscopy Techniques", re: /arthroscopy techniques/i }
];
// Journal names a forwarding note might use for "where it goes next". Whole-name match, any case;
// anything else is kept as written (title-cased).
const PLAN_JOURNALS = ["AJSM", "OJSM", "Arthroscopy", "ASMAR", "Cartilage", "JCJP", "JKS", "VJSM", "KSSTA",
  "Sports Health", "JBJS", "JSES", "JISAKOS", "JEO", "CORR", "JOR", "Knee", "JAAOS", "Orthopedics", "IJSPT"];
function readTransferOffer(body) {
  const t = String(body || "").replace(/\s+/g, " ");
  const declined = /\b(?:unable to accept|cannot accept|can not accept|not (?:able|in a position) to accept|decided not to accept|will not be able to accept|not be accepted|regret)/i;
  const m = declined.exec(t);
  if (!m) return null;
  const rest = t.slice(m.index, m.index + 1500);
  const offer = /\b(?:invite you to (?:revise|transfer|submit|resubmit)|(?:offer|option|opportunity) (?:for you )?to (?:transfer|submit|revise|resubmit)|transfer (?:your|the|this) (?:manuscript|paper|submission)|recommend(?:ed)? (?:it |your (?:manuscript|paper) )?for (?:transfer|publication in)|be (?:suitable|considered) for publication in|eligible for transfer)/i;
  const o = offer.exec(rest);
  if (!o) return null;
  const after = rest.slice(o.index, o.index + 300);
  const j = CASCADE_JOURNALS.find(c => c.re.test(after));
  if (!j) return null;
  const by = /\b(?:respond|reply|decide|let us know|accept (?:this|the) (?:offer|transfer|invitation))[^.]{0,60}?\b(?:by|before)\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})/i.exec(t);
  return { to: j.name, by: by ? parseLooseDate(by[1]) : "" };
}
// What the person forwarding wrote above the forwarded email — "FYI, I would probably go to
// Cartilage journal but please verify with Crawford". Empty when there's no note.
function coveringNote(text) {
  const t = String(text || "");
  const m = /^\s*(?:[-_ ]*(?:Forwarded message|Original Message|Begin forwarded message)\b.*|From:\s.+)$/im.exec(t);
  if (!m || m.index === 0) return "";
  // Stop at a sign-off: everything after "Best," / "Thanks," / "--" is a signature, not a note.
  // (23 Nov 2026: a forward whose only text was "Best, Thomas (TJ) Turinske and William Lee, Sports
  // Medicine Research Fellows … RushOrtho.com …" was saved to a study as the forwarder's note.)
  const lines = t.slice(0, m.index).split(/\r?\n/);
  const SIGNOFF = /^\s*(?:best regards|kind regards|warm regards|many thanks|thank you|best|regards|thanks|sincerely|cheers)\s*[,.!]?\s*/i;
  const cut = lines.findIndex(l => /^\s*(?:--+|_{3,})\s*$/.test(l) || /^\s*sent from my /i.test(l)
    // "Best," alone, or "Best, Thomas Turinske" — a sign-off and a name, not "Thanks, decline it".
    || (SIGNOFF.test(l) && /^(?:[A-Z][\w.'()-]*\s*){0,4}$/.test(l.replace(SIGNOFF, "").trim())));
  const kept = (cut >= 0 ? lines.slice(0, cut) : lines).join(" ");
  const note = kept.replace(/<https?:[^>]*>|https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
  // Too short to be anything, or only a greeting, is not a note.
  if (!/[a-z]{3,}.*\s.*[a-z]{2,}/i.test(note) || /^(?:fyi|see below|fw|fwd)[.!:]?$/i.test(note)) return "";
  return note.length >= 6 && note.length <= 1200 ? note : "";
}
// Our plan, from that note: where it goes next, and whether we take the transfer.
function readPlanFromNote(note, offeredTo) {
  if (!note) return null;
  let next = "";
  const g = /\b(?:go ?to|send (?:it )?to|submit (?:it )?to|resubmit (?:it )?to|move (?:it )?to|take (?:it )?to|try|target)\s+(?:the\s+)?([A-Za-z][A-Za-z&'-]*(?: [A-Za-z][A-Za-z&'-]*){0,4}?)(?=\s+journal\b|\s*[.,;!?]|\s+but\b|\s+and\b|\s+instead\b|\s*$)/i.exec(note);
  if (g) {
    const raw = g[1].trim();
    const known = PLAN_JOURNALS.find(k => k.toLowerCase() === raw.toLowerCase());
    const casc = CASCADE_JOURNALS.find(c => c.re.test(raw));
    // Title case, but "of", "and", "the" stay small: "Journal of Knee Surgery", not "Journal Of".
    next = known || (casc && casc.name) || raw.split(/\s+/).map((w, i) =>
      i > 0 && /^(?:of|and|the|in|for|on|&)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  let decision = "";
  if (/\b(?:decline|deny|turn (?:it )?down|pass on|not (?:take|accept|do) the (?:transfer|offer)|won'?t transfer|no to (?:the )?transfer)/i.test(note)) decision = "Decline transfer";
  else if (/\b(?:accept|take) the (?:transfer|offer)\b/i.test(note) || (next && offeredTo && next === offeredTo)) decision = "Accept transfer";
  else if (next && offeredTo && next !== offeredTo) decision = "Decline transfer";
  return (next || decision) ? { next, decision } : null;
}

// Whether recording an acceptance should carry the study to Accepted / In Press. Not from On Hold
// (someone parked it on purpose), and never backwards from Published.
function acceptedShouldMove(s) {
  return !!s && ["Accepted / In Press", "Published", "On Hold"].indexOf(s.phase || "") < 0;
}
// ---------- What is this email telling us? ----------
const DECISION_PATTERNS = [
  { re: /\b(?:major revision|revise and resubmit|major revisions? (?:are )?required)\b/i, decision: "Major revision" },
  { re: /\b(?:minor revision|minor revisions? (?:are )?required)\b/i,                     decision: "Minor revision" },
  // Conditional acceptance (ASMAR, MISHA 6-month paper, 4 Dec 2026): "acceptance will be based on
  // your completing satisfactory revisions". Not an acceptance yet; recorded as a minor revision.
  { re: /\b(?:acceptance (?:will be|is) (?:based on|contingent (?:up)?on|conditional (?:up)?on|subject to)[^.]{0,40}revisions?|accept(?:ed|ance)? (?:pending|subject to|conditional (?:up)?on) (?:minor |satisfactory )?revisions?)\b/i, decision: "Minor revision" },
  { re: /\b(?:we are pleased to (?:accept|inform)|has been accepted|accepted for publication)\b/i, decision: "Accepted" },
  { re: /\b(?:we regret|unable to accept|has been rejected|decline(?:d)? (?:to publish|your))\b/i,  decision: "Rejected" }
];
// A date in any of the shapes these emails actually use, returned as YYYY-MM-DD.
function parseLooseDate(str) {
  const s = String(str || "").trim();
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  m = /\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b/.exec(s);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) {
    return `${m[3]}-${String(MONTHS[m[2].slice(0, 3).toLowerCase()]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
  }
  m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) {
    return `${m[3]}-${String(MONTHS[m[1].slice(0, 3).toLowerCase()]).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`;
  }
  // US order assumed for the ambiguous numeric form — these are American journals and an American
  // IRB. Flagged as a guess so it never auto-applies.
  m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s);
  if (m) return `${m[3]}-${String(+m[1]).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`;
  return "";
}
// ---------- Turning a forwarded email into a note ----------
// Most study email isn't a journal decision. It's a coordinator's update, a quote, a scheduling
// note — information worth keeping that fits no field. Those used to produce nothing but a queue
// entry, and somebody retyped the useful sentence as a note by hand, which is the retyping this
// was supposed to end.
//
// So a matched email becomes a note. The hard part isn't the note, it's the trimming: forwarded
// mail carries a security banner, a signature, a confidentiality footer and the whole quoted
// thread, and a note made of that is worse than no note.
const NOISE_LINE = [
  /^\s*(MOR|Rush) Email Security/i,
  /^\s*This email (originated|alert was generated)/i,
  /^\s*(External Email|EXTERNAL SENDER)/i,
  /\bdo not click links or attachments\b/i,
  /\bwill never ask for user ID\b/i,
  /^\s*(Sent from my|Get Outlook for)/i,
  /^\s*(CONFIDENTIALITY|This (e-?mail|message) (and any|is intended))/i,
  /^\s*(From|To|Cc|Bcc|Date|Sent|Subject|Reply-To):/i,
  /^\s*[-_=]{3,}\s*$/,
  /^\s*>/                                      // the quoted thread underneath a reply
];
// A signature starts here and everything after it is noise.
const SIG_START = /^\s*(--\s*$|Thanks[,!]?\s*$|Thank you[,!]?\s*$|Best[,.]?\s*$|Best regards|Kind regards|Regards[,.]?\s*$|Sincerely)/i;
function cleanForwardedBody(raw) {
  const out = [];
  for (const line of String(raw || "").replace(/\r/g, "").split("\n")) {
    if (SIG_START.test(line)) break;
    if (NOISE_LINE.some(re => re.test(line))) continue;
    out.push(line);
  }
  // Collapse the blank runs left behind by all that removal.
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
// The note itself: the subject as a headline, then as much of the trimmed body as is useful.
// Capped, because a note nobody can read at a glance defeats the point of notes.
const NOTE_MAX = 700;
function noteFromEmail(subject, body) {
  const clean = cleanForwardedBody(body);
  if (!clean) return "";
  const head = String(subject || "").replace(/^\s*(FW|FWD|RE):\s*/i, "").trim();
  let text = clean.length > NOTE_MAX ? clean.slice(0, NOTE_MAX).replace(/\s+\S*$/, "") + "…" : clean;
  return (head ? head + "\n" : "") + text;
}

// ---------- Conference abstracts ----------
// A society's "Paper Presentation Information" email means the abstract was accepted, and whether
// it's a podium or a poster is in the wording. That is a submission record, not a note — filing it
// as prose was the tracker failing to understand something it plainly could.
// Societies that email about abstracts. Written out rather than derived from the SOCIETIES map
// above, because this block is shared verbatim with the edge function, which has no such map —
// deriving it would make the two copies behave differently while still reading identically, which
// is the one failure the parity test cannot catch. Keep this in step with SOCIETIES by hand.
const ABSTRACT_SOCIETIES = ["AAOS", "AANA", "AOSSM", "OREF", "IPSG", "ICRS", "ISHA", "ISAKOS",
  "ORS", "POSNA", "AMSSM", "ACSM", "ESSKA", "SOMOS", "AOA", "ASES", "AOFAS", "AAHKS", "SANOFF"];
// "AAOS 2027", "2027 AAOS", or a society named beside an Annual Meeting.
function conferenceFromText(text) {
  const t = String(text || "");
  for (const soc of ABSTRACT_SOCIETIES) {
    const re = new RegExp("\\b" + soc + "\\b[^.\\n]{0,24}?(20\\d\\d)|\\b(20\\d\\d)[^.\\n]{0,24}?\\b" + soc + "\\b", "i");
    const m = re.exec(t);
    if (m) return soc + " " + (m[1] || m[2]);
    if (new RegExp("\\b" + soc + "\\b[^.\\n]{0,30}annual meeting", "i").test(t)) return soc;
  }
  return "";
}
// What the society decided, and in what form. Order matters: "not been accepted" has to be read
// before "accepted", or a rejection becomes an acceptance — the single worst mistake available here.
function abstractOutcomeFromText(text) {
  const t = String(text || "");
  if (/\b(?:was not|has not been|regret|unable to) (?:accept|select)/i.test(t)) return { status: "Rejected", format: "" };
  const accepted = /\b(?:accepted for (?:presentation|publication)|has been accepted|pleased to (?:inform|accept)|been selected for)\b/i.test(t);
  if (!accepted) {
    // The other half of the story: "we have received your abstract" is a submission, which is
    // worth recording months before anyone hears back.
    if (/\b(?:abstract|submission)[^.\n]{0,60}\b(?:has been received|was received|successfully submitted|received your)\b/i.test(t)
        || /\b(?:thank you for (?:your )?submi|confirmation of (?:your )?submi)/i.test(t)) {
      return { status: "Submitted", format: "" };
    }
    return null;
  }
  // Societies use "paper presentation" to mean a podium talk, as distinct from a poster.
  const podium = /\b(?:podium|paper presentation|oral presentation|instructional course)\b/i.test(t);
  const poster = /\bposter\b/i.test(t);
  return { status: "Accepted", format: podium ? "Podium" : poster ? "Poster" : "" };
}
function readConferenceEmail(body, study) {
  const meeting = conferenceFromText(body);
  if (!meeting) return null;
  const outcome = abstractOutcomeFromText(body);
  if (!outcome) return null;
  const existing = (study.abstracts || []).find(a =>
    String(a.meeting || "").toLowerCase().replace(/\s+/g, " ").trim() === meeting.toLowerCase());
  const label = outcome.format ? `${outcome.status} — ${outcome.format}` : outcome.status;
  if (!existing) {
    // A submission the tracker didn't know about. Additive, so it files itself.
    return proposal("abstractSubmission", `Abstract — ${meeting}`, `${meeting}|${outcome.status}|${outcome.format}`,
      true, `the ${meeting} email says ${label.toLowerCase()}`);
  }
  if (existing.status === outcome.status && (existing.format || "") === outcome.format) return null;
  // Changing a status somebody already recorded is never automatic.
  return proposal("abstractSubmission", `Abstract — ${meeting}`, `${meeting}|${outcome.status}|${outcome.format}`,
    false, `the study says ${existing.status}${existing.format ? " — " + existing.format : ""}, the email says ${label.toLowerCase()}`);
}

// ---------- Grants ----------
// Funding correspondence follows its own arc — letter of intent, full application, decision — and
// none of it belongs in the manuscript fields. An award is the one that matters most and the one
// most often recorded late.
const GRANT_WORDS = /\b(?:grant|funding|award|foundation|letter of intent|LOI|proposal)\b/i;
function moneyFromText(text) {
  const m = /\$\s?([\d,]{3,12})(?:\.\d{2})?/.exec(String(text || ""));
  return m ? "$" + m[1].replace(/,$/, "") : "";
}
function readGrantEmail(body, study) {
  if (!GRANT_WORDS.test(body)) return null;
  const g = study.grant || {};
  const out = [];
  const declined = /\b(?:not (?:been )?(?:funded|selected|awarded)|regret[^.\n]{0,40}(?:fund|award|support)|unsuccessful)\b/i.test(body);
  const awarded = !declined && /\b(?:has been (?:funded|awarded)|pleased to (?:award|inform[^.\n]{0,40}award|fund)|your (?:grant|proposal|application) (?:has been )?(?:approved|funded|awarded)|notice of award)\b/i.test(body);
  const source = conferenceFromText(body) || (/(OREF|AOSSM|AANA|AAOS|NIH|NFL|DOD|ICRS|MTF|Arthritis Foundation)/i.exec(body) || [])[1] || "";
  if (awarded) {
    const amount = moneyFromText(body);
    const when = emailSentDate(body);
    // Each into an empty field only. Overwriting a recorded award is never automatic — the figure
    // in an email is often a headline that differs from the executed amount.
    if (source && !g.source) out.push(proposal("grantSource", "Awarded by", source, true, "named in the award email"));
    else if (source && g.source && g.source.toLowerCase() !== source.toLowerCase()) out.push(proposal("grantSource", "Awarded by", source, false, `the study says ${g.source}`));
    if (amount && !g.amount) out.push(proposal("grantAmount", "Amount awarded", amount, true, "stated in the award email"));
    else if (amount && g.amount && g.amount !== amount) out.push(proposal("grantAmount", "Amount awarded", amount, false, `the study says ${g.amount}`));
    if (when && !g.awardDate) out.push(proposal("grantAwardDate", "Date of award", when, true, "the date the award email was sent"));
  }
  // A submission, a letter of intent or a decline has nowhere structured to go — the grant fields
  // only describe money that arrived. Recorded as a note so the arc is on the study either way.
  if (!out.length) {
    const stage = declined ? "not funded"
      : /\bletter of intent\b|\bLOI\b/i.test(body) ? "letter of intent"
      : /\b(?:has been received|successfully submitted|thank you for (?:your )?submi)\b/i.test(body) ? "application submitted"
      : "";
    if (stage) {
      return [proposal("addNote", "Note on the study",
        `Grant — ${stage}${source ? " (" + source + ")" : ""}${moneyFromText(body) ? ", " + moneyFromText(body) : ""}`,
        true, "a grant update with no field to put it in")];
    }
  }
  return out.length ? out : null;
}

// A proposed change. `safe` decides whether it can apply itself: true only for additions that
// destroy nothing. Anything replacing an existing value is never safe, whatever the field.
function proposal(field, label, to, safe, why) {
  return { field, label, to, safe: !!safe, why: why || "" };
}
// A journal's "we have received your submission" note. Worth reading because it marks the start of
// a round, and because it's the one email that arrives when a paper moves to a NEW journal after a
// rejection — the moment the tracker is most likely to be out of date.
const SUBMISSION_PATTERNS = [
  /your submission[^.]{0,400}?has been received by\s+([A-Z][^.\n]{3,70})/i,
  /has been (?:successfully )?(?:received|submitted) (?:by|to)\s+([A-Z][^.\n]{3,70})/i
];
function readSubmissionConfirmation(body) {
  if (!/submission confirmation|has been received|successfully submitted/i.test(body)) return null;
  for (const re of SUBMISSION_PATTERNS) {
    const m = re.exec(body);
    if (m) {
      // Journals append their own subtitle — "Arthroscopy: The Journal of Arthroscopic and Related
      // Surgery" — and the short name is what anyone would type, so cut at the colon.
      const journal = m[1].split(/[:,]/)[0].replace(/\s+/g, " ").trim();
      if (journal.length >= 3) return { journal };
    }
  }
  return { journal: "" };
}
// "Your revised manuscript … has been successfully submitted", or a manuscript id ending .R1/.R2.
// Returns the round ("R1") when the id carries one.
function readRevisionReceipt(body) {
  const id = /\b[A-Z][A-Z0-9]{1,15}-\d{2,4}-\d{2,6}\.(R\d{1,2})\b/.exec(body);
  const words = /\brevised (?:manuscript|submission|paper|version)\b|\brevision (?:has been|was) (?:received|submitted)/i.test(body);
  if (!id && !words) return null;
  return { round: id ? id[1] : "" };
}
// The date the email itself was sent, used as the submission date. Read from the forwarded header
// block rather than from anywhere in the body, so a date mentioned in passing can't be mistaken
// for the day it was submitted.
function emailSentDate(body) {
  const m = /^\s*(?:Date|Sent):\s*(.+)$/im.exec(String(body || ""));
  return m ? parseLooseDate(m[1]) : "";
}
// ---------- Deadline extensions ----------
// Societies announce extensions BY EMAIL and routinely never update their website — Adam, 14 Oct
// 2026, the day ICRS moved its abstract deadline to 22 Oct while cartilage.org still said the
// 15th. So the email is the better source, and this reads it.
//
// An extension email is about a MEETING, not a study: it changes the shared deadline catalogue
// every lab sees. That makes it the one thing here that can touch another lab's view, so the
// direction of the change decides whether it applies itself (see below).
const EXTENSION_WORDS = /\b(?:extend(?:ed|ing|s|ion)?|new deadline|deadline has been (?:moved|changed|pushed)|additional time|more time to submit|now due|reopened)\b/i;
const DEADLINE_CONTEXT = /\b(?:abstract|submission|deadline|call for (?:abstracts|papers))\b/i;

// Which meeting is this about? Society acronym or the meeting's own name, whichever the email
// gives us. Deliberately strict: a wrong match moves the wrong deadline for everyone.
function matchMeetingFromText(text) {
  const hay = " " + String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const scored = [];
  (MEETINGS || []).forEach(m => {
    const soc = String(m.society || "").toLowerCase().trim();
    const name = String(m.name || "").toLowerCase();
    let score = 0;
    // The society acronym, as a whole word.
    if (soc && soc.length >= 3 && hay.indexOf(" " + soc.replace(/[^a-z0-9]+/g, " ") + " ") >= 0) score += 3;
    // Distinctive words from the meeting's own name.
    const words = name.split(/[^a-z0-9]+/).filter(w => w.length > 4 && !/annual|meeting|congress|submission|abstract/.test(w));
    words.forEach(w => { if (hay.indexOf(" " + w + " ") >= 0) score += 1; });
    if (score > 0) scored.push({ m, score });
  });
  scored.sort((a, b) => b.score - a.score);
  // A clear winner only: ties mean we don't actually know which meeting it is.
  if (!scored.length || scored[0].score < 3) return null;
  if (scored[1] && scored[1].score >= scored[0].score) return null;
  return scored[0].m;
}
// Returns { meetingId, meetingName, from, to, later } or null. Never decides whether to apply —
// that's the caller's call, because the app and the server act on it differently.
function readDeadlineExtension(text) {
  const body = String(text || "");
  if (!EXTENSION_WORDS.test(body) || !DEADLINE_CONTEXT.test(body)) return null;
  const m = matchMeetingFromText(body);
  if (!m) return null;

  // Prefer a date that sits near the extension language; fall back to any date in the mail.
  let newDate = "";
  const near = new RegExp(EXTENSION_WORDS.source +
    "[^.\\n]{0,80}?((?:[A-Za-z]{3,9}\\.?\\s+\\d{1,2},?\\s+\\d{4})|(?:\\d{1,2}\\s+[A-Za-z]{3,9}\\.?\\s+\\d{4})|(?:\\d{4}-\\d{2}-\\d{2})|(?:\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}))", "i");
  const hit = near.exec(body);
  if (hit) newDate = parseLooseDate(hit[1]) || "";
  if (!newDate) {
    const any = /((?:[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})|(?:\d{4}-\d{2}-\d{2})|(?:\d{1,2}\/\d{1,2}\/\d{2,4}))/.exec(body);
    if (any) newDate = parseLooseDate(any[1]) || "";
  }
  if (!newDate) return null;

  const from = m.deadline || "";
  return { meetingId: m.id, meetingKey: m.key || "", meetingName: [m.society, m.name].filter(Boolean).join(" — "),
           from, to: newDate, later: !from || newDate > from };
}

export function readEmail(text, subject) {
  const body = String(subject || "") + "\n" + String(text || "");
  const hit = matchStudyFromText(body);
  const changes = [];
  if (hit) {
    const s = hit.study;

    // A submission confirmation, read before decisions: "has been received by Arthroscopy" is not
    // a decision, and reading it as one would be a serious mistake.
    const sub = readSubmissionConfirmation(body);
    // A REVISED manuscript received is not a new submission. The journal is telling us the
    // revision is in and the paper is back under review — AJSM's ".R1" receipt for Saddle Point
    // MPFL, 26 Oct, was read as a first submission and only offered to overwrite the original
    // submitted date, so nothing happened. Adam: "how much more clear can it be than an email
    // from the journal saying they have our re-submission". So for a revision: the decision goes
    // back to Awaiting decision, a study in Revisions Required moves to Submitted, and a note
    // records the round and the date. All three apply on their own; the original submitted date
    // is never touched.
    const rev = sub && readRevisionReceipt(body);
    if (rev) {
      const when = emailSentDate(body);
      const pending = ["Major revision", "Minor revision", ""];
      if (pending.indexOf(s.decision || "") >= 0) changes.push(proposal("decision", "Journal decision", "Awaiting decision", true, "the journal has the revision"));
      if (s.phase === "Revisions Required") changes.push(proposal("phase", "Phase", "Submitted", true, "the revision is back with the journal"));
      if (sub.journal && !(s.journal || "").trim()) changes.push(proposal("journal", "Journal", sub.journal, true, "named in the confirmation"));
      const jn = (s.journal || sub.journal || "the journal").trim();
      changes.push(proposal("addNote", "Note on the study",
        `Revised manuscript${rev.round ? " (" + rev.round + ")" : ""} submitted to ${jn}${when ? " on " + when : ""}.`, true,
        "a record of the revision round"));
    } else if (sub) {
      const when = emailSentDate(body);
      const already = (s.journal || "").trim();
      const movedJournal = sub.journal && already && already.toLowerCase() !== sub.journal.toLowerCase();
      if (movedJournal) {
        // The paper has gone somewhere new. Filing the old round away and starting a fresh one is
        // exactly what the "File this away & submit elsewhere" button does by hand, so propose the
        // whole move as ONE decision rather than three fields that only make sense together.
        changes.push(proposal("newSubmission", `Submitted to ${sub.journal}`,
          sub.journal + (when ? " on " + when : ""), false,
          `the study says ${already}${s.decision ? " (" + s.decision + ")" : ""} — this files that round into Previous Submissions and starts a new one`));
      } else {
        if (sub.journal && !already) changes.push(proposal("journal", "Journal", sub.journal, true, "named in the confirmation"));
        if (when && !s.submittedDate) changes.push(proposal("submittedDate", "Submitted on", when, true, "the date the confirmation was sent"));
        else if (when && s.submittedDate !== when) changes.push(proposal("submittedDate", "Submitted on", when, false, `the email says ${when}, the study says ${s.submittedDate}`));
        // A confirmation means it's with the journal now, so "awaiting decision" is the truth —
        // but only when the study isn't already recording an outcome we'd be erasing.
        if (!s.decision) changes.push(proposal("decision", "Journal decision", "Awaiting decision", true, "it's just been submitted"));
      }
    }

    const conf = readConferenceEmail(body, s);
    if (conf) changes.push(conf);
    const grants = readGrantEmail(body, s);
    if (grants) grants.forEach(c => changes.push(c));

    // A transfer offer reads like a rejection AND a revision ("invite you to revise … in ASMAR"),
    // so it is checked first and, when found, the plain decision patterns stand down.
    const xfer = readTransferOffer(body);
    const note = coveringNote(text);
    const plan = readPlanFromNote(note, xfer ? xfer.to : "");
    const plainDec = DECISION_PATTERNS.find(p => p.re.test(body));
    if (xfer) {
      if (s.decision !== "Transfer offered") changes.push(proposal("decision", "Journal decision", "Transfer offered", false,
        `${(s.journal || "the journal").trim()} declined it and offered a transfer to ${xfer.to}`));
      if ((s.transferTo || "") !== xfer.to) changes.push(proposal("transferTo", "Transfer offered to", xfer.to, !s.transferTo, "named in the email"));
      if (xfer.by && !s.transferRespondBy) changes.push(proposal("transferRespondBy", "Answer the offer by", xfer.by, true, "stated in the email"));
      // Our plan. From the note on the forward when it says; otherwise "decline" is offered (Adam:
      // "our plan which is to deny"), unticked, for a person to confirm.
      const p = (plan && plan.decision) || "Decline transfer";
      if ((s.transferPlan || "") !== p) changes.push(proposal("transferPlan", "Our plan", p,
        !!(plan && plan.decision) && !s.transferPlan,
        plan && plan.decision ? "from the note on the forward" : "the usual answer to an open-access transfer"));
    }
    if (plan && plan.next && (xfer || (plainDec && plainDec.decision === "Rejected")) && (s.nextJournal || "") !== plan.next) {
      changes.push(proposal("nextJournal", "Next journal", plan.next, !s.nextJournal, "from the note on the forward"));
    }
    // The note itself is kept: "please verify with Crawford and his team" is part of the plan.
    if (note && (xfer || plan)) changes.push(proposal("addNote", "Note on the study", "Note on the forwarded decision: " + note, true, "what was written on the forward"));

    const dec = xfer ? null : plainDec;
    if (dec && s.decision !== dec.decision) {
      // Never safe. A decision drives which fields the manuscript section even shows, and a parser
      // that reads "we regret we cannot offer minor revisions" backwards would be expensive.
      const pr = proposal("decision", "Journal decision", dec.decision, false,
        "the email reads like a " + dec.decision.toLowerCase());
      // One approval records the acceptance AND moves the study (William Lee, 4 Dec 2026).
      if (dec.decision === "Accepted" && acceptedShouldMove(s)) pr.alsoPhase = "Accepted / In Press";
      changes.push(pr);
    }
    const dueM = /\b(?:revisions?|revised manuscript|response)[^.\n]{0,40}?\b(?:due|by|no later than|within)\b[^.\n]{0,30}?([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})/i.exec(body);
    if (dueM) {
      const d = parseLooseDate(dueM[1]);
      // Safe only into an empty field: filling a blank adds information, overwriting a date
      // somebody typed destroys it.
      if (d && !s.revisionsDeadline) changes.push(proposal("revisionsDeadline", "Revisions due", d, true, "stated in the email"));
      else if (d && s.revisionsDeadline !== d) changes.push(proposal("revisionsDeadline", "Revisions due", d, false, "the email says " + d + ", the study says " + s.revisionsDeadline));
    }
    const expM = /\b(?:expir\w+|continuing review|approval period ends?)\b[^.\n]{0,40}?([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})/i.exec(body);
    if (expM) {
      const d = parseLooseDate(expM[1]);
      if (d && !s.irbExpiry) changes.push(proposal("irbExpiry", "IRB expiry", d, true, "stated in the email"));
      else if (d && s.irbExpiry !== d) changes.push(proposal("irbExpiry", "IRB expiry", d, false, "the email says " + d + ", the study says " + s.irbExpiry));
    }
  }
  // The note is a fallback, not a default. When the email says something the tracker understands —
  // a decision, a submission, a conference outcome — that structured record IS the update, and a
  // note repeating it in prose is noise on the study.
  if (hit && !changes.length) {
    const note = noteFromEmail(subject, text);
    if (note) changes.push(proposal("addNote", "Note on the study", note, true,
      "nothing in it maps to a field, so it's kept as a note"));
  }
  // A deadline extension is independent of any study — it can arrive in mail that matches no
  // study at all, so it's read separately and returned alongside.
  const extension = readDeadlineExtension(String(subject || "") + "\n" + String(text || ""));
  return { study: hit ? hit.study : null, basis: hit ? hit.basis : "", changes, extension };
}

// ---------- Meeting transcripts ----------
// A transcript is a different shape of problem from an email. An email is one message about one
// study; a weekly research meeting walks through a dozen, so the job is to cut the transcript into
// the part that belongs to each study and read each part on its own.
//
// It is also far less reliable evidence. A journal writes "we require major revision"; a person
// says "yeah I think they want revisions, or was that the other one". So NOTHING from a transcript
// applies itself, even changes that would be safe from an email — every proposal waits for a human
// who was in the room. See TRANSCRIPT_NEVER_AUTO_APPLIES below.

// Timestamps and speaker labels carry no meaning for us and confuse the date parser — a VTT
// timestamp looks enough like a date to be worth removing before anything else runs.
function cleanTranscript(raw) {
  return String(raw || "")
    .replace(/^WEBVTT.*$/gim, "")
    .replace(/^\d+$/gm, "")                                        // VTT cue numbers
    .replace(/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->.*$/gm, "")         // VTT / SRT time ranges
    .replace(/^\[?\d{1,2}:\d{2}(:\d{2})?\]?\s*/gm, "")             // [00:12] line prefixes
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const TRANSCRIPT_NEVER_AUTO_APPLIES = true;
// How many lines after a mention still count as being about that study. Three is a guess, but a
// deliberate one: people say the name and then discuss it for a sentence or two, and reaching
// further starts pulling in the next study on the agenda.
const TRANSCRIPT_CONTEXT_LINES = 3;
// Every study the transcript talks about, with just the lines that talk about it.
//
// Deliberately only matches identifiers and names — it does not try to work out which study an
// unattributed "it" refers to. A segment we can't attribute confidently is better dropped than
// guessed, because a change filed against the wrong study is worse than one nobody filed.
function transcriptSegments(text) {
  const lines = String(text || "").split(/\n/);
  const byStudy = new Map();
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const hit = matchStudyFromText(line);
    if (!hit) return;
    // Stop at the next line that names a DIFFERENT study. Without this the window runs on past
    // "next up, the cartilage study" and hands that study's dates to this one — which is the exact
    // failure that makes an automatic update worse than no update.
    const chunkLines = [lines[i]];
    for (let j = i + 1; j <= i + TRANSCRIPT_CONTEXT_LINES && j < lines.length; j++) {
      const next = matchStudyFromText(lines[j]);
      if (next && next.study.id !== hit.study.id) break;
      chunkLines.push(lines[j]);
    }
    const chunk = chunkLines.join("\n");
    const prev = byStudy.get(hit.study.id);
    if (prev) { prev.text += "\n" + chunk; }
    else byStudy.set(hit.study.id, { study: hit.study, basis: hit.basis, text: chunk });
  });
  return [...byStudy.values()];
}
function readTranscript(text) {
  return transcriptSegments(text).map(seg => {
    const read = readEmail(seg.text, "");
    return {
      study: seg.study,
      basis: seg.basis + " (mentioned in the transcript)",
      text: seg.text,
      // Safety stripped off every proposal: spoken words are not a journal's decision letter.
      changes: read.changes.map(c => Object.assign({}, c, {
        safe: TRANSCRIPT_NEVER_AUTO_APPLIES ? false : c.safe,
        why: c.why + " — heard in the meeting, so worth checking"
      }))
    };
  });
}
// One suggestion per study the meeting discussed. Studies it mentioned but said nothing actionable
// about are skipped: a queue item with no proposal in it is just something else to dismiss.
function ingestTranscript(raw, label) {
  const cleaned = cleanTranscript(raw);
  const clean = stripPHI(cleaned);
  const segments = readTranscript(clean.text);
  const now = new Date().toISOString();
  const mine = currentUser ? profileFor(currentUser.id) : null;
  const made = [];
  segments.forEach(seg => {
    if (!seg.changes.length) return;
    const g = {
      id: uid(),
      createdAt: now,
      source: "transcript",
      from: "",
      forwardedBy: mine ? mine.id : "",
      forwardedByName: mine ? mine.name : "",
      unverified: false,
      subject: (label || "Meeting transcript") + " — " + (seg.study.nickname || seg.study.title),
      text: seg.text.slice(0, 20000),
      redacted: clean.redacted,
      redactedKinds: clean.kinds,
      studyId: seg.study.id,
      basis: seg.basis,
      changes: seg.changes,
      applied: [],
      status: "pending"
    };
    upsertSuggestion(g);
    made.push(g);
  });
  return { made, mentioned: transcriptSegments(clean.text).length, redacted: clean.redacted };
}

// Writes one proposed change onto its study. Returns a description of what it did, for the record.
// `env` supplies the two things that differ between the app and the server — how an id is minted
// and what today is — so the rule itself can live in the shared block and never drift.
export function applyChangeTo(s, c, env) {
  const newId = env.uid;
  const todayStr = env.today;
  // An abstract submission: update the entry for that meeting if there is one, otherwise add it.
  // Matched on the meeting name, since that is what identifies a submission.
  if (c.field === "abstractSubmission") {
    const [meeting, status, format] = String(c.to || "").split("|");
    if (!Array.isArray(s.abstracts)) s.abstracts = [];
    const key = (v) => String(v || "").toLowerCase().replace(/\s+/g, " ").trim();
    const existing = s.abstracts.find(a => key(a.meeting) === key(meeting));
    const before = existing ? (existing.status + (existing.format ? " — " + existing.format : "")) : "";
    if (existing) { existing.status = status; if (format) existing.format = format; }
    else s.abstracts.push({ id: newId(), meeting, date: todayStr(), status, format: format || "" });
    return { field: c.field, label: c.label, from: before, to: status + (format ? " — " + format : "") };
  }
  // Grant fields live on a nested object, and recording one implies the study has a grant at all.
  if (c.field.startsWith("grant")) {
    if (!s.grant || typeof s.grant !== "object") s.grant = {};
    const key = c.field.slice(5, 6).toLowerCase() + c.field.slice(6);
    const was = s.grant[key] || "";
    s.grant[key] = c.to;
    s.grant.enabled = true;
    return { field: c.field, label: c.label, from: was, to: c.to };
  }
  // A note is appended, never assigned — a study's notes are a log, and overwriting one would lose
  // whatever somebody wrote there before.
  if (c.field === "addNote") {
    if (!Array.isArray(s.noteEntries)) s.noteEntries = [];
    s.noteEntries.push({ id: newId(), text: c.to, date: todayStr(), archivedOn: "" });
    return { field: c.field, label: c.label, from: "", to: "added to Notes" };
  }
  // Moving to a new journal isn't one field — it's the same bookkeeping the "File this away &
  // submit elsewhere" button does: the finished round goes into Previous Submissions, untouched,
  // and the live fields start again. Nothing is discarded.
  if (c.field === "newSubmission") {
    const parts = String(c.to || "").split(" on ");
    const journal = parts[0] || "";
    const when = parts[1] || "";
    const was = s.journal || "";
    if (was || s.submittedDate || s.decision) {
      if (!Array.isArray(s.priorSubmissions)) s.priorSubmissions = [];
      s.priorSubmissions.push({
        id: newId(), journal: was, submittedDate: s.submittedDate || "",
        trackingId: s.journalTrackingId || "", decision: s.decision || "", decisionDate: s.decisionDate || "",
        transferTo: s.transferTo || "", transferPlan: s.transferPlan || ""
      });
    }
    s.journal = journal;
    s.submittedDate = when;
    s.journalTrackingId = "";
    s.decision = "Awaiting decision";
    s.decisionDate = "";
    s.revisionsReceivedDate = "";
    s.revisionsDeadline = "";
    s.transferTo = ""; s.transferPlan = ""; s.transferRespondBy = "";
    if (s.nextJournal && s.nextJournal.toLowerCase() === journal.toLowerCase()) s.nextJournal = "";
    return { field: c.field, label: c.label, from: was ? was + " round filed away" : "", to: journal };
  }
  const before = s[c.field];
  s[c.field] = c.to;
  // A decision recorded by hand offers a matching phase move; one arriving by email must not, or
  // an email could silently reshape a study. The offer still appears next time someone opens the
  // manuscript section and changes it themselves.
  if (c.field === "decision" && c.to && c.to !== "Awaiting decision" && !s.decisionDate) s.decisionDate = todayStr();
  // ...except an approved acceptance, which carries its status move with it (see readEmail).
  if (c.field === "decision" && c.to === "Accepted" && c.alsoPhase && acceptedShouldMove(s)) {
    const was = s.phase || "";
    s.phase = c.alsoPhase;
    return { field: c.field, label: c.label, from: before || "", to: c.to + " · status " + c.alsoPhase + (was ? " (was " + was + ")" : ""), phaseFrom: was };
  }
  return { field: c.field, label: c.label, from: before || "", to: c.to };
}
