/* oxlint-disable thunderjar/no-ambient-nondeterminism -- allowlisted until it takes its services: see scripts/oxlint/README.md */
import { createRoot } from "react-dom/client";
import type { ViewConfig } from "./dataSource.ts";
import { ErrorBoundary, Failure } from "./ErrorBoundary.tsx";

const root = createRoot(document.getElementById("root")!);

// App is imported dynamically, so that an error as its modules load, e.g. one that reaches for
// Node's `process`, is shown rather than leaving the page blank. The boundary catches the rest.
// view-config.json says where the data is: `thunderjar view`'s API, or Supabase.
Promise.all([import("./App.tsx"), import("./dataSource.ts"), fetch("./view-config.json").then((res) => res.json() as Promise<ViewConfig>)]).then(
  ([{ App }, { DataSourceContext, dataSourceFor }, config]) =>
    root.render(
      <ErrorBoundary>
        <DataSourceContext value={dataSourceFor(config)}>
          <App />
        </DataSourceContext>
      </ErrorBoundary>,
    ),
  (error) => root.render(<Failure error={error} />),
);
