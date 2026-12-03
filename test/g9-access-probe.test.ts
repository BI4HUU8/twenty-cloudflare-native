import { afterEach, describe, expect, it, vi } from "vitest";
import probe from "../src/g9-access-probe";

const request = (token = "probe-token") =>
  new Request("https://probe.example.test/probe", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: "{}",
  });

afterEach(() => vi.unstubAllGlobals());

describe("G9 Access service probe", () => {
  it("fails closed for unauthorized requests", async () => {
    const response = await probe.fetch(request("wrong"), {
      PROBE_TOKEN: "probe-token",
    });
    expect(response.status).toBe(401);
  });

  it("does not proxy requests to other Workers", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await probe.fetch(request(), {
      PROBE_TOKEN: "probe-token",
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: "external network probes are disabled by network policy",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
