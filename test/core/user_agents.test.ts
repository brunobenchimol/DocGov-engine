import { describe, expect, it } from "bun:test";
import { VERSION } from "../../src/constants/meta.ts";
import { GITHUB_API_USER_AGENT, PORTAL_USER_AGENT } from "../../src/config/user_agents.ts";

describe("ADR-E12 — Perfis HTTP User-Agent sem versão semver do motor", () => {
  it("deve exportar PORTAL_USER_AGENT e GITHUB_API_USER_AGENT definidos, não-vazios e sem espaços de borda", () => {
    expect(typeof PORTAL_USER_AGENT).toBe("string");
    expect(PORTAL_USER_AGENT.length).toBeGreaterThan(20);
    expect(PORTAL_USER_AGENT).toBe(PORTAL_USER_AGENT.trim());

    expect(typeof GITHUB_API_USER_AGENT).toBe("string");
    expect(GITHUB_API_USER_AGENT.length).toBeGreaterThan(0);
    expect(GITHUB_API_USER_AGENT).toBe(GITHUB_API_USER_AGENT.trim());
  });

  it("deve manter formato canônico esperado para portais e API do GitHub", () => {
    expect(PORTAL_USER_AGENT.startsWith("Mozilla/5.0 ")).toBe(true);
    expect(GITHUB_API_USER_AGENT).toBe("docgov-engine");
  });

  it("não deve embutir versão semver do motor (v?X.Y ou VERSION) em nenhum User-Agent", () => {
    expect(PORTAL_USER_AGENT).not.toContain(VERSION);
    expect(GITHUB_API_USER_AGENT).not.toContain(VERSION);

    expect(GITHUB_API_USER_AGENT).not.toMatch(/v?\d+\.\d+/);
    expect(PORTAL_USER_AGENT).not.toMatch(/docgov-engine/i);
    expect(PORTAL_USER_AGENT).not.toMatch(/docgov-engine[\/\s]*v?\d+\.\d+/i);
  });
});
