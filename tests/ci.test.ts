import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("ci", () => {
  it("runs npm ci, tsc, tests, and the production build on push and pull request", () => {
    const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
    expect(workflow).toMatch(/push/);
    expect(workflow).toMatch(/pull_request/);
    expect(workflow).toMatch(/npm ci/);
    expect(workflow).toMatch(/tsc --noEmit/);
    expect(workflow).toMatch(/npm test/);
    expect(workflow).toMatch(/npm run build/);
  });

  it("does not disable a missing eslint rule in App", () => {
    const source = readFileSync("client/App.tsx", "utf8");
    expect(source).not.toContain("eslint-disable");
  });
});
