// The services a command is given, built once, in src/main.ts.
import type { Manifest } from "../features/run/types.ts";
import type { Services as AllServices } from "../services/Services.ts";

export type Services = AllServices<Manifest>;
