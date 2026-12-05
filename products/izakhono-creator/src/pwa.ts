export const creatorPwaManifest = JSON.stringify({
  id: "/",
  name: "IZAKHONO OPENMONTAGE",
  short_name: "OPENMONTAGE",
  description: "IZAKHONO-owned creative production studio.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  display_override: ["standalone", "minimal-ui"],
  orientation: "any",
  background_color: "#07110f",
  theme_color: "#07110f",
  categories: ["video", "photo", "productivity"],
  icons: [
    { src: "/icons/openmontage.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }
  ]
}, null, 2);

export const creatorPwaIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="112" fill="#07110f"/>
<path d="M256 66 424 163v186L256 446 88 349V163z" fill="none" stroke="#a7f0cf" stroke-width="16"/>
<path d="M190 184v144l132-72z" fill="#e4c477"/>
<path d="M152 128h208" stroke="#a7f0cf" stroke-width="10" stroke-linecap="round"/>
<text x="256" y="386" fill="#f3f8f5" font-family="Arial,sans-serif" font-size="36" font-weight="700" text-anchor="middle">IZAKHONO</text>
</svg>`;

export const creatorPwaServiceWorker = `const CACHE = "izakhono-openmontage-shell-v1";
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.add("/")));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("izakhono-openmontage-") && key !== CACHE).map(key => caches.delete(key))))
  );
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok && url.pathname === "/") {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put("/", copy));
    }
    return response;
  }).catch(async () => {
    if (url.pathname === "/") return (await caches.match("/")) || Response.error();
    return Response.error();
  }));
});`;

export function handleCreatorPwaAsset(path: string): Response | null {
  if (path === "/manifest.webmanifest") {
    return new Response(creatorPwaManifest, { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" } });
  }
  if (path === "/service-worker.js") {
    return new Response(creatorPwaServiceWorker, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache", "service-worker-allowed": "/" } });
  }
  if (path === "/icons/openmontage.svg") {
    return new Response(creatorPwaIcon, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" } });
  }
  return null;
}

export function injectCreatorPwa(html: string): string {
  const head = '<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#07110f"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="OPENMONTAGE"><link rel="icon" href="/icons/openmontage.svg" type="image/svg+xml">';
  const register = '<script>if ("serviceWorker" in navigator) { window.addEventListener("load", () => navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(() => {})); }</script>';
  return html.replace("</head>", head + "</head>").replace("</body>", register + "</body>");
}
