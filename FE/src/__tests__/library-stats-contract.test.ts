import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/v1/library/stats/route";

const mocks = vi.hoisted(() => ({ getAuthUser: vi.fn(), createAuthenticatedClient: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ getAuthUser: mocks.getAuthUser }));
vi.mock("@/lib/server/supabaseAdmin", () => ({ createAuthenticatedClient: mocks.createAuthenticatedClient }));

it("requests exact counts without downloading a paginated row set", async () => {
  const counts = [1900, 11, 2, 1800, 40, 50, 9, 1];
  const queries: Array<Array<[string, string]>> = [];
  const select = vi.fn(() => {
    const filters: Array<[string, string]> = [];
    const count = counts[queries.push(filters) - 1];
    const query = {
      eq(field: string, value: string) {
        filters.push([field, value]);
        return query;
      },
      then(resolve: (result: { count: number; error: null }) => unknown) {
        return Promise.resolve(resolve({ count, error: null }));
      },
    };
    return query;
  });
  mocks.getAuthUser.mockResolvedValue({ id: "fixture-owner", token: "fixture-token" });
  mocks.createAuthenticatedClient.mockReturnValue({ from: () => ({ select }) });

  const response = await GET(new NextRequest("http://localhost/api/v1/library/stats"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    total: 1900,
    by_status: { want_to_consume: 1800, consuming: 40, completed: 50, on_hold: 9, dropped: 1 },
    needs_review: 11,
    unverified: 2,
  });
  expect(select.mock.calls).toEqual(counts.map(() => ["id", { count: "exact", head: true }]));
  expect(queries.map((filters) => filters[0])).toEqual(counts.map(() => ["user_id", "fixture-owner"]));
  expect(queries.slice(1).map((filters) => filters[1])).toEqual([
    ["verification_status", "needs_review"], ["verification_status", "unverified"],
    ...["want_to_consume", "consuming", "completed", "on_hold", "dropped"].map((status) => ["consumption_status", status]),
  ]);
});
