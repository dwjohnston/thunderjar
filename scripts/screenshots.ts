#!/usr/bin/env bun
/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */
/**
 * Screenshots each page of `thunderjar view`, served on fixture 0203's run data store, in light and
 * dark, into screenshots/view/<page>-<theme>.png. The PNGs are committed, so a PR that changes the
 * viewer shows GitHub's image diff for them. Copied from catwalk's scripts/screenshots.ts.
 *
 *   bun run screenshots                 into screenshots/view
 *   bun run screenshots --out <dir>     another output folder
 *   bun run screenshots --chromium <p>  launch that Chromium
 *
 * Fonts differ between machines; `bun run screenshots:docker` runs it in the pinned Playwright image.
 */
import { $ } from "bun";
import { Command } from "commander";
import { chromium, type Page } from "playwright";
import { startViewServer } from "../src/cli/commands/view/view.ts";
import { openStore } from "../src/cli/dataDir.ts";
import { compareHash, groupingsOf } from "../src/cli/commands/view/app/groupings.ts";
import type { TaskRuns } from "../src/cli/commands/view/app/taskRuns.ts";
import { REPO_ROOT, scenario } from "../src/testing/scenario.ts";

const opts = new Command()
  .option("--out <dir>", "output folder", "screenshots/view")
  .option("--chromium <path>", "a Chromium to launch, if Playwright's own isn't installed")
  .parse()
  .opts<{ out: string; chromium?: string }>();
const out = `${REPO_ROOT}/${opts.out}`;

const CALM = `*, *::before, *::after {
  animation: none !important; transition: none !important;
  caret-color: transparent !important; scroll-behavior: auto !important;
}`;

const { store } = await openStore(scenario("0203"));
const server = startViewServer(store, 0);
const api = async <T>(path: string) => (await (await fetch(new URL(path, server.url))).json()) as T;

// One of each page, of the fixture's first execution and first task.
const [execution] = (await api<{ items: { executionId: string }[] }>("/api/executions")).items;
const [task] = await api<{ task: string }[]>("/api/tasks");
if (!execution || !task) throw new Error("Fixture 0203 has no executions or tasks to screenshot.");
const runs = await api<TaskRuns>(`/api/tasks/${encodeURIComponent(task.task)}/runs`);
const groupings = groupingsOf(runs.runs, []);
const taskPage = `#/task/${encodeURIComponent(task.task)}`;
const compare = groupings.length >= 2 ? compareHash(task.task, groupings.slice(0, 2)) : undefined;
/** Each screenshot: the page's hash, and what to click once it has loaded, e.g. to open a popover. */
const pages: Record<string, { hash: string; act?: (page: Page) => Promise<void> }> = {
  executions: { hash: "#/" },
  tasks: { hash: "#/tasks" },
  "tasks-expanded": { hash: "#/tasks", act: (page) => page.locator("button.expand").first().click() },
  execution: { hash: `#/executions/${encodeURIComponent(execution.executionId)}` },
  task: { hash: taskPage },
  "task-expanded": { hash: taskPage, act: (page) => page.locator("button.expand").first().click() },
  "task-pool": { hash: taskPage, act: (page) => page.getByRole("button", { name: "Pool Harness · model" }).first().click() },
  "task-filter": { hash: taskPage, act: (page) => page.getByRole("button", { name: "Filter Harness · model" }).click() },
  ...(compare !== undefined && {
    compare: { hash: compare },
    "compare-time": { hash: compare, act: (page) => page.getByText("Time, tokens and cost").click() },
    // Focused, not hovered, so moving the mouse away doesn't close its card.
    "compare-card": { hash: compare, act: (page) => page.locator(".track .letter").first().focus() },
  }),
};

await $`rm -rf ${out}`;
// Rasterised on one thread, a tile at a time, so the same page gives the same pixels every run:
// with several raster threads, blended colours could come out a level apart now and then.
const args = ["--num-raster-threads=1", "--disable-partial-raster", "--disable-gpu", "--force-color-profile=srgb"];
const browser = await chromium.launch(opts.chromium === undefined ? { args } : { args, executablePath: opts.chromium });
const written: string[] = [];
try {
  for (const theme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
      colorScheme: theme,
      locale: "en-US",
      timezoneId: "UTC",
    });
    for (const [name, { hash, act }] of Object.entries(pages)) {
      const page = await ctx.newPage();
      await page.goto(new URL(`/${hash}`, server.url).href);
      await page.waitForLoadState("networkidle");
      await page.addStyleTag({ content: CALM });
      await page.evaluate("document.fonts.ready.then(() => undefined)");
      if (act) {
        // Clicked once transitions are off, then the mouse moved off the page, so no screenshot
        // catches a hover or a transition part way.
        await act(page);
        await page.mouse.move(0, 0);
        await page.waitForLoadState("networkidle");
        await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      }
      const file = `${out}/${name}-${theme}.png`;
      await page.screenshot({ path: file, fullPage: true, animations: "disabled", caret: "hide" });
      written.push(file);
      await page.close();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.stop(true);
}
console.log(`${written.length} screenshots in ${opts.out}`);
