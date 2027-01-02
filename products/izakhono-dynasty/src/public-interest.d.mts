interface DynastyDatabase {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
      all(): Promise<{ results?: unknown[] }>;
    };
    run(): Promise<unknown>;
    all(): Promise<{ results?: unknown[] }>;
  };
}
export function dynastyInterestRoute(
  req: Request,
  env: { DB?: DynastyDatabase },
  url: URL,
  ownerAuthorized: () => Promise<boolean>,
): Promise<Response | null>;
