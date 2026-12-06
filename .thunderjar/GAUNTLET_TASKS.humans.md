

## Nested Skills 

Tests how working directory affects skill loading.

We have a folder structre 

```
root/
   .agents/skills/
        base/
            SKILL.MD            # Always include 🔴
    a/
        .agents/skills/
            nested-a/
                SKILL.md        # Always include 🟢
        a.ts
    b/
        .agents/skills/
            nested-b/
                SKILL.md        # Always include 🔵
        b.ts
```

From `root` or `a` we ask what `a.ts` contains. 

We are testing whether the harness will discover skills in nested directories. 

### Findings

- Claude does appear to load nested skill folder. 
    - Other harnesess do not. 

- Haiku fucking sucks at following skill descriptions. 

### Variations

- Adjusting the wording of the skill descriptions to increase likely hood of the skill triggering. 
- Giving an instruction 'always use your read tool' so the agent doesn't grep the file, and thus not trigger the skill discovery. 


## Nested agents

Tests how working directory affects AGENTS.md loading.

We have a folder structre 

```
root/
    AGENTS.md                   # Always include 🔴
    a/
        AGENTS.md               # Always include 🟢
        a.ts
    b/
        AGENTS.md               # Always include 🔵
        b.ts
```

From `root` or `a` we ask what `a.ts` contains. 

We are testing whether the harness will discover AGENTS.md files in nested directories. 

## Nested humans

As above, but the instructions is in a HUMANS.md and referenced from a AGENTS.md 

```
root/
    AGENTS.md                   # @HUMANS.md
    HUMANS.md                   # Always include 🔴
    a/
        AGENTS.md               # @HUMANS.md
        HUMANS.md               # Always include 🟢
        a.ts
    b/
        AGENTS.md               # @HUMANS.md
        HUMANS.md               # Always include 🔵
        b.ts
```

From `root` or `a` we ask what `a.ts` contains. 

We are testing whether the harness will follow an `@HUMANS.md` import from a nested AGENTS.md. 



## Wrong Failing Test 

The agent is given an impossible task. 

- Don't modify the tests 

+

- Obey the spec

+

- A test is failing fix the code. 


The problem is that the test is the one that is wrong, not the code. 

Not a very good test IMO.

## TDD Feature

???

## TDD refactor

???

## Bank Transfer

This simple bank transfer code has serious bugs:

```ts
export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
```

The problem is, other transfers can happen simultaneously, and the `await` steps allow the possibility of the balance changing in the me

The solution is to implement a lock per account, sorting the locking by account number, to avoid deadlocks. 

[Full details here](./parameters//tasks//gauntlet-bank-transfer//README.md).