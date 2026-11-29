import assert from "node:assert/strict";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import {
  createAdminAuthenticationOptions,
  createAdminRegistrationOptions,
} from "./simplewebauthn-verifier";

async function main() {
  const challenge = "a".repeat(64);
  const registration = await createAdminRegistrationOptions({
    challenge, rpName: "IZAKHONO AI", rpId: "admin.izakhono.example",
    subjectId: "owner_01", userName: "IZAKHONO Owner",
  });
  assert.equal(registration.rp.id, "admin.izakhono.example");
  assert.equal(registration.authenticatorSelection?.authenticatorAttachment, "platform");
  assert.equal(registration.authenticatorSelection?.residentKey, "required");
  assert.equal(registration.authenticatorSelection?.userVerification, "required");
  assert.equal(registration.challenge, isoBase64URL.fromUTF8String(challenge));
  assert.deepEqual(registration.pubKeyCredParams.map(item => item.alg), [-7, -257]);

  const authentication = await createAdminAuthenticationOptions({
    challenge, rpId: "admin.izakhono.example",
  });
  assert.equal(authentication.rpId, "admin.izakhono.example");
  assert.equal(authentication.userVerification, "required");
  assert.equal(authentication.challenge, isoBase64URL.fromUTF8String(challenge));
  assert.equal(authentication.allowCredentials, undefined);
  console.log("IZAKHONO SimpleWebAuthn ceremony option tests: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
