import { describe, expect, it } from "vitest";
import {
  buildMemberColorMap,
  getMemberColor,
  MEMBER_PALETTE,
  UNASSIGNED_COLOR,
} from "../src/lib/memberColors.js";

describe("memberColors", () => {
  it("assigns a unique palette slot to every member in roster order", () => {
    const map = buildMemberColorMap(["Syahmi", "Aina", "Faris", "aina", " ", "Unassigned"]);
    expect(map.size).toBe(3);
    expect(getMemberColor(map, "Syahmi")).toBe(MEMBER_PALETTE[0]);
    expect(getMemberColor(map, "AINA")).toBe(MEMBER_PALETTE[1]);
    expect(getMemberColor(map, "Faris")).toBe(MEMBER_PALETTE[2]);
    expect(getMemberColor(map, "Unassigned")).toBe(UNASSIGNED_COLOR);
    expect(getMemberColor(map, "Stranger")).toBe(UNASSIGNED_COLOR);
  });

  it("keeps all solid colors distinct, including overflow beyond 8 members", () => {
    const roster = Array.from({ length: 12 }, (_, i) => `Member ${i + 1}`);
    const map = buildMemberColorMap(roster);
    const solids = roster.map((n) => getMemberColor(map, n).solid);
    expect(new Set(solids).size).toBe(12);
    expect(new Set(MEMBER_PALETTE.map((c) => c.solid)).size).toBe(MEMBER_PALETTE.length);
  });
});
