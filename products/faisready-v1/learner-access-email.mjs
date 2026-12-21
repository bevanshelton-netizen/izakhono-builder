function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function renderLearnerAccessEmail({ courseName, activationCode, expiresAt, activationUrl }) {
  if (typeof courseName !== "string" || !courseName.trim()) throw new Error("Course name is required");
  if (typeof activationCode !== "string" || !/^\d{12}$/.test(activationCode)) {
    throw new Error("A valid one-time activation code is required");
  }
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime())) throw new Error("A valid activation expiry is required");
  const url = new URL(activationUrl);
  if (url.protocol !== "https:") throw new Error("Learner activation URL must use HTTPS");

  const safeCourse = escapeHtml(courseName.trim());
  const safeUrl = escapeHtml(url.toString());
  const expiryText = expiry.toISOString();

  return {
    subject: "Your FAISReady learning access is ready",
    text: [
      "Your FAISReady learning access",
      "",
      `Course: ${courseName.trim()}`,
      `One-time activation code: ${activationCode}`,
      `Activate your learner account: ${url.toString()}`,
      `This code expires at: ${expiryText}`,
      "",
      "If you did not make this purchase, contact FAISReady support.",
      "This code can be used once and must not be shared.",
    ].join("\n"),
    html: [
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"></head><body>",
      "<main style=\"font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#172033\">",
      "<h1 style=\"color:#9b762b\">Your FAISReady learning access is ready</h1>",
      `<p>Course: <strong>${safeCourse}</strong></p>`,
      "<p>Use this one-time activation code to activate your learner account:</p>",
      `<p style=\"font-size:28px;font-weight:700;letter-spacing:4px\">${activationCode}</p>`,
      `<p><a href="${safeUrl}">Activate your learner account</a></p>`,
      `<p>This code expires at <strong>${escapeHtml(expiryText)} UTC</strong> and can be used once.</p>`,
      "<p>If you did not make this purchase, contact FAISReady support. Do not share this code.</p>",
      "</main></body></html>",
    ].join(""),
  };
}
