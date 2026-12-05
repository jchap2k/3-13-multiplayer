import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function atLeast(version: string, major: number, minor: number, patch: number): boolean {
  const [maj, min, pat] = version.split(".").map(Number);
  if (maj !== major) return maj > major;
  if (min !== minor) return min > minor;
  return pat >= patch;
}

describe("ws advisory", () => {
  it("uses a ws build patched for unbounded automatic pongs", () => {
    const installed = JSON.parse(readFileSync("node_modules/ws/package.json", "utf8")).version as string;
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
      packages: { "node_modules/ws": { version: string } };
    };
    const locked = lock.packages["node_modules/ws"].version;
    expect(atLeast(installed, 8, 23, 0)).toBe(true);
    expect(locked).toBe(installed);
  });
});
