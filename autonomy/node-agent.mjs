#!/usr/bin/env node
/**
 * IZAKHONO NODE Agent v1
 * Promotion gate for a software node on any approved execution substrate.
 * Credentials are supplied at runtime and never written to source control.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REQUIRED = [
  'node-reachable',
  'node-authenticated',
  'container-runtime-ready',
  'persistent-storage-ready',
  'backup-tested',
  'security-gate-passed',
  'monitoring-online'
];
const HEARTBEAT_MAX_AGE_MS = Number(process.env.IZAKHONO_HEARTBEAT_MAX_AGE_MS || 180000);
const ATTESTATION_MAX_AGE_MS = Number(process.env.IZAKHONO_NODE_ATTESTATION_MAX_AGE_MS || 86400000);

function commandExists(command) {
  try {
    execFileSync('sh', ['-lc', `command -v ${command}`], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch { return false; }
}
function storageReady() {
  const directory = process.env.IZAKHONO_NODE_DATA_DIR ||
    process.env.IZAKHONO_NODE_STORAGE_PATH || '/var/lib/izakhono';
  try {
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    return fs.statSync(directory).isDirectory();
  } catch { return false; }
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  return value;
}
function verifyHeartbeatSignature(payload) {
  const secret = process.env.IZAKHONO_NODE_HEARTBEAT_SECRET || '';
  const supplied = payload?.auth?.signature;
  if (secret.length < 32 || payload?.auth?.algorithm !== 'HMAC-SHA256' ||
      typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  const unsigned = { ...payload };
  delete unsigned.auth;
  const expected = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(unsigned))).digest('hex');
  const actualBuffer = Buffer.from(supplied, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}
function heartbeatEvidence() {
  const file = process.env.IZAKHONO_HEARTBEAT_FILE ||
    `${process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd()}/node-heartbeat.json`;
  try {
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    const timestamp = Date.parse(payload.timestamp || '');
    const ageMs = Number.isFinite(timestamp) ? Date.now() - timestamp : Infinity;
    const fresh = ageMs >= 0 && ageMs <= HEARTBEAT_MAX_AGE_MS;
    const checks = payload.checks || {};
    const allChecks = checks.nodeReachable === true &&
      checks.persistentStorageReady === true &&
      checks.containerRuntimeReady === true &&
      checks.monitoringOnline === true;
    const healthy = payload.health === 'healthy';
    const authenticated = verifyHeartbeatSignature(payload);
    return {
      file, present: true, fresh, healthy, allChecks, authenticated,
      ageMs: Number.isFinite(ageMs) ? ageMs : null,
      valid: fresh && healthy && allChecks && authenticated
    };
  } catch (error) {
    return { file, present: false, valid: false, reason: error.message };
  }
}
function verifyEd25519(envelope, auth, publicKeyPem) {
  if (!publicKeyPem || auth?.algorithm !== 'Ed25519' || typeof auth.signature !== 'string') return false;
  try {
    return crypto.verify(null, Buffer.from(JSON.stringify(canonicalize(envelope))),
      publicKeyPem, Buffer.from(auth.signature, 'base64'));
  } catch { return false; }
}
function verifyRuntimeAuthentication(nodeId, { consumeChallenge = false } = {}) {
  const file = process.env.IZAKHONO_NODE_RUNTIME_AUTH_FILE ||
    `${process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd()}/node-runtime-auth.json`;
  try {
    const proof = JSON.parse(fs.readFileSync(file, 'utf8'));
    const issuedAtMs = Date.parse(proof.issuedAt || '');
    const age = Date.now() - issuedAtMs;
    const validTime = Number.isFinite(issuedAtMs) && age >= 0 && age <= HEARTBEAT_MAX_AGE_MS;
    const challenge = process.env.IZAKHONO_NODE_RUNTIME_AUTH_CHALLENGE || '';
    const envelope = { contract: 'izakhono.node-runtime-auth/v1', nodeId, issuedAt: proof.issuedAt, nonce: proof.nonce };
    const signatureValid = proof.contract === 'izakhono.node-runtime-auth/v1' && proof.nodeId === nodeId && typeof proof.nonce === 'string' &&
      proof.nonce.length >= 32 && challenge.length >= 32 && proof.nonce === challenge &&
      validTime && verifyEd25519(envelope, proof.auth, process.env.IZAKHONO_NODE_RUNTIME_AUTH_PUBLIC_KEY);
    const usedDir = process.env.IZAKHONO_NODE_RUNTIME_AUTH_USED_CHALLENGES_DIR ||
      path.join(process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd(), 'node-runtime-auth-used');
    const challengeId = crypto.createHash('sha256').update(`${nodeId}:${proof.nonce}`).digest('hex');
    const usedFile = path.join(usedDir, `${challengeId}.consumed`);
    if (!signatureValid) return { valid: false, file, fresh: validTime, nodeIdMatches: proof.nodeId === nodeId };
    if (fs.existsSync(usedFile)) return { valid: false, file, fresh: validTime, nodeIdMatches: true, reason: 'challenge_already_consumed' };
    if (consumeChallenge) {
      try {
        fs.mkdirSync(usedDir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(usedFile, JSON.stringify({ nodeId, consumedAt: new Date().toISOString() }), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        return { valid: false, file, fresh: validTime, nodeIdMatches: true, reason: error.code === 'EEXIST' ? 'challenge_already_consumed' : 'challenge_consumption_failed' };
      }
    }
    return { valid: true, file, fresh: validTime, nodeIdMatches: true, challengeConsumed: consumeChallenge };
  } catch (error) { return { valid: false, file, reason: error.message }; }
}
function verifyClaim(claim, publicKeyName, nodeId, issuedAt, requiredField) {
  if (!claim || claim.status !== 'passed' ||
      typeof claim[requiredField] !== 'string' || !claim[requiredField].trim()) return false;
  const verifiedAt = Date.parse(claim.verifiedAt || '');
  const age = Date.now() - verifiedAt;
  if (!Number.isFinite(verifiedAt) || age < 0 || age > ATTESTATION_MAX_AGE_MS) return false;
  const unsignedClaim = { ...claim };
  delete unsignedClaim.auth;
  const envelope = { contract: 'izakhono.node-attestation/v1', nodeId, issuedAt, claim: unsignedClaim };
  return verifyEd25519(envelope, claim.auth, process.env[publicKeyName]);
}
function attestationEvidence(heartbeat) {
  const file = process.env.IZAKHONO_NODE_ATTESTATIONS_FILE ||
    `${process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd()}/node-attestations.json`;
  try {
    const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
    const heartbeatNodeId = heartbeat?.nodeId || heartbeat?.node?.id;
    const issuedAtMs = Date.parse(bundle.issuedAt || '');
    const age = Date.now() - issuedAtMs;
    const fresh = Number.isFinite(issuedAtMs) && age >= 0 && age <= ATTESTATION_MAX_AGE_MS;
    const identityMatches = bundle.contract === 'izakhono.node-attestations/v1' &&
      bundle.nodeId === heartbeatNodeId && fresh;
    const backup = identityMatches && verifyClaim(bundle.backupRestore, 'IZAKHONO_BACKUP_ATTESTATION_PUBLIC_KEY',
      bundle.nodeId, bundle.issuedAt, 'restoreDrillId');
    const fortress = identityMatches && verifyClaim(bundle.fortress, 'IZAKHONO_FORTRESS_ATTESTATION_PUBLIC_KEY',
      bundle.nodeId, bundle.issuedAt, 'auditRef');
    return {
      file, present: true, fresh, identityMatches,
      backupRestore: backup ? 'passed' : 'not-verified',
      fortress: fortress ? 'passed' : 'not-verified'
    };
  } catch (error) {
    return { file, present: false, fresh: false, identityMatches: false,
      backupRestore: 'not-verified', fortress: 'not-verified', reason: error.message };
  }
}

function inspect({ consumeRuntimeChallenge = false } = {}) {
  const containerRuntime = commandExists('docker') || commandExists('podman');
  const heartbeat = heartbeatEvidence();
  const heartbeatPayload = heartbeat.present ? JSON.parse(fs.readFileSync(heartbeat.file, 'utf8')) : null;
  const nodeId = heartbeatPayload?.nodeId || heartbeatPayload?.node?.id;
  const runtimeAuthentication = nodeId ? verifyRuntimeAuthentication(nodeId, { consumeChallenge: consumeRuntimeChallenge }) : { valid: false };
  const attestations = attestationEvidence(heartbeatPayload);
  const evidence = [
    { name: 'node-reachable', status: 'passed', detail: 'agent-process-running' },
    { name: 'node-authenticated', status: runtimeAuthentication.valid && heartbeat.authenticated ? 'passed' : 'not-ready', detail: 'fresh-node-bound-runtime-challenge-and-signed-heartbeat', runtimeAuthentication },
    { name: 'container-runtime-ready', status: containerRuntime && heartbeat.valid ? 'passed' : 'not-ready', detail: containerRuntime ? 'runtime-detected-and-heartbeat-verified' : 'container-runtime-not-detected' },
    { name: 'persistent-storage-ready', status: storageReady() && heartbeat.valid ? 'passed' : 'not-ready', detail: process.env.IZAKHONO_NODE_DATA_DIR || process.env.IZAKHONO_NODE_STORAGE_PATH || '/var/lib/izakhono' },
    { name: 'backup-tested', status: attestations.backupRestore === 'passed' ? 'passed' : 'not-configured', detail: attestations.backupRestore },
    { name: 'security-gate-passed', status: attestations.fortress === 'passed' ? 'passed' : 'not-configured', detail: attestations.fortress },
    { name: 'monitoring-online', status: process.env.IZAKHONO_MONITORING === 'online' && heartbeat.valid ? 'passed' : 'not-configured', detail: heartbeat.valid ? 'fresh-healthy-heartbeat' : 'fresh-complete-heartbeat-required' }
  ];
  const ready = evidence.every(item => item.status === 'passed');
  return {
    contract: 'izakhono.node/v1',
    status: ready ? 'ready' : 'waiting',
    node: { hostname: os.hostname(), platform: process.platform, arch: process.arch, pid: process.pid },
    heartbeat, attestations, evidence, requiredEvidence: REQUIRED
  };
}
function promote(request = {}) {
  const report = inspect({ consumeRuntimeChallenge: true });
  const missing = report.evidence.filter(item => item.status !== 'passed').map(item => item.name);
  if (missing.length) {
    return {
      contract: 'izakhono.node/v1', status: 'waiting', operation: 'promote',
      reason: 'required-evidence-missing', missing, heartbeat: report.heartbeat, attestations: report.attestations,
      requestId: request.requestId || null
    };
  }
  return {
    contract: 'izakhono.node/v1', status: 'ready', operation: 'promote',
    requestId: request.requestId || null, evidence: report.evidence,
    heartbeat: report.heartbeat, attestations: report.attestations,
    message: 'Node is eligible for workload-specific promotion; deployment still requires independent workload verification.'
  };
}
function main(input) {
  if (!input || typeof input !== 'object') return { status: 'failed', reason: 'invalid-request' };
  if (input.operation === 'inspect') return inspect();
  if (input.operation === 'promote') return promote(input);
  return { status: 'failed', reason: 'unsupported-operation', supported: ['inspect', 'promote'] };
}
const raw = process.argv[2];
if (!raw) { console.log(JSON.stringify({ status: 'failed', reason: 'request-required' })); process.exit(2); }
try { console.log(JSON.stringify(main(JSON.parse(raw)), null, 2)); }
catch (error) {
  console.log(JSON.stringify({ status: 'failed', reason: 'invalid-json', error: String(error?.message || error) }));
  process.exit(2);
}
