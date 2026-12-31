import type { AdapterInstruction } from "./adapter-execution";
import {
  createExecutionReceipt,
  createIdempotencyKey,
  type ExecutionAttemptResult,
  type ExecutionReceipt,
  type RetryPolicy,
} from "./execution-reliability";
import { PersistentExecutionLedger, type ReplayInstruction } from "./execution-recovery";
import type { ExecutionPersistenceStore } from "./execution-persistence";
import {
  createExecutionLeaseOwnerId,
  MemoryExecutionLeaseStore,
  type ExecutionLease,
  type ExecutionLeaseStore,
} from "./execution-lease";

export interface AdapterExecutor {
  execute(instruction: AdapterInstruction | ReplayInstruction): ExecutionAttemptResult | Promise<ExecutionAttemptResult>;
}

export interface ExecutionRuntimeClock {
  now(): string;
}

export interface RuntimeResult {
  receipts: ExecutionReceipt[];
  durable: boolean;
}

const systemClock: ExecutionRuntimeClock = {
  now: () => new Date().toISOString(),
};

const DEFAULT_LEASE_TTL_MS = 30_000;
const PERSISTENCE_LEASE_KEY = "__izakhono_execution_persistence__";

export class ExecutionRuntime {
  constructor(
    private readonly ledger: PersistentExecutionLedger,
    private readonly executor: AdapterExecutor,
    private readonly retryPolicy: RetryPolicy,
    private readonly persistence: ExecutionPersistenceStore,
    private readonly clock: ExecutionRuntimeClock = systemClock,
    private readonly leaseStore: ExecutionLeaseStore = new MemoryExecutionLeaseStore(),
    private readonly leaseOwnerId: string = createExecutionLeaseOwnerId(),
    private readonly leaseTtlMs: number = DEFAULT_LEASE_TTL_MS,
  ) {}

  private async persistReceipt(receipt: ExecutionReceipt): Promise<void> {
    await this.withLease(PERSISTENCE_LEASE_KEY, async () => {
      const persistedRecords = await this.persistence.load();
      const sequence = persistedRecords.length + 1;
      await this.persistence.append({
        schema: "izakhono.marketing.recovery-record.v1",
        sequence,
        receipt: { ...receipt },
      });
      this.ledger.append(receipt);
      return undefined;
    }, true);
  }

  private async withLease<T>(key: string, work: (lease: ExecutionLease) => Promise<T>, retryContention = false): Promise<T> {
    let lease: ExecutionLease;
    if (!retryContention) {
      lease = await this.leaseStore.acquire(key, this.leaseOwnerId, this.clock.now(), this.leaseTtlMs);
    } else {
      const startedAt = Date.now();
      while (true) {
        try {
          lease = await this.leaseStore.acquire(key, this.leaseOwnerId, this.clock.now(), this.leaseTtlMs);
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          const contention = message.includes("Execution lease is held")
            || message.includes("Execution lease contention")
            || message.includes("Execution lease metadata was not published during coordination");
          if (!contention || Date.now() - startedAt >= 10_000) throw error;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
    }
    const heartbeatMs = Math.max(1, Math.floor(this.leaseTtlMs / 3));
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let currentLease = lease;
    let heartbeatError: Error | undefined;
    let heartbeatTask: Promise<void> = Promise.resolve();

    const renew = (): Promise<void> => {
      heartbeatTask = heartbeatTask.then(async () => {
        try {
          currentLease = await this.leaseStore.renew(currentLease, this.clock.now(), this.leaseTtlMs);
        } catch (error) {
          heartbeatError = error instanceof Error ? error : new Error(String(error));
        }
      });
      return heartbeatTask;
    };

    try {
      currentLease = await this.leaseStore.renew(currentLease, this.clock.now(), this.leaseTtlMs);
      await this.leaseStore.assertCurrent(currentLease, this.clock.now());
      heartbeat = setInterval(() => { void renew(); }, heartbeatMs);
      const result = await work(currentLease);
      if (heartbeatError) throw heartbeatError;
      await this.leaseStore.assertCurrent(currentLease, this.clock.now());
      return result;
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      await heartbeatTask;
      await this.leaseStore.release(currentLease);
    }
  }

  async run(instruction: AdapterInstruction): Promise<RuntimeResult> {
    if (instruction.jobs.length === 0) throw new Error("Execution requires at least one job");

    const receipts: ExecutionReceipt[] = [];
    for (const job of instruction.jobs) {
      const key = createIdempotencyKey(instruction.campaignId, instruction.approvalId, job.network, job.scheduledAt);

      const receipt = await this.withLease(key, async () => {
        if (this.ledger.latest(key)) throw new Error(`Execution already recorded: ${key}`);

        const result = await this.executor.execute({ ...instruction, jobs: [job] });
        const nextReceipt = createExecutionReceipt(
          `${instruction.campaignId}:${instruction.approvalId}:${job.network}:${job.scheduledAt}`,
          instruction.campaignId,
          instruction.approvalId,
          key,
          1,
          result,
          instruction.issuedAt,
          instruction.adapter,
          this.retryPolicy,
        );
        await this.persistReceipt(nextReceipt);
        return nextReceipt;
      });
      receipts.push(receipt);
    }

    return { receipts, durable: true };
  }

  async replay(idempotencyKey: string): Promise<RuntimeResult> {
    return this.withLease(idempotencyKey, async () => {
      const replay = this.ledger.buildReplay(idempotencyKey);
      const result = await this.executor.execute(replay);
      const receipt = createExecutionReceipt(
        replay.executionId,
        replay.campaignId,
        replay.approvalId,
        replay.idempotencyKey,
        replay.attempt,
        result,
        this.clock.now(),
        replay.adapter,
        this.retryPolicy,
      );
      await this.persistReceipt(receipt);
      return { receipts: [receipt], durable: true };
    });
  }

  static async restore(
    persistence: ExecutionPersistenceStore,
    executor: AdapterExecutor,
    retryPolicy: RetryPolicy,
    clock: ExecutionRuntimeClock = systemClock,
    leaseStore: ExecutionLeaseStore = new MemoryExecutionLeaseStore(),
    leaseOwnerId: string = createExecutionLeaseOwnerId(),
    leaseTtlMs: number = DEFAULT_LEASE_TTL_MS,
  ): Promise<ExecutionRuntime> {
    const records = await persistence.load();
    const ledger = new PersistentExecutionLedger(records);
    return new ExecutionRuntime(ledger, executor, retryPolicy, persistence, clock, leaseStore, leaseOwnerId, leaseTtlMs);
  }
}
