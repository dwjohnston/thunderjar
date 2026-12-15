/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Loading from the data source: what a page shows while it loads, once it has, or if it failed.
import { useEffect, useState } from "react";
import { useDataSource, type ViewDataSource } from "./dataSource.ts";

export type Loaded<T> = { state: "loading" } | { state: "loaded"; data: T } | { state: "error"; message: string };

/** What `load` resolves to, loaded again whenever `key` changes. */
export function useLoaded<T>(load: (source: ViewDataSource) => Promise<T>, key: string): Loaded<T> {
  const source = useDataSource();
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    let current = true;
    setLoaded({ state: "loading" });
    load(source)
      .then((data) => current && setLoaded({ state: "loaded", data }))
      .catch((error: Error) => current && setLoaded({ state: "error", message: error.message }));
    return () => {
      current = false;
    };
    // `load` is a fresh closure each render; `key` says when what it loads has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key]);
  return loaded;
}

export function Pending<T>({ loaded, children }: { loaded: Loaded<T>; children: (data: T) => React.ReactNode }) {
  if (loaded.state === "loading") return <p className="muted">Loading…</p>;
  if (loaded.state === "error") return <p className="error">{loaded.message}</p>;
  return <>{children(loaded.data)}</>;
}
