import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, css] = await Promise.all([
  readFile(new URL("../../../public/dynasty/index.html", import.meta.url), "utf8"),
  readFile(new URL("../../../public/dynasty/app.js", import.meta.url), "utf8"),
  readFile(new URL("../../../public/dynasty/styles.css", import.meta.url), "utf8"),
]);

test("public demo clearly identifies fictional data and is not a live customer vault", () => {
  assert.match(html, /FOUNDING DEMONSTRATION/);
  assert.match(html, /fictional sample information/);
  assert.match(html, /No customer records connected/);
  assert.match(html, /SYNTHETIC DATA/);
});

test("Continuity Graph provides accessible filters and selectable synthetic nodes", () => {
  assert.match(html, /aria-label="Filter continuity graph"/);
  assert.match(html, /data-graph-filter="people"/);
  assert.match(html, /data-graph-filter="entities"/);
  assert.match(html, /data-graph-filter="knowledge"/);
  assert.match(html, /data-graph-filter="decisions"/);
  assert.match(html, /data-graph-node="people"/);
  assert.match(html, /id="graph-detail"/);
  assert.match(app, /aria-pressed/);
  assert.match(app, /data-node-detail/);
  assert.match(app, /replaceChildren/);
});

test("dependency view is explicitly illustrative and toggleable", () => {
  assert.match(html, /id="dependency-toggle"/);
  assert.match(html, /id="dependency-note"/);
  assert.match(html, /No real family relationships are represented/);
  assert.match(app, /dependencyToggle\.addEventListener/);
});

test("Stewardship Rehearsal creates a human-review action register without changing authority", () => {
  assert.match(html, /id="rehearsal-run"/);
  assert.match(html, /id="rehearsal-result"/);
  assert.match(html, /not a prediction or automated succession decision/);
  assert.match(app, /human review/);
  assert.match(app, /No authority or appointment has been changed/);
});

test("private briefing remains disabled and collects no public enquiry", () => {
  assert.match(html, /Briefing requests are not yet enabled/);
  assert.match(html, /<fieldset class="form-fields" disabled>/);
  assert.match(html, /type="button" disabled>Briefing requests opening soon/);
  assert.match(app, /intentionally disabled in the public demonstration/);
  assert.doesNotMatch(app, /fetch\(["']\/api\/public\/dynasty-interest/);
});

test("interactive controls have responsive and reduced-motion styling", () => {
  assert.match(css, /\.graph-filter/);
  assert.match(css, /\.graph-node:focus-visible/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /@media\(max-width:680px\)/);
});
