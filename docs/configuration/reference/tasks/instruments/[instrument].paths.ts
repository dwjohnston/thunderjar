// One page per built-in instrument, from the @docs comments in src/instruments: they're
// declareMeasurement's presets. See ../[page].paths.ts for the index.
import { instrumentPages } from "./instrumentPages.ts";

export default {
  paths() {
    return instrumentPages().map(({ name, markdown }) => ({
      params: { instrument: name },
      content: `# ${name}\n\n<AiPlaceholder />\n\nA built-in [instrument](../instruments) for a [measurement](../measurement).\n\n${markdown}`,
    }));
  },
};
