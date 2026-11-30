import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { canTransitionOperation, validateOperationEnvelope } from './operations.mjs';

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function createOperationStore({ filePath }) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('OPERATION_STORE_PATH_REQUIRED');
  let queue = Promise.resolve();

  async function serial(work) {
    const result = queue.then(work, work);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async function read() {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (parsed?.schemaVersion !== '1.0' || !Array.isArray(parsed.operations) || !Array.isArray(parsed.events)) {
        throw new Error('OPERATION_STORE_FORMAT_INVALID');
      }
      return parsed;
    } catch (error) {
      if (error?.code === 'ENOENT') return { schemaVersion:'1.0', operations:[], events:[] };
      throw error;
    }
  }

  async function persist(state) {
    await fs.mkdir(path.dirname(filePath), { recursive:true });
    const temporary = filePath + '.' + crypto.randomUUID() + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(state, null, 2), { encoding:'utf8', mode:0o600 });
    await fs.rename(temporary, filePath);
  }

  return Object.freeze({
    async createDraft(envelope) {
      return serial(async () => {
        const validation = validateOperationEnvelope(envelope);
        if (!validation.ok) return { ok:false, error:validation.error, fields:validation.fields };
        const state = await read();
        const fingerprint = digest(envelope);
        const existing = state.operations.find(item => item.idempotencyKey === envelope.idempotencyKey);
        if (existing) {
          if (existing.requestFingerprint !== fingerprint) return { ok:false, error:'idempotency_key_conflict' };
          return { ok:true, created:false, operation:existing };
        }
        if (state.operations.some(item => item.operationId === envelope.operationId)) {
          return { ok:false, error:'operation_id_conflict' };
        }
        const operation = {
          ...envelope,
          state:'DRAFT',
          mutating:validation.mutating,
          requiresApproval:validation.requiresApproval,
          policyDecision:null,
          requestFingerprint:fingerprint,
          updatedAt:new Date().toISOString()
        };
        state.operations.push(operation);
        state.events.push({
          eventId:'evt_'+crypto.randomUUID().replaceAll('-',''),
          operationId:operation.operationId,
          type:'OPERATION_DRAFTED',
          at:operation.updatedAt,
          actor:operation.requestedBy
        });
        await persist(state);
        return { ok:true, created:true, operation };
      });
    },

    async transition(operationId, nextState, trustedPolicy={}) {
      return serial(async () => {
        const state = await read();
        const operation = state.operations.find(item => item.operationId === operationId);
        if (!operation) return { ok:false, error:'operation_not_found' };
        const candidate = { ...operation, ...trustedPolicy };
        if (!canTransitionOperation(candidate, nextState)) return { ok:false, error:'transition_denied' };
        const previousState = operation.state;
        operation.state = nextState;
        operation.policyDecision = candidate.policyDecision ?? operation.policyDecision;
        operation.approvalReference = candidate.approvalReference ?? operation.approvalReference;
        operation.policyReference = candidate.policyReference ?? operation.policyReference ?? null;
        operation.approvedBy = candidate.approvedBy ?? operation.approvedBy ?? null;
        operation.updatedAt = new Date().toISOString();
        state.events.push({
          eventId:'evt_'+crypto.randomUUID().replaceAll('-',''),
          operationId,
          type:'STATE_TRANSITION',
          from:previousState,
          to:nextState,
          at:operation.updatedAt,
          policyDecision:operation.policyDecision,
          policyReference:operation.policyReference ?? null,
          approvalReference:operation.approvalReference ?? null,
          approvedBy:operation.approvedBy ?? null
        });
        await persist(state);
        return { ok:true, operation };
      });
    },

    async get(operationId) {
      const state = await read();
      return state.operations.find(item => item.operationId === operationId) ?? null;
    },

    async listEvents(operationId) {
      const state = await read();
      return state.events.filter(event => event.operationId === operationId);
    }
  });
}
