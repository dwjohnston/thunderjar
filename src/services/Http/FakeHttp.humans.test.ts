/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import type { Http } from "./Http";
import { FakeHttp } from "./FakeHttp";
import { describe, expect, it } from "bun:test";

async function todaysWeather(http: Http, city: string): Promise<string> {
    const response = await http.fetch(`https://weather.example/today?city=${city}`, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`No weather for ${city}`);
    const { summary } = (await response.json()) as { summary: string };
    return summary;
}

describe(todaysWeather, () => {
    it("reads the summary from the weather service", async () => {
        const http = new FakeHttp().on("GET", "https://weather.example/today?city=Paris", Response.json({ summary: "sunny" }));

        expect(await todaysWeather(http, "Paris")).toBe("sunny");
        expect(http.requests).toEqual([
            { method: "GET", url: "https://weather.example/today?city=Paris", headers: { accept: "application/json" }, body: undefined },
        ]);
    });

    it("fails when the service has no weather for the city", async () => {
        const http = new FakeHttp().on("GET", "https://weather.example/today?city=Atlantis", new Response("not found", { status: 404 }));

        await expect(todaysWeather(http, "Atlantis")).rejects.toThrow("No weather for Atlantis");
    });
});
