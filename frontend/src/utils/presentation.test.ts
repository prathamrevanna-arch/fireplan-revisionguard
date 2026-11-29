import { describe, expect, it } from "vitest";
import { readableError } from "./presentation";

describe("readableError", () => {
  it("explains how to configure the missing Agnes key without exposing setup jargon", () => {
    expect(readableError("AGNES_API_KEY is not configured; cannot call Agnes 3.0 Flash."))
      .toBe("AI suggestions are not set up yet. Add your Agnes API key to the repository's .env file, then restart the app server. Keep the key out of GitHub.");
  });
});
