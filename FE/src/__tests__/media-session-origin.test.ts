import { afterEach, expect, it } from "vitest";
import { resolveMediaUrl, setCachedAccessToken } from "@/lib/api";

afterEach(() => setCachedAccessToken(null));

it("attaches browser media credentials only to the configured media origin", () => {
  setCachedAccessToken("local-fixture-token", "fixture-user");
  const trusted = "/api/v1/assets/media/fixture";
  expect(new URL(resolveMediaUrl(trusted), window.location.origin).searchParams.get("token"))
    .toBe("local-fixture-token");
  const external = "https://media.example.test/api/v1/assets/media/fixture";
  expect(resolveMediaUrl(external)).toBe(external);
});
