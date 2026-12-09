import { describe, expect, it } from "vitest";
import { fitTiles } from "./fit";

describe("fitTiles", () => {
  it("shows every tile when they all fit", () => {
    expect(fitTiles(556, 8)).toEqual({ shown: 8, hidden: 0 }); // 8×66 + 7×4
  });

  it("gives up one slot to the +N button when they don't", () => {
    expect(fitTiles(555, 8)).toEqual({ shown: 6, hidden: 2 });
  });

  it("with room for one tile or less, shows just the button", () => {
    expect(fitTiles(66, 8)).toEqual({ shown: 0, hidden: 8 });
    expect(fitTiles(0, 8)).toEqual({ shown: 0, hidden: 8 });
  });

  it("no days, nothing to show", () => {
    expect(fitTiles(300, 0)).toEqual({ shown: 0, hidden: 0 });
  });
});
