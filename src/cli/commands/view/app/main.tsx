// The browser's composition root: the only file of the app that reaches the network or the clock.
// It builds the data source view-config.json names, and gives it to the app.
import { createRoot } from "react-dom/client";
import type { ViewConfig } from "../../../../domain/viewData.ts";
import type { Clock } from "../../../../services/Clock/Clock.ts";
import type { Http } from "../../../../services/Http/Http.ts";
import { ErrorBoundary, Failure } from "./ErrorBoundary.tsx";

const root = createRoot(document.getElementById("root")!);

const http: Http = { fetch: (url, init) => fetch(url, init) };
const clock: Pick<Clock, "now"> = { now: () => Date.now() };

// App is imported dynamically, so that an error as its modules load, e.g. one that reaches for
// Node's `process`, is shown rather than leaving the page blank. The boundary catches the rest.
// view-config.json says where the data is: `thunderjar view`'s API, or Supabase.
Promise.all([
  import("./App.tsx"),
  import("./dataSource.ts"),
  import("../../../../services/RunDataStore/supabaseReader.ts"),
  http.fetch("./view-config.json").then((res) => res.json() as Promise<ViewConfig>),
]).then(
  ([{ App }, { DataSourceContext, apiDataSource, cachedDataSource, readerDataSource }, { createSupabaseReader }, config]) => {
    const source = config.source === "supabase" ? readerDataSource(createSupabaseReader(config, http)) : apiDataSource(http);
    root.render(
      <ErrorBoundary>
        <DataSourceContext value={cachedDataSource(source, clock)}>
          <App />
        </DataSourceContext>
      </ErrorBoundary>,
    );
  },
  (error) => root.render(<Failure error={error} />),
);
