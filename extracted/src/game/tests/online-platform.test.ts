// @vitest-environment node
import { createHash, scryptSync } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  randomHex,
  randomUnit,
  sha256Hex,
  hashPassword,
  verifyPassword,
} from "../online/platform";

describe("platform", () => {
  it("randomHex has the requested length", () => {
    expect(randomHex(32)).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex(6)).toMatch(/^[0-9a-f]{12}$/);
  });
  it("randomUnit stays in [0,1)", () => {
    for (let i = 0; i < 1000; i++) {
      const v = randomUnit();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it("sha256Hex matches node", () => {
    expect(sha256Hex("abc")).toBe(
      createHash("sha256").update("abc").digest("hex"),
    );
  });
  it("verifies a password hashed by the OLD node scrypt format", () => {
    const salt = "00112233445566778899aabbccddeeff";
    const old = `${salt}:${scryptSync("motdepasse1", salt, 32).toString("hex")}`;
    expect(verifyPassword("motdepasse1", old)).toBe(true);
    expect(verifyPassword("mauvais-mdp", old)).toBe(false);
  });
  it("round-trips its own hashes", () => {
    const h = hashPassword("motdepasse1");
    expect(h).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(verifyPassword("motdepasse1", h)).toBe(true);
  });
  it("rejects malformed stored hashes", () => {
    expect(verifyPassword("motdepasse1", "garbage")).toBe(false);
    expect(verifyPassword("motdepasse1", "aa:bb")).toBe(false);
  });
});
