import assert from "node:assert/strict";
import test from "node:test";
import { createCoachServer } from "./coach.mjs";

const accessCode = "sample-only-coach-test-code";
const origin = "https://localhost";
const report = {
  month: "2026-12", asOf: "2026-12-10",
  facts: [
    { id: "limit", label: "Limit", value: 500000, unit: "COP" },
    { id: "spent", label: "Spent", value: 420000, unit: "COP" },
    { id: "remaining", label: "Remaining", value: 80000, unit: "COP" },
    { id: "used", label: "Used", value: 84, unit: "percent" },
    { id: "days", label: "Days", value: 21, unit: "days" },
    { id: "pending", label: "Pending", value: 2, unit: "count" },
  ],
};

async function withCoach(options, run) {
  const server = createCoachServer({ accessCode, allowedOrigins: [origin], ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/coach`;
    await run((body = report, code = accessCode) => fetch(url, {
      method: "POST",
      headers: { Origin: origin, Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("sample mode requires authentication, validates summaries, and caps requests", async () => {
  await withCoach({ simulated: true, maxPerHour: 1 }, async (post) => {
    assert.equal((await post(report, "invalid")).status, 401);
    assert.equal((await post({ ...report, facts: [] })).status, 400);
    const accepted = await post();
    assert.equal(accepted.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal((await accepted.json()).simulated, true);
    assert.equal((await post()).status, 429);
  });
});

test("the Luna contract sends only the cleaned summary and rejects ungrounded answers", async () => {
  let badEvidence = false;
  await withCoach({ apiKey: "fake-api-key", upstreamFetch: async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(body.model, "gpt-6-luna");
    assert.equal(body.store, false);
    assert.deepEqual(JSON.parse(body.input), report);
    const item = { text: "Budget spending is below the limit.", factIds: [badEvidence ? "invented" : "spent"] };
    return Response.json({ output: [{ content: [{ type: "output_text", text: JSON.stringify({ findings: [item], actions: [item] }) }] }] });
  } }, async (post) => {
    const accepted = await post({ ...report, bankBalance: 123, rawNotifications: ["ignored"] });
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).simulated, false);
    badEvidence = true;
    assert.equal((await post()).status, 502);
  });
});

test("simultaneous taps result in only one upstream call", async () => {
  let begin;
  let finish;
  const started = new Promise((resolve) => { begin = resolve; });
  const gate = new Promise((resolve) => { finish = resolve; });
  let calls = 0;
  await withCoach({ apiKey: "fake-api-key", upstreamFetch: async () => {
    calls++;
    begin();
    await gate;
    const item = { text: "Use the remaining budget as the limit.", factIds: ["remaining"] };
    return Response.json({ output: [{ content: [{ type: "output_text", text: JSON.stringify({ findings: [item], actions: [item] }) }] }] });
  } }, async (post) => {
    const first = post();
    try {
      await started;
      assert.equal((await post()).status, 429);
      assert.equal(calls, 1);
    } finally {
      finish();
    }
    assert.equal((await first).status, 200);
  });
});

test("upstream rejection logs the status and known code without exposing the error body", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  await withCoach({ apiKey: "fake-api-key", upstreamFetch: async () => Response.json({
    error: { code: "insufficient_quota", message: "private upstream detail" },
  }, { status: 429 }) }, async (post) => {
    const response = await post();
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "Recommendations unavailable." });
    assert.deepEqual(warn.mock.calls.map(({ arguments: args }) => args), [
      ["[coach] OpenAI rejected the request (429) insufficient_quota"],
    ]);
  });
});
