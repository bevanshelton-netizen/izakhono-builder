import test from "node:test";
import assert from "node:assert/strict";
import { renderLearnerAccessEmail } from "./learner-access-email.mjs";

test("renders both text and HTML with one-time code and HTTPS activation link", () => {
  const message = renderLearnerAccessEmail({
    courseName: "RE5 Complete Preparation",
    activationCode: "123456789012",
    expiresAt: "2026-12-10T10:15:00.000Z",
    activationUrl: "https://learn.example.org/activate",
  });
  assert.match(message.subject, /learning access is ready/);
  assert.match(message.text, /123456789012/);
  assert.match(message.text, /https:\/\/learn\.example\.org\/activate/);
  assert.match(message.html, /123456789012/);
  assert.match(message.html, /href="https:\/\/learn\.example\.org\/activate"/);
});

test("escapes untrusted course names in HTML", () => {
  const message = renderLearnerAccessEmail({
    courseName: '<img src=x onerror="alert(1)">',
    activationCode: "123456789012",
    expiresAt: "2026-12-10T10:15:00.000Z",
    activationUrl: "https://learn.example.org/activate",
  });
  assert.doesNotMatch(message.html, /<img src=x/);
  assert.match(message.html, /&lt;img/);
});

test("rejects non-HTTPS activation destinations", () => {
  assert.throws(() => renderLearnerAccessEmail({
    courseName: "RE5",
    activationCode: "123456789012",
    expiresAt: "2026-12-10T10:15:00.000Z",
    activationUrl: "http://learn.example.org/activate",
  }), /HTTPS/);
});
