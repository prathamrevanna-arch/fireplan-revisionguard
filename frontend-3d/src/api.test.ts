import { afterEach, describe, expect, it, vi } from "vitest";
import type { LayoutDocument } from "@shared/schema";
import sample from "../../fixtures/layouts/c03_vB.json";
import { api } from "./api";

describe("SafeRev API version uploads", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("assigns a fresh saved-version ID without changing element IDs", async () => {
    const fetchStub = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ layout_version_id: "saved-version", version_label: "B", warnings: [] }),
    });
    vi.stubGlobal("fetch", fetchStub);

    await api.upload("project-1", "B", sample as unknown as LayoutDocument);

    const [, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(payload.layout_document.layout_version_id).not.toBe(sample.layout_version_id);
    expect(payload.layout_document.version_label).toBe("B");
    expect(payload.layout_document.elements.map((element: { id: string }) => element.id))
      .toEqual(sample.elements.map((element) => element.id));
  });
});
