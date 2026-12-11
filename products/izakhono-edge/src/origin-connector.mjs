import http from "node:http";
import https from "node:https";
import { lookup as systemLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { validateOrigin, isPublicAddress } from "./policy.mjs";

/**
 * Resolve and pin an origin before opening a socket.
 * Every returned A/AAAA address must be public; mixed public/private answers fail closed.
 */
export async function resolvePinnedOrigin(originValue, resolver = systemLookup) {
  if (!validateOrigin(originValue)) throw new Error("ORIGIN_URL_INVALID");
  const origin = new URL(originValue);
  const hostname = origin.hostname.replace(/^\[|\]$/g, "");
  const literalFamily = isIP(hostname);

  let addresses;
  if (literalFamily) {
    addresses = [{ address: hostname, family: literalFamily }];
  } else {
    addresses = await resolver(hostname, { all: true, verbatim: true });
  }

  if (!Array.isArray(addresses) || addresses.length === 0) throw new Error("ORIGIN_DNS_EMPTY");
  if (addresses.some(entry => !entry || !isPublicAddress(entry.address))) {
    throw new Error("ORIGIN_DNS_NON_PUBLIC");
  }

  // Select one already-validated address. The socket lookup below is pinned to this value;
  // it never performs a second DNS lookup that could observe a rebinding answer.
  const selected = addresses[0];
  return Object.freeze({
    origin,
    hostname,
    address: selected.address,
    family: selected.family || isIP(selected.address)
  });
}

export function createPinnedLookup(pin) {
  if (!pin || !isPublicAddress(pin.address) || ![4, 6].includes(pin.family)) {
    throw new Error("ORIGIN_PIN_INVALID");
  }
  return (_hostname, options, callback) => {
    if (options?.all) return callback(null, [{ address: pin.address, family: pin.family }]);
    return callback(null, pin.address, pin.family);
  };
}

/**
 * Opens one origin request using the validated, pinned IP while retaining the
 * original hostname for HTTP Host and TLS SNI/certificate verification.
 * Redirects are not followed automatically; callers must revalidate every new origin.
 */
export async function requestPinnedOrigin(originValue, options = {}) {
  const pin = await resolvePinnedOrigin(originValue, options.resolver || systemLookup);
  const transport = pin.origin.protocol === "https:" ? https : http;
  const port = Number(pin.origin.port || (pin.origin.protocol === "https:" ? 443 : 80));
  const headers = { ...(options.headers || {}), host: options.hostHeader || pin.origin.host };
  const requestOptions = {
    protocol: pin.origin.protocol,
    hostname: pin.hostname,
    port,
    method: options.method || "GET",
    path: pin.origin.pathname + pin.origin.search,
    headers,
    agent: false,
    lookup: createPinnedLookup(pin),
    ...(pin.origin.protocol === "https:" && isIP(pin.hostname) === 0 ? { servername: pin.hostname } : {})
  };
  return { pin, request: transport.request(requestOptions) };
}
