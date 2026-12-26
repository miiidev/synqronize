import { describe, expect, it } from "vitest";
import {
  computeWorkloadPercentages,
  parseTeamMembersInput,
} from "../src/lib/sprintView.js";

describe("sprintView helpers", () => {
  it("parses and deduplicates comma-separated team member names", () => {
    expect(parseTeamMembersInput(" Syahmi, Aina , syahmi, Faris , ")).toEqual([
      "Syahmi",
      "Aina",
      "Faris",
    ]);
    expect(parseTeamMembersInput("   ")).toEqual([]);
  });

  it("computes workload percentages safely including zero-hour edge cases", () => {
    expect(computeWorkloadPercentages({ Syahmi: 6, Aina: 4 })).toEqual([
      { name: "Syahmi", hours: 6, pct: 60 },
      { name: "Aina", hours: 4, pct: 40 },
    ]);

    expect(computeWorkloadPercentages({ Syahmi: 0, Aina: 0 })).toEqual([
      { name: "Syahmi", hours: 0, pct: 0 },
      { name: "Aina", hours: 0, pct: 0 },
    ]);
  });
});
