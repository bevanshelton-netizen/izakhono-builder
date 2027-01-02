(() => {
  const labels = {
    overview: "Family overview", assets: "Asset and entity register",
    continuity: "Family continuity graph", legacy: "Family legacy",
    governance: "Family governance", security: "FORTRESS security",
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

  const filters = Array.from(document.querySelectorAll("[data-graph-filter]"));
  const nodes = Array.from(document.querySelectorAll("[data-graph-node]"));
  const detail = document.getElementById("graph-detail");
  filters.forEach((filter) => filter.addEventListener("click", () => {
    const category = filter.dataset.graphFilter;
    filters.forEach((item) => {
      const selected = item === filter;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });
    nodes.forEach((node) => {
      node.hidden = category !== "all" && node.dataset.graphNode !== category;
      node.classList.remove("selected");
    });
    if (detail) detail.innerHTML = "<small>FILTER: " + (category === "all" ? "ALL CONNECTIONS" : category.toUpperCase()) + "</small><b>Select a fictional node</b><p>Choose a visible category to inspect its illustrative relationships and review boundary.</p>";
  }));
  nodes.forEach((node) => node.addEventListener("click", () => {
    nodes.forEach((item) => item.classList.toggle("selected", item === node));
    if (!detail) return;
    const small = document.createElement("small");
    small.textContent = "FICTIONAL RELATIONSHIP / " + node.dataset.graphNode.toUpperCase();
    const heading = document.createElement("b");
    heading.textContent = node.dataset.nodeTitle;
    const paragraph = document.createElement("p");
    paragraph.textContent = node.dataset.nodeDetail;
    detail.replaceChildren(small, heading, paragraph);
  }));
  const dependencyToggle = document.getElementById("dependency-toggle");
  const dependencyNote = document.getElementById("dependency-note");
  if (dependencyToggle && dependencyNote) dependencyToggle.addEventListener("click", () => {
    const enabled = dependencyToggle.getAttribute("aria-pressed") !== "true";
    dependencyToggle.setAttribute("aria-pressed", String(enabled));
    dependencyToggle.classList.toggle("active", enabled);
    dependencyNote.hidden = !enabled;
    dependencyToggle.textContent = enabled ? "Hide dependencies" : "Show dependencies";
  });

  const runButton = document.getElementById("rehearsal-run");
  const result = document.getElementById("rehearsal-result");
  const actions = document.getElementById("rehearsal-actions");
  if (runButton && result && actions) runButton.addEventListener("click", () => {
    result.textContent = "Sample rehearsal complete. Three illustrative findings require human review; no authority or appointment has been changed.";
    const rows = [
      ["1", "Deputy not recorded for a critical responsibility"],
      ["2", "Knowledge handover records incomplete"],
      ["1", "Delegation evidence requires review"],
    ];
    actions.replaceChildren(...rows.map(([number, text]) => {
      const item = document.createElement("span");
      const count = document.createElement("b");
      count.textContent = number;
      item.append(count, document.createTextNode(" " + text));
      return item;
    }));
    runButton.textContent = "Run sample rehearsal again →";
  });

  // The enquiry form is intentionally disabled in the public demonstration.
  // Do not attach a submit handler or enable it until the privacy release gates pass.
})();
