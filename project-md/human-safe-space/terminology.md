

## Test Case

A Thunderjar **test case** is fundamentally made up of a single **task**, and any number of **permutations** of a five **parameters**. 

It also includes an **iteration** number to determine how many times each permutation should run.

### Test Case Execution Life Cycle 
A test execution is an a single execution of a test case. 

An execution has an **execution id** which is a ULID.

A **container run** is a single instance of actually running an agent, in the prerun image. 

A run has a **container run id** which has this format: `<execution id>-<permutation hash>-i<iteration number>`

#### The execution life cycle

- A cross product of all the test cases parameters is created to determine all of its permutations. 
- A prerun docker image is built for each permutation, if it doesn't exist already. 
    - The parameter layers are applied, in this order: 
        - base image
        - code state
        - prompt set
        - harness nmodel
        - initial prompt 
    - For each parameter
        - The resolve function is called
        - The apply function is called, and this determines the docker image layer 
- Then: 
    - For each iteration a **container run** occurs 
    - When the container run finishes the container's state is serialised as a **postrun image** and push to the image registry. 
    - For each post run images, a container is resumed the the measurments are run inside
    - The measurements are recorded against the run data store. 


## Parameters

### Base Image 

Likely the least important of all the parameters. This is the base docker image, and it might also include other tooling that exists outside of the project, such as database

### Code State

This represents the source code of the application at a given point. ie typically a commit. 

It doesn't have to be git based - it could be matter of just copying files on to make a code state. 

### Prompt Set

This is the source code of that relates to controlling a harness - typically AGENT.md, CLAUDE.md, SKILl.md files, as well as .agents/ and .claude/ folders etc. 

### Harness Model

This is a combination of the coding harness and the model it is running. It also includes other variables of the harness and model, such as effort and max thinking tokens. 

☝️ In earlier ideation of Thunderjar harness and model were considered two different parameters. But we abandoned that approach - because some models can only apply to some harnesess. If you had a test case where it was `harness: ["claude-code", "codex"]` and `model: ["haiku", "sol"]` the cross product doesn't actually work. So it was decided to couple the harness and the model. It does make things a bit more verbose, but simplifies the conceptual model. 

### Initial Prompt

The value initially given to the harness. 

---

### Apply Function 

Every parameter has an **apply function**. 

An apply function is function that returns a string (an **apply function string**), and these strings builds up the layers of the **prerun image**.  


### The Golden Rule 

Any apply function return string _MUST_  create deterministic behaviour. Because a simple hash of the string that determines  the parameter hash, and thus determines comparisons, it is important that any apply function string will create the same same docker image. 

### Resolve Function

Dynamic behaviour in parameters is possible, the **resolve function** is for this purpose. A resolve function is run before the apply function generates its string, and is a way of feeding data into the apply function. 

## Permutation, Parameter Hashes 

⚠️ I have been incorrectly using the term _permutation_ whereas the term _combination_ is actually more appropriate. 


A **test case** creates a cross product of all of its parameters to create several **permutations**. 

A has of the value returned by the apply function is computed, this is the **parameter hash**. 

A a combination of all of these hashes makes up a **permutation hash**. There is a one-to-one mapping of permutation hashes to pre run docker images. 


## Tasks and Measurements

A **task** is not a parameter. A task is a container for some initial prompt parameters and **measurements** 

Each **test case** has a single **task**. A test case may vary the initial prompt parameters, but they are ultimately intended to solve the same goal. 

A **measurement** is not parameter. 

A **measuring instrument** is a helpful, precanned  tool shipped with Thunderjar. A measuring instrument returns data of any shape. This data can be turning into **metrics** - a metric is always a number or a boolean. 





### Measurements 

Measuring occurs after the postrun image is created. 

### Measuring containers 

The measurements occur **inside** the postrun image, they're esessentially scripts in their own right. 

After the postrun image is serialised and saved, it is started again as a **measuring container** to then get the measurments.




## Execution statuses

**Failed container run** - if an individual container run exits non-zero for any reason, it is considered _failed_

- Common non-zero reaons are:
    - Rate limited
    - Trust/permissions issues ('workspace not trusted)
    - Network issues
    - Bad API key



## Presets and Helpers

### Presets

Presets are functions that return a whole parameter declaration, ready-made.

You configure them with a few options, and wrap the result in its `declareX` function.

- `codeStateGitCheckout`: a code state from a git repository, at a commit, branch or tag
- `claudeCode`, `copilot`, `opencode`: a harness for that agent, at a given version

```ts
export default declareHarness(opencode({ version: "1.19.5" }));


### Fragment helpers

Fragment helpers are functions that return a piece of Dockerfile text: an apply function string, or part of one. You use them inside your own `applyParameter`, when writing a declaration by hand.

- `writeFile`: writes a file into the image
- `writeModel`: writes the model ID to `/thunderjar/model.txt`
- `writePrompt`: writes the prompt to `/thunderjar/prompt.txt`
- `writeRunScript`: writes the script that runs the agent, `/thunderjar/thunderjar-run.sh`

```ts
applyParameter: () => writePrompt("Create isPrime.ts, exporting isPrime(n: number): boolean, and implement it."),
```

Presets are built from fragment helpers: `claudeCode`'s `applyParameter` uses `writeModel` and `writeRunScript`.


## Harness collectors 

Harness implementation details are different enough that we need to have _collection_ functions to pull data out into a standardised format for thuderjar. 

Each harness model pair needs to implement all the collectors. 

There are two kind of collection functions 
### Record time collectors

These are run after the harness model process exits.

### Measurement time collectors

These run inside a measuring container.