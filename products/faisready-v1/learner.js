const API = "/api/learner";
const statusNode = document.querySelector("#learner-status");
const authSection = document.querySelector("#learner-auth");
const dashboard = document.querySelector("#learner-dashboard");
const identityNode = document.querySelector("#learner-identity");
const coursesNode = document.querySelector("#learner-courses");

function status(message) {
  statusNode.textContent = message;
}
async function request(path, options = {}) {
  const response = await fetch(API + path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) throw new Error(data?.error || "The request could not be completed.");
  return data;
}
function showSignedOut() {
  authSection.hidden = false;
  dashboard.hidden = true;
}
function showSignedIn(data) {
  authSection.hidden = true;
  dashboard.hidden = false;
  identityNode.textContent = "Signed in as " + data.learner.email;
  coursesNode.replaceChildren();
  if (!data.courses.length) {
    const item = document.createElement("li");
    item.textContent = "No active courses yet. Activate the code from your payment email.";
    coursesNode.append(item);
    return;
  }
  for (const course of data.courses) {
    const item = document.createElement("li");
    const heading = document.createElement("span");
    heading.textContent = course.course_name + " ";
    const link = document.createElement("a");
    link.href = API + "/courses/" + encodeURIComponent(course.course_id) + "/content";
    link.textContent = "Download course materials";
    link.addEventListener("click", async event => {
      event.preventDefault();
      try {
        const response = await fetch(link.href, { credentials: "same-origin" });
        if (!response.ok) throw new Error("Course material is not available.");
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = course.course_id + "-course-material";
        anchor.click();
        URL.revokeObjectURL(objectUrl);
      } catch (error) {
        status(error.message);
      }
    });
    item.append(heading, link);
    coursesNode.append(item);
  }
}
async function loadLearner() {
  try {
    const data = await request("/me");
    showSignedIn(data);
    status("Your learner account is ready.");
  } catch (error) {
    showSignedOut();
    status(error.message === "Learner sign-in required" ? "Sign in or create your learner account." : error.message);
  }
}

document.querySelector("#learner-signup").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  status("Creating your learner account…");
  try {
    await request("/signup", { method: "POST", body: JSON.stringify({
      email: form.get("email"), password: form.get("password"),
    }) });
    event.currentTarget.reset();
    await loadLearner();
  } catch (error) { status(error.message); }
});

document.querySelector("#learner-signin").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  status("Signing in…");
  try {
    await request("/signin", { method: "POST", body: JSON.stringify({
      email: form.get("email"), password: form.get("password"),
    }) });
    event.currentTarget.reset();
    await loadLearner();
  } catch (error) { status(error.message); }
});

document.querySelector("#learner-activate").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  status("Verifying your activation code…");
  try {
    const result = await request("/activate", { method: "POST", body: JSON.stringify({
      activationCode: form.get("activationCode"),
    }) });
    event.currentTarget.reset();
    status(result.activated ? "Course activated successfully." : "The code is invalid or expired.");
    await loadLearner();
  } catch (error) { status(error.message); }
});

document.querySelector("#learner-signout").addEventListener("click", async () => {
  try {
    await request("/signout", { method: "POST", body: "{}" });
    showSignedOut();
    status("You have signed out.");
  } catch (error) {
    status(error.message);
  }
});

loadLearner();
