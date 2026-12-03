import { expect, it } from "vitest";
import { d1Dashboard } from "../src/d1-dashboard";

it("blocks cross-origin browser requests from the D1 dashboard", () => {
  const response = d1Dashboard();

  expect(response.headers.get("content-security-policy")).toContain(
    "default-src 'self'",
  );
  expect(response.headers.get("content-security-policy")).toContain(
    "connect-src 'self'",
  );
  expect(response.headers.get("content-security-policy")).toContain(
    "img-src 'self' data: blob:",
  );
});
