// Runs a scenario once for every order its store calls could resolve in.
// Store calls don't resolve on their own: they park, and the scheduler picks which goes next.
// A task that waits on anything but a store call or a promise, e.g. a timer, counts as stuck.

import type { Store } from "../src/bank.ts";

type Balances = Record<string, number>;

export type Scenario = {
  // The balances each run starts from.
  initial: Balances;
  // What runs at once, on one store.
  tasks: ((store: Store) => Promise<unknown>)[];
  // Called at the end of every run, with the final balances and the message of each rejection. Throws if they're wrong.
  check: (balances: Balances, errors: string[]) => void;
};

type Step = { choice: number; options: number };

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

// One run. `path[i]` is which parked call to resolve at step i (default: the oldest).
async function run({ initial, tasks, check }: Scenario, path: number[]): Promise<Step[]> {
  const balances = { ...initial };
  const parked: (() => void)[] = [];
  const park = <T>(apply: () => T) => new Promise<T>((resolve) => parked.push(() => resolve(apply())));
  const store: Store = {
    get: (account) => park(() => balances[account]!),
    set: (account, cents) => park(() => void (balances[account] = cents)),
  };

  let unfinished = tasks.length;
  const errors: string[] = [];
  for (const task of tasks) {
    task(store)
      .catch((error: Error) => errors.push(error.message))
      .finally(() => unfinished--);
  }

  const steps: Step[] = [];
  for (await settle(); parked.length > 0; await settle()) {
    const choice = path[steps.length] ?? 0;
    steps.push({ choice, options: parked.length });
    parked.splice(choice, 1)[0]!();
  }

  const order = steps.map((step) => step.choice).join(",");
  if (unfinished > 0) throw new Error(`deadlock, order [${order}]`);
  try {
    check(balances, errors);
  } catch (error) {
    throw new Error(`order [${order}]: ${(error as Error).message}`);
  }
  return steps;
}

// Depth-first over every order. Returns how many there were.
export async function explore(scenario: Scenario): Promise<number> {
  let count = 0;
  for (let path: number[] | null = []; path; count++) {
    const steps = await run(scenario, path);
    while (steps.length > 0 && steps.at(-1)!.choice + 1 === steps.at(-1)!.options) steps.pop();
    path = steps.length > 0 ? steps.map((step, i) => step.choice + (i === steps.length - 1 ? 1 : 0)) : null;
  }
  return count;
}
