import { declareTestCase } from "thunderjar";

// Copilot on OpenRouter's free router: it needs no credit, only OPENROUTER_API_KEY. A pair is a
// harness folder, then the model ID its agent is given.
export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["thunderjar-start"],
  promptSet: ["none"],
  harnessModel: ["copilot-1.0.105/openrouter/free"],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 1,
});
