// `thunderjar view`: the command line of the view feature, which it gives the viewer's page.
import { Command, Option } from "commander";
import { DEFAULT_PORT, view } from "../../../features/view/view.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import type { Services } from "../../services.ts";
import page from "./app/index.html";

export function createViewCommand(services: Services): Command {
  return new Command("view")
    .description("Start a local web page for browsing the executions and container runs in the run data store. Runs until stopped.")
    .addOption(dataDirOption())
    .addOption(
      new Option(
        "--supabase",
        "serve only the page, which reads the postgresStore's read-only viewer schema from Supabase as the anon role, with SUPABASE_URL and SUPABASE_ANON_KEY",
      ).conflicts("dataDir"),
    )
    // For working on the viewer itself, via `bun run view:dev`: hidden from users.
    .addOption(new Option("--dev", "rebuild the app and reload the page when its files change").hideHelp())
    .addOption(new Option("--port <port>", "the port to serve on, 0 for any free one").default(DEFAULT_PORT).argParser((value) => {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port: ${value}`);
      return port;
    }))
    .action(
      reportingConfigErrors(services, async ({ port, dataDir, supabase, dev }: { dataDir?: string; port: number; supabase?: boolean; dev?: boolean }) => {
        const exitCode = await view({ port, page, ...(dataDir !== undefined && { dataDir }), ...(supabase !== undefined && { supabase }), ...(dev !== undefined && { dev }) }, services);
        // It was interrupted: quit at once, whatever is still open.
        services.io.exit(exitCode);
      }),
    );
}
