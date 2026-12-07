import { describe, expect, it } from "vitest";
import { createMetaGraphError } from "@/lib/meta/graph";

describe("createMetaGraphError", () => {
  it("keeps the Meta message first and appends the user message, subcode and trace id", () => {
    const error = createMetaGraphError({ message: "Invalid parameter", error_user_title: "Budget trop bas", error_user_msg: "Le budget minimum est de 1,00 AUD.", error_subcode: 1885272, fbtrace_id: "AbC123" }, 400, "fallback");
    expect(error.message).toBe("Invalid parameter — Budget trop bas — Le budget minimum est de 1,00 AUD. — (subcode 1885272) — [fbtrace_id: AbC123]");
  });
  it("stays unchanged when Meta gives no extra detail", () => {
    expect(createMetaGraphError({ message: "Invalid parameter" }, 400, "fallback").message).toBe("Invalid parameter");
  });
  it("still maps expired tokens to an authentication error", () => {
    const error = createMetaGraphError({ message: "Error validating access token", code: 190, type: "OAuthException" }, 400, "fallback");
    expect(error.name).toBe("MetaAuthenticationError");
  });
});
