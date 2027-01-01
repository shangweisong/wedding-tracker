import { describe, it, expect } from "vitest";
import { resolvePublicTheme } from "./publicTheme.js";
import { lineUnits, longestLine, nameWords } from "./nameFit.js";

const tokens = {
  background: "#ffffff", surface: "#fafafa", accent: "#336699", accentLight: "#99ccee",
  accentDark: "#224466", heading: "#112233", text: "#334455",
};

describe("resolvePublicTheme", () => {
  it("passes the preset themes through", () => {
    for (const theme of ["garden", "chinese", "minimal"]) {
      expect(resolvePublicTheme({ theme })).toEqual({ theme, style: undefined });
    }
  });

  it("falls back to minimal before the wedding loads or for an unknown theme", () => {
    expect(resolvePublicTheme(null).theme).toBe("minimal");
    expect(resolvePublicTheme({ theme: "neon" }).theme).toBe("minimal");
  });

  it("applies a complete custom palette and rejects a partial one", () => {
    const full = resolvePublicTheme({ theme: "custom", theme_tokens: tokens });
    expect(full.theme).toBe("custom");
    expect(full.style).toMatchObject({ "--pg-bg": "#ffffff", "--charcoal": "#112233" });
    const partial = resolvePublicTheme({ theme: "custom", theme_tokens: { ...tokens, text: "red;}" } });
    expect(partial).toEqual({ theme: "minimal", style: undefined });
  });
});

describe("name fitting", () => {
  it("counts CJK characters as double width", () => {
    expect(lineUnits("Wei Ming")).toBe(8);
    expect(lineUnits("伟明")).toBe(4);
    expect(longestLine(["Siew Yong", "& 伟明"])).toBe(9);
  });

  it("puts one word on each line and keeps the ampersand with the next word", () => {
    expect(nameWords("Siew Yong", "Wei Ming")).toEqual(["Siew", "Yong", "& Wei", "Ming"]);
    expect(nameWords("美玲", "伟明")).toEqual(["美玲", "& 伟明"]);
  });
});
