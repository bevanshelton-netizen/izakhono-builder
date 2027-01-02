(() => {
  const labels = {
    overview: "Family overview",
    assets: "Asset and entity register",
    continuity: "Family continuity graph",
    legacy: "Family legacy",
    governance: "Family governance",
    security: "FORTRESS security",
  };
  const buttons = Array.from(document.querySelectorAll("[data-tab]"));
  const panels = Array.from(document.querySelectorAll(".tab-panel"));
  function selectTab(name) {
    buttons.forEach((button) => button.classList.toggle("active", button.dataset.tab === name));
    panels.forEach((panel) => panel.classList.toggle("active", panel.id === "panel-" + name));
    const title = document.getElementById("panel-title");
    if (title) title.textContent = labels[name] || labels.overview;
  }
  buttons.forEach((button) => button.addEventListener("click", () => selectTab(button.dataset.tab)));

  const form = document.getElementById("interest-form");
  const status = document.getElementById("form-status");
  if (!form || !status) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.classList.remove("error");
    status.textContent = "Submitting your request securely…";
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const values = Object.fromEntries(new FormData(form).entries());
    values.consent = form.elements.consent.checked;
    try {
      const response = await fetch("/api/public/dynasty-interest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
        credentials: "same-origin",
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to submit your request.");
      form.reset();
      status.textContent = "Thank you. Your private briefing request has been received. Reference: " + data.reference;
    } catch (error) {
      status.classList.add("error");
      status.textContent = error instanceof Error ? error.message : "Unable to submit your request. Please try again later.";
    } finally {
      button.disabled = false;
    }
  });
})();
