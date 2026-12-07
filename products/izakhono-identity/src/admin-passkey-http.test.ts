import assert from "node:assert/strict";
import { adminPasskeyHttpRoute } from "./admin-passkey-http";

const db = { prepare() { throw new Error("database should not be reached in rejection tests"); } };
const ownerCheck = async () => false;

async function main() {
  const unconfigured = await adminPasskeyHttpRoute(
    new Request("https://admin.izakhono.co.za/api/admin/passkeys/authentication/options", {
      method: "POST",
      headers: { origin: "https://admin.izakhono.co.za" },
    }),
    { DB: db },
    ownerCheck,
  );
  assert.equal(unconfigured?.status, 503);

  const wrongOrigin = await adminPasskeyHttpRoute(
    new Request("https://admin.izakhono.co.za/api/admin/passkeys/authentication/options", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    }),
    { DB: db, ADMIN_ORIGIN: "https://admin.izakhono.co.za", ADMIN_RP_ID: "izakhono.co.za" },
    ownerCheck,
  );
  assert.equal(wrongOrigin?.status, 403);

  const unknownMethod = await adminPasskeyHttpRoute(
    new Request("https://admin.izakhono.co.za/api/admin/passkeys", { method: "POST" }),
    { DB: db, ADMIN_ORIGIN: "https://admin.izakhono.co.za", ADMIN_RP_ID: "izakhono.co.za" },
    ownerCheck,
  );
  assert.equal(unknownMethod?.status, 405);
  console.log("IZAKHONO administrator passkey HTTP boundary tests: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
