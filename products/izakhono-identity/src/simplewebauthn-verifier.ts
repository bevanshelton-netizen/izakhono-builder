import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";

import type { PasskeyCredential, WebAuthnVerifier } from "./admin-passkeys";

/**
 * Production cryptographic adapter backed by SimpleWebAuthn.
 * The challenge in IZAKHONO's challenge store is random hex; WebAuthn carries
 * the base64url encoding of those UTF-8 bytes, so verification converts it
 * using the library helper rather than comparing the raw hex string.
 */
export class SimpleWebAuthnVerifier implements WebAuthnVerifier {
  async verifyRegistration(input: {
    response: unknown; expectedChallenge: string; expectedOrigin: string; expectedRpId: string;
  }) {
    const verification = await verifyRegistrationResponse({
      response: input.response as RegistrationResponseJSON,
      expectedChallenge: isoBase64URL.fromUTF8String(input.expectedChallenge),
      expectedOrigin: input.expectedOrigin,
      expectedRPID: input.expectedRpId,
      requireUserPresence: true,
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return { verified: false, credentialId: "", publicKey: new Uint8Array(), counter: 0, userVerified: false };
    }
    const { credential } = verification.registrationInfo;
    return {
      verified: true,
      credentialId: credential.id,
      publicKey: new Uint8Array(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports,
      userVerified: true,
    };
  }

  async verifyAuthentication(input: {
    response: unknown; credential: PasskeyCredential; expectedChallenge: string;
    expectedOrigin: string; expectedRpId: string;
  }) {
    const credential: WebAuthnCredential = {
      id: input.credential.credentialId,
      publicKey: new Uint8Array(input.credential.publicKey),
      counter: input.credential.counter,
      transports: input.credential.transports as WebAuthnCredential["transports"],
    };
    const verification = await verifyAuthenticationResponse({
      response: input.response as AuthenticationResponseJSON,
      expectedChallenge: isoBase64URL.fromUTF8String(input.expectedChallenge),
      expectedOrigin: input.expectedOrigin,
      expectedRPID: input.expectedRpId,
      credential,
      requireUserVerification: true,
    });
    return {
      verified: verification.verified,
      newCounter: verification.authenticationInfo.newCounter,
      userVerified: verification.verified,
    };
  }
}

/** Build Android-friendly platform passkey options using the stored one-time challenge. */
export async function createAdminRegistrationOptions(input: {
  challenge: string;
  rpName: string;
  rpId: string;
  subjectId: string;
  userName: string;
  existingCredentials?: Array<{ credentialId: string; transports?: string[] }>;
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: input.rpName,
    rpID: input.rpId,
    userID: new TextEncoder().encode(input.subjectId),
    userName: input.userName,
    challenge: input.challenge,
    attestationType: "none",
    excludeCredentials: (input.existingCredentials ?? []).map(item => ({
      id: item.credentialId,
      transports: item.transports as never,
    })),
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      residentKey: "required",
      userVerification: "required",
    },
    supportedAlgorithmIDs: [-7, -257],
  });
}

/** Discoverable-credential flow avoids exposing an account/credential list before sign-in. */
export async function createAdminAuthenticationOptions(input: {
  challenge: string;
  rpId: string;
}): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return generateAuthenticationOptions({
    rpID: input.rpId,
    challenge: input.challenge,
    userVerification: "required",
  });
}
