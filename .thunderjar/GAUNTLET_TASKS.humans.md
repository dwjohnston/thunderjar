

## Gauntlet Nested Skills 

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


## Gauntlet nested agents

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

## Gauntlet nested humans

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




