import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const [source, styles, commandCss, config, commandJs, authUi] = await Promise.all([
  read("public/command.html"),
  read("public/styles.css"),
  read("public/command.css"),
  read("public/supabase-config.js"),
  read("public/command.js"),
  read("public/owner-auth-ui.js")
]);

const css = styles + "\n" + commandCss;
const command = commandJs
  .replace('if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});', "")
  .replaceAll("./index.html", "https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one");
const owner = authUi;
const hash = value => "'sha256-" + createHash("sha256").update(value, "utf8").digest("base64") + "'";
const csp = [
  "default-src 'none'",
  "script-src " + [config, command, owner].map(hash).join(" "),
  "style-src " + hash(css),
  "style-src-attr 'none'",
  "img-src 'self' data:",
  "font-src data:",
  "connect-src https://yfawrenhudjomhnglfhq.supabase.co",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'"
].join("; ");

let html = source;
html = html.replace(/\s*<link rel="manifest"[^>]*>/, "");
html = html.replace(/\s*<link rel="stylesheet" href="\.\/styles\.css">/, "");
html = html.replace(/\s*<link rel="stylesheet" href="\.\/command\.css">/, "");
html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,
  '<meta http-equiv="Content-Security-Policy" content="' + csp + '">');
html = html.replace("</head>", "<style>" + css + "</style>\n</head>");
html = html.replace('<script src="./supabase-config.js"></script>', "<script>" + config + "</script>");
html = html.replace('<script type="module" src="./command.js"></script>', '<script type="module">' + command + "</script>");
html = html.replace('<script type="module" src="./owner-auth-ui.js"></script>', '<script type="module">' + owner + "</script>");
html = html.replaceAll("./index.html", "https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one");

if (html.includes('href="./styles.css"') || html.includes('src="./command.js"') ||
    html.includes('src="./owner-auth-ui.js"') || html.includes('src="./supabase-config.js"')) {
  throw new Error("Standalone bundle still references an external owner-shell asset.");
}
if (Buffer.byteLength(html, "utf8") >= 1024 * 1024) {
  throw new Error("Standalone owner shell exceeds the IZAKHONO public bucket's 1 MiB object limit.");
}
await writeFile(new URL("public/command-standalone.html", root), html, "utf8");
console.log("IZAKHONO ONE standalone owner shell built: " + Buffer.byteLength(html, "utf8") + " bytes");
