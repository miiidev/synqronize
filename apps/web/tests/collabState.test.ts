import { describe, expect, it } from "vitest";
import { formatPresenceLabel } from "../src/lib/collabState.js";

describe("collabState", () => {
  it("formats presence label cleanly", () => {
    expect(formatPresenceLabel(0, false)).toBe("Offline");
    expect(formatPresenceLabel(0, true)).toBe("1 live");
    expect(formatPresenceLabel(3, true)).toBe("3 live");
  });
});
