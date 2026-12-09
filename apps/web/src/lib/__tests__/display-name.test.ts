// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDisplayName } from "../display-name";

describe("resolveDisplayName (P15/S7)", () => {
  it("blank names resolve to Player, never email", () => {
    expect(resolveDisplayName(null, null)).toBe("Player");
    expect(resolveDisplayName(undefined, undefined)).toBe("Player");
    expect(resolveDisplayName("", "")).toBe("Player");
    expect(resolveDisplayName("   ", "   ")).toBe("Player");
    expect(resolveDisplayName("\t\n", "")).toBe("Player");

    expect(resolveDisplayName("  Alice  ", "Ignored")).toBe("Alice");
    expect(resolveDisplayName("   ", "  Bob  ")).toBe("Bob");
    expect(resolveDisplayName(null, "Cara")).toBe("Cara");
  });

  it("getServerSession uses resolveDisplayName and returns Player instead of email when names are blank", async () => {
    const originalDbUrl = process.env.DATABASE_URL;
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
    delete process.env.VERCEL_ENV;

    vi.resetModules();
    vi.doMock("../auth", () => ({
      getAuth: () => ({
        api: {
          getSession: async () => ({
            user: {
              id: "user-blank-1",
              email: "private.person@example.com",
              name: "   ",
              displayName: "",
              image: null,
              plan: "free",
              role: "user",
            },
          }),
        },
      }),
    }));

    try {
      const { getServerSession } = await import("../session");
      const session = await getServerSession(new Headers());
      expect(session).toEqual({
        id: "user-blank-1",
        email: "private.person@example.com",
        displayName: "Player",
        image: null,
        plan: "free",
        role: "user",
      });
      expect(session?.displayName).not.toContain("@");
    } finally {
      vi.doUnmock("../auth");
      vi.resetModules();
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
      if (originalVercelEnv === undefined) {
        delete process.env.VERCEL_ENV;
      } else {
        process.env.VERCEL_ENV = originalVercelEnv;
      }
    }
  });
});
