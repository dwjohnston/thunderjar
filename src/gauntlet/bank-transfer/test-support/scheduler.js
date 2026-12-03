// Runs a scenario once for every order its store calls could resolve in.
// Store calls don't resolve on their own: they park, and the scheduler picks which goes next.
// A task that waits on anything but a store call or a promise, e.g. a timer, counts as stuck.

const settle = () => new Promise((resolve) => setImmediate(resolve));

// One run. `path[i]` is which parked call to resolve at step i (default: the oldest).
async function run({ initial, tasks, check }, path) {
  const balances = { ...initial };
  const parked = [];
  const park = (apply) => new Promise((resolve) => parked.push(() => resolve(apply())));
  const store = {
    get: (account) => park(() => balances[account]),
    set: (account, cents) => park(() => void (balances[account] = cents)),
  };

  let unfinished = tasks.length;
  const errors = [];
  for (const task of tasks) {
    task(store)
      .catch((error) => errors.push(error.message))
      .finally(() => unfinished--);
  }

  const steps = [];
  for (await settle(); parked.length > 0; await settle()) {
    const choice = path[steps.length] ?? 0;
    steps.push({ choice, options: parked.length });
    parked.splice(choice, 1)[0]();
  }

  const order = steps.map((step) => step.choice).join(",");
  if (unfinished > 0) throw new Error(`deadlock, order [${order}]`);
  try {
    check(balances, errors);
  } catch (error) {
    throw new Error(`order [${order}]: ${error.message}`);
  }
  return steps;
}

// Depth-first over every order. Returns how many there were.
export async function explore(scenario) {
  let count = 0;
  for (let path = []; path; count++) {
    const steps = await run(scenario, path);
    while (steps.length > 0 && steps.at(-1).choice + 1 === steps.at(-1).options) steps.pop();
    path = steps.length > 0 ? steps.map((step, i) => step.choice + (i === steps.length - 1 ? 1 : 0)) : null;
  }
  return count;
}
