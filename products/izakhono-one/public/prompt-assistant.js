const byId = (id) => document.getElementById(id);
const value = (id) => byId(id).value.trim();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const nl = String.fromCharCode(10);

function reviewBrief() {
  const objective = value("objective");
  const missing = [];
  if (!objective) missing.push("State the main objective.");
  if (!value("deliverables")) missing.push("Name the expected deliverables.");
  if (!value("audience")) missing.push("Identify who will use or benefit from the result.");
  if (!value("acceptance")) missing.push("Add observable acceptance criteria or tests.");
  const all = [objective, value("context"), value("constraints"), value("dependencies")].join(" ").toLowerCase();
  const conflicts = [];
  if (/public|publish|launch/.test(all) && /private|confidential|internal only/.test(all)) conflicts.push("The brief may mix public release with private handling. Clarify what may be public.");
  if (/no approval|without approval|automatic/.test(all) && /owner approval|human approval|sign.off/.test(all)) conflicts.push("Approval expectations may conflict. State which actions require explicit approval.");
  if (/zero budget|no budget|free only/.test(all) && /paid ads|paid service|subscription|purchase/.test(all)) conflicts.push("A zero-cost constraint may conflict with paid services or advertising.");
  return { missing, conflicts, ready: missing.length === 0 && conflicts.length === 0 };
}

function makePrompt() {
  if (!value("objective")) { byId("objective").focus(); return; }
  const review = reviewBrief();
  const section = (heading, field) => value(field) ? heading + nl + value(field) : "";
  const parts = [
    "IZAKHONO WORK INSTRUCTION",
    "Project / workstream: " + value("project"),
    "OBJECTIVE" + nl + value("objective"),
    section("INTENDED USERS / AUDIENCE", "audience"),
    section("REQUIRED DELIVERABLES", "deliverables"),
    section("BACKGROUND AND EXISTING CONTEXT", "context"),
    section("CONSTRAINTS AND NON-NEGOTIABLES", "constraints"),
    section("ACCEPTANCE CRITERIA / DEFINITION OF DONE", "acceptance"),
    section("DEPENDENCIES, APPROVALS AND RISKS", "dependencies"),
    "EXECUTION METHOD" + nl + [
      "1. Inspect existing IZAKHONO-owned capabilities and reusable assets first.",
      "2. Identify assumptions, missing facts, dependencies and risks; do not invent facts.",
      "3. Prepare a sequenced plan with outputs and verification evidence.",
      "4. Execute only tasks within granted authority.",
      "5. Test deliverables against acceptance criteria and report evidence and gaps."
    ].join(nl),
    "MANDATORY SAFEGUARDS" + nl + "Do not expose secrets or private data. Do not incur costs, send external communications, publish, deploy to production, change DNS, alter payments, or perform destructive actions without required explicit authorization. Do not describe work as complete or live without independent verification.",
    "QUALITY REVIEW" + nl + "List tests performed, results, evidence, remaining risks and decisions required."
  ].filter(Boolean);
  if (review.missing.length || review.conflicts.length) parts.push("OPEN ITEMS — RESOLVE BEFORE EXECUTION" + nl + [...review.missing, ...review.conflicts].map((item) => "- " + item).join(nl));
  byId("output").value = parts.join(nl + nl);
  byId("copy").disabled = false;
  const notes = [];
  if (review.missing.length) notes.push('<p class="warn"><strong>Needs more detail</strong></p><ul>' + review.missing.map((item) => "<li>" + esc(item) + "</li>").join("") + "</ul>");
  if (review.conflicts.length) notes.push('<p class="warn"><strong>Possible conflicts</strong></p><ul>' + review.conflicts.map((item) => "<li>" + esc(item) + "</li>").join("") + "</ul>");
  if (review.ready) notes.push('<p class="good"><strong>Structure check passed.</strong> Core fields are present and no obvious conflict was detected. This is not factual, legal or technical verification.</p>');
  else notes.push("<p>Gaps are included in the prompt so they are not silently assumed.</p>");
  byId("review").innerHTML = notes.join("");
  byId("copy-status").textContent = "Prompt prepared locally. Nothing has been submitted or executed.";
}

byId("prompt-form").addEventListener("submit", (event) => { event.preventDefault(); makePrompt(); });
byId("reset").addEventListener("click", () => {
  byId("output").value = "";
  byId("review").innerHTML = "<p>Draft cleared. Nothing was saved.</p>";
  byId("copy").disabled = true;
  byId("copy-status").textContent = "";
});
byId("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(value("output"));
    byId("copy-status").textContent = "Copied to clipboard.";
  } catch {
    byId("output").focus();
    byId("output").select();
    byId("copy-status").textContent = "Clipboard unavailable. Select and copy manually.";
  }
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  byId("voice").addEventListener("click", () => {
    const recognition = new SpeechRecognition();
    recognition.lang = "en-ZA";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    byId("voice-status").textContent = "Listening…";
    recognition.onresult = (event) => {
      const field = byId("objective");
      field.value = (field.value ? field.value + " " : "") + event.results[0][0].transcript;
      byId("voice-status").textContent = "Speech added. Review it before structuring.";
    };
    recognition.onerror = () => { byId("voice-status").textContent = "Voice input unavailable. Continue typing."; };
    try { recognition.start(); }
    catch { byId("voice-status").textContent = "Voice capture could not start."; }
  });
} else {
  byId("voice").disabled = true;
  byId("voice-status").textContent = "Voice dictation is not supported here. Type your brief instead.";
}