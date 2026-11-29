(() => {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(() => {});
  });
  let installPrompt = null;
  const button = () => document.querySelector("#installApp");
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    if (button()) button().hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    if (button()) { button().hidden = true; button().textContent = "Installed"; }
  });
  document.addEventListener("click", async event => {
    if (!(event.target instanceof Element) || !event.target.closest("#installApp")) return;
    if (!installPrompt) {
      alert("On Android Chrome: open the browser menu and choose Install app or Add to Home screen. On iPhone/iPad: open Share and choose Add to Home Screen.");
      return;
    }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    if (button()) button().hidden = true;
  });
})();
