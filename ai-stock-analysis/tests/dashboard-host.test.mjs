import test from "node:test";
import assert from "node:assert/strict";
import { isLocalRequest } from "../src/lib/dashboard-host.ts";

test("allows local dashboard hostnames but rejects lookalikes", () => {
  const request = (host) => new Request("http://127.0.0.1/", { headers: { host } });
  assert.equal(isLocalRequest(request("127.0.0.1:3000")), true);
  assert.equal(isLocalRequest(request("localhost:3000")), true);
  assert.equal(isLocalRequest(request("localhost.example.com:3000")), false);
  assert.equal(isLocalRequest(request("192.168.1.1:3000")), false);
});
