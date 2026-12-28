import { describe, expect, it } from "vitest";
import { runEvaluationHarness } from "@/lib/eval";

describe("Offline Evaluation Benchmark Harness", () => {
  it("passes 100% of deterministic math, grounding, safety, orchestration, data-quality, and export checks", async () => {
    const report = await runEvaluationHarness();
    const failures = report.checks.filter((c) => !c.passed);

    if (failures.length > 0) {
      throw new Error(
        `Evaluation harness failed ${failures.length}/${report.totalChecks} checks:\n` +
          failures.map((f) => `- [${f.id}] ${f.name}: ${f.detail}`).join("\n")
      );
    }

    expect(report.failed).toBe(0);
    expect(report.passed).toBe(report.totalChecks);
    expect(report.passRatePct).toBe(100);
    expect(report.totalChecks).toBeGreaterThanOrEqual(13);
  });
});
