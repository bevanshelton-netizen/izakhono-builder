import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileExecutionLeaseStore, MemoryExecutionLeaseStore } from "./execution-lease";

async function main(): Promise<void> {
const directory = await mkdtemp(join(tmpdir(), "izakhono-lease-"));

try {
  const memory = new MemoryExecutionLeaseStore();
  const first = await memory.acquire("campaign:approval:facebook:scheduled", "node-a", "2026-10-27T08:00:00.000Z", 30_000);
  await memory.assertCurrent(first, "2026-10-27T08:00:01.000Z");
  let memoryBlocked = false;
  try {
    await memory.acquire(first.key, "node-b", "2026-10-27T08:00:01.000Z", 30_000);
  } catch {
    memoryBlocked = true;
  }
  if (!memoryBlocked) throw new Error("Active in-memory lease must block another owner");
  const renewed = await memory.renew(first, "2026-10-27T08:00:05.000Z", 30_000);
  if (renewed.ownerId !== "node-a") throw new Error("Lease renewal must preserve ownership");
  await memory.release(renewed);

  const leaseDirectory = join(directory, "locks");
  const nodeA = new FileExecutionLeaseStore(leaseDirectory);
  const nodeB = new FileExecutionLeaseStore(leaseDirectory);
  const results = await Promise.allSettled([
    nodeA.acquire("campaign:approval:instagram:scheduled", "node-a", "2026-10-27T08:00:00.000Z", 30_000),
    nodeB.acquire("campaign:approval:instagram:scheduled", "node-b", "2026-10-27T08:00:00.000Z", 30_000),
  ]);
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  if (fulfilled.length !== 1 || rejected.length !== 1) {
    throw new Error("Cross-process lease contention must allow exactly one owner");
  }

  const lease = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<FileExecutionLeaseStore["acquire"]>>>).value;
  const winningStore = results[0].status === "fulfilled" ? nodeA : nodeB;
  await winningStore.assertCurrent(lease, "2026-10-27T08:00:01.000Z");
  await winningStore.release(lease);

  const stale = await nodeA.acquire("campaign:approval:stale:scheduled", "node-a", "2026-10-27T08:00:00.000Z", 1_000);
  const recovered = await nodeB.acquire("campaign:approval:stale:scheduled", "node-b", "2026-10-27T08:00:02.000Z", 1_000);
  let staleBlocked = false;
  try {
    await nodeA.assertCurrent(stale, "2026-10-27T08:00:02.100Z");
  } catch {
    staleBlocked = true;
  }
  if (!staleBlocked) throw new Error("Expired/replaced lease must fail its fencing checkpoint");
  await nodeB.assertCurrent(recovered, "2026-10-27T08:00:02.100Z");
  await nodeB.release(recovered);

  const expiredKey = "campaign:approval:expired-race:scheduled";
  await nodeA.acquire(expiredKey, "node-a", "2026-10-27T08:00:00.000Z", 1_000);
  const takeoverResults = await Promise.allSettled([
    nodeA.acquire(expiredKey, "node-a-2", "2026-10-27T08:00:02.000Z", 1_000),
    nodeB.acquire(expiredKey, "node-b-2", "2026-10-27T08:00:02.000Z", 1_000),
  ]);
  const takeoverFulfilled = takeoverResults.filter((result) => result.status === "fulfilled");
  const takeoverRejected = takeoverResults.filter((result) => result.status === "rejected");
  if (takeoverFulfilled.length !== 1 || takeoverRejected.length !== 1) {
    throw new Error("Concurrent expired-lease takeover must have exactly one winner");
  }
  const winner = (takeoverFulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<FileExecutionLeaseStore["acquire"]>>>).value;
  const winnerStore = takeoverResults[0].status === "fulfilled" ? nodeA : nodeB;
  await winnerStore.release(winner);

  console.log("IZAKHONO MARKETING OS lease fencing contract validated");
} finally {
  await rm(directory, { recursive: true, force: true });
}
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
