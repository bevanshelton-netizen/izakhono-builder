import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = new URL("../", import.meta.url);
const stores = JSON.parse(await readFile(new URL("data/stores.json", root), "utf8"));
const catalog = JSON.parse(await readFile(new URL("data/catalog.json", root), "utf8"));
const html = await readFile(new URL("index.html", root), "utf8");
const js = await readFile(new URL("assets/storefront.js", root), "utf8");

assert.equal(stores.stores.length, 5, "exactly five independent stores are configured");
assert.deepEqual(stores.stores.map((s) => s.id), ["style", "home", "beauty", "tech", "lifestyle"]);
assert.equal(new Set(stores.stores.map((s) => s.name)).size, 5, "store names are unique");
assert.equal(new Set(stores.stores.map((s) => s.hostnames[0])).size, 5, "store hostnames are unique");
assert.ok(stores.stores.every((s) => s.checkoutEnabled === false), "checkout stays closed until verified");
assert.ok(stores.stores.every((s) => s.catalogueStatus === "supplier-verification-pending"));
assert.equal(catalog.products.length, 0, "no unverified supplier products are advertised");
assert.equal(catalog.policy.onlyApprovedSuppliers, true);
assert.equal(catalog.policy.onlySampleTestedProducts, true);
assert.match(html, /IZAKHONO COMMERCE NETWORK/);
assert.match(html, /Secure iKhokha checkout/);
assert.match(js, /p\.status === "active"/);
assert.match(js, /p\.supplierStatus === "active"/);
assert.match(js, /current\.checkoutEnabled !== true/);
assert.match(js, /url\.protocol === "https:"/, "product images must use HTTPS");
console.log("storefront tests passed: five brands, unique routes, no unverified listings, checkout fail-closed");
