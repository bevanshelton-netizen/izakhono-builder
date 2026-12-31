const menuButton = document.querySelector("#menu-toggle");
const nav = document.querySelector("#main-nav");
const toast = document.querySelector("#toast");
let toastTimer;

menuButton?.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(open));
});

nav?.querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
  nav.classList.remove("open");
  menuButton?.setAttribute("aria-expanded", "false");
}));

function showNotice(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4200);
}

document.querySelector("#portal-button")?.addEventListener("click", () => {
  showNotice("Student sign-in is not connected in this private preview. No credentials have been requested or collected.");
});
