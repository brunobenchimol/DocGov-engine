import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

describe("bootstrap_case — fix shadowing de inProcessCopyStatus", () => {
  const { tempDir, cleanup } = createSuiteTempDir("bootstrap_bg_status");

  afterAll(() => {
    cleanup();
  });

  test("deve propagar status completed corretamente para uploads em background in-process", async () => {
    const caseDir = resolve(tempDir, "caso_bg");
    const uploadsDir = resolve(tempDir, "uploads");
    mkdirSync(caseDir, { recursive: true });
    mkdirSync(uploadsDir, { recursive: true });

    writeFileSync(resolve(uploadsDir, "nota.csv"), "item;valor\n1;100\n", "utf-8");

    const res = await bootstrapCase(caseDir, uploadsDir, { detachedCli: false });
    expect(res.backgroundFiles).toContain("nota.csv");
    expect(res.backgroundCopy.status).toBe("completed");
    const statusJson = JSON.parse(
      readFileSync(resolve(caseDir, "state", "salvaguarda_status.json"), "utf-8")
    );
    expect(statusJson.status).toBe("completed");
  });
});
