export type WorkforcePoolHandler<T, R> = (item: T, index: number) => Promise<R> | R;
export function resolveConcurrency(value: unknown, options?: {
  min?: number;
  max?: number;
  defaultValue?: number;
}): number;
export function runBoundedPool<T, R>(
  items: T[],
  concurrency: number,
  handler: WorkforcePoolHandler<T, R>,
): Promise<R[]>;
