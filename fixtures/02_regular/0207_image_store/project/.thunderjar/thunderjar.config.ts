import { declareConfig, sqliteStore } from "thunderjar";

export default declareConfig({
  project: "fixture-0207",
  imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
  runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }),
});
