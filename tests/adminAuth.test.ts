import { describe, expect, it, vi } from "vitest";

vi.mock("@/setup/redis.js", () => ({
  redis: {
    scan: vi.fn(),
    mget: vi.fn(),
    status: "ready",
  },
}));

import { isAuthorizedAdminRequest } from "@/modules/admin/service.js";

describe("isAuthorizedAdminRequest", () => {
  it("rejects missing or non-Bearer authorization header", () => {
    expect(isAuthorizedAdminRequest(undefined)).toMatchObject({ ok: false, status: 401 });
    expect(isAuthorizedAdminRequest("Basic abc")).toMatchObject({ ok: false, status: 401 });
  });

  it("rejects wrong token or mismatched length", () => {
    expect(isAuthorizedAdminRequest("Bearer short")).toMatchObject({ ok: false, status: 401 });
    expect(isAuthorizedAdminRequest("Bearer wrong-secret-value-000000000")).toMatchObject({ ok: false, status: 401 });
  });

  it("accepts exact matching Bearer secret", () => {
    expect(isAuthorizedAdminRequest("Bearer test-admin-secret-1234567890")).toEqual({
      ok: true,
      status: 200,
    });
  });
});
