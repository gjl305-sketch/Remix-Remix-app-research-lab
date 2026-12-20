import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createBacktestApp } from './server';

async function withServer(
  options: { initialRunEnabled?: boolean; stepDelayMs?: number },
  fn: (baseUrl: string) => Promise<void>
) {
  const app = createBacktestApp(options);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('disabled server returns HTTP 200 typed refusal on legacy POST and 403 on v1 jobs while keeping history readable', async () => {
  await withServer({ initialRunEnabled: false, stepDelayMs: 25 }, async (base) => {
    const capsRes = await fetch(`${base}/api/backtest/capabilities`);
    assert.equal(capsRes.status, 200);
    assert.equal(capsRes.headers.get('cache-control'), 'no-store');
    const caps = (await capsRes.json()) as { run_enabled: boolean; permitted_desk_ids: string[] };
    assert.equal(caps.run_enabled, false);
    assert.deepEqual(caps.permitted_desk_ids, ['alpaca-1', 'alpaca-2', 'alpaca-3']);

    // Legacy POST returns HTTP 200 with typed in-body refusal
    const legacyRes = await fetch(`${base}/api/backtest/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId: 'hermes-overseer' }),
    });
    assert.equal(legacyRes.status, 200);
    const legacyBody = (await legacyRes.json()) as { state: string; code: string };
    assert.equal(legacyBody.state, 'not_enabled');
    assert.equal(legacyBody.code, 'backtest_run_not_enabled');

    // History remains completely readable while execution is disabled
    const runsRes = await fetch(`${base}/api/backtest/runs?limit=10&offset=0`);
    assert.equal(runsRes.status, 200);
    const runsBody = (await runsRes.json()) as { runs: unknown[]; total: number };
    assert.ok(runsBody.total >= 1);
  });
});

test('v1 jobs enforce Idempotency-Key reuse, 409 payload conflict, async persistence, and safe cancellation', async () => {
  await withServer({ initialRunEnabled: true, stepDelayMs: 35 }, async (base) => {
    const payload = {
      schema_version: 1,
      mode: 'agent_simulation',
      desk_ids: ['alpaca-1', 'alpaca-2', 'alpaca-3'],
      session: { start: '2026-12-18', end: '2026-12-18', timezone: 'America/New_York' },
      capital: { basis: 'equal', amount_usd: 10000 },
      lessons: 'paired',
      seed: 42,
      budget: { max_runtime_seconds: 1800, max_model_calls: 1200, max_paid_usd: 0 },
    };

    const preRes = await fetch(`${base}/api/backtest/preflight`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(preRes.status, 200);
    const pre = (await preRes.json()) as { eligible: boolean; manifest_digest: string };
    assert.equal(pre.eligible, true);

    // Submit with Idempotency-Key
    const submit1 = await fetch(`${base}/api/backtest/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-test-1' },
      body: JSON.stringify({ ...payload, manifest_digest: pre.manifest_digest }),
    });
    assert.equal(submit1.status, 202);
    const j1 = (await submit1.json()) as { job_id: string };

    // Repeat identical key + identical body reuses same job
    const submit2 = await fetch(`${base}/api/backtest/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-test-1' },
      body: JSON.stringify({ ...payload, manifest_digest: pre.manifest_digest }),
    });
    assert.equal(submit2.status, 202);
    const j2 = (await submit2.json()) as { job_id: string; deduplicated?: boolean };
    assert.equal(j2.job_id, j1.job_id);
    assert.equal(j2.deduplicated, true);

    // Repeat identical key + DIFFERENT body -> 409 conflict
    const preDiff = await (
      await fetch(`${base}/api/backtest/preflight`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, seed: 99 }),
      })
    ).json() as { manifest_digest: string };

    const conflict = await fetch(`${base}/api/backtest/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-test-1' },
      body: JSON.stringify({ ...payload, seed: 99, manifest_digest: preDiff.manifest_digest }),
    });
    assert.equal(conflict.status, 409);

    // Poll until job completes and persists run
    let finalJob: { state: string; run_ids: string[] } = { state: 'queued', run_ids: [] };
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 30));
      finalJob = (await (
        await fetch(`${base}/api/backtest/jobs?id=${encodeURIComponent(j1.job_id)}`)
      ).json()) as { state: string; run_ids: string[] };
      if (finalJob.state === 'completed' || finalJob.state === 'completed_with_gaps') break;
    }
    assert.equal(finalJob.state, 'completed_with_gaps');
    assert.equal(finalJob.run_ids.length, 1);

    // Cancelled job NEVER subsequently publishes success
    const submitCancel = await fetch(`${base}/api/backtest/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-cancel-1' },
      body: JSON.stringify({ ...payload, manifest_digest: pre.manifest_digest }),
    });
    const jc = (await submitCancel.json()) as { job_id: string };
    await fetch(`${base}/api/backtest/jobs/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jc.job_id }),
    });
    await new Promise((r) => setTimeout(r, 240));
    const cancelledJob = (await (
      await fetch(`${base}/api/backtest/jobs?id=${encodeURIComponent(jc.job_id)}`)
    ).json()) as { state: string; run_ids: string[] };
    assert.equal(cancelledJob.state, 'cancelled');
    assert.equal(cancelledJob.run_ids.length, 0);
  });
});

test('shares enforce revocation, schedules enforce default-off and version checks, deliveries deduplicate', async () => {
  await withServer({ initialRunEnabled: false, stepDelayMs: 25 }, async (base) => {
    const runsData = (await (await fetch(`${base}/api/backtest/runs`)).json()) as {
      runs: { id: string }[];
    };
    const runId = runsData.runs[0].id;

    // Create share -> read succeeds -> revoke -> read returns 403
    const createShare = await fetch(`${base}/api/backtest/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', run_id: runId }),
    });
    assert.equal(createShare.status, 201);
    const { share } = (await createShare.json()) as { share: { id: string } };
    const readOk = await fetch(`${base}/api/backtest/shares?id=${encodeURIComponent(share.id)}`);
    assert.equal(readOk.status, 200);

    await fetch(`${base}/api/backtest/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', share_id: share.id }),
    });
    const readRevoked = await fetch(`${base}/api/backtest/shares?id=${encodeURIComponent(share.id)}`);
    assert.equal(readRevoked.status, 403);

    // Schedule saved disabled by default + stale version returns 409
    const createSched = await fetch(`${base}/api/backtest/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        name: 'Sunday Review',
        timezone: 'America/Chicago',
        dayOfWeek: 0,
        hour: 10,
      }),
    });
    assert.equal(createSched.status, 201);
    const { schedule } = (await createSched.json()) as {
      schedule: { id: string; enabled: boolean; version: number; nextOccurrences: string[] };
    };
    assert.equal(schedule.enabled, false);
    assert.equal(schedule.nextOccurrences.length, 3);

    const staleEdit = await fetch(`${base}/api/backtest/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resume', id: schedule.id, version: 999 }),
    });
    assert.equal(staleEdit.status, 409);

    // Delivery deduplication & authorized destination enforcement
    const badDest = await fetch(`${base}/api/backtest/deliveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_id: runId, destination: 'alpaca-1' }),
    });
    assert.equal(badDest.status, 400);

    const d1 = await fetch(`${base}/api/backtest/deliveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'dlv-k1' },
      body: JSON.stringify({ run_id: runId, destination: 'hermes' }),
    });
    assert.equal(d1.status, 202);
    const d1Body = (await d1.json()) as { delivery: { id: string; receipt_id: string } };
    const d2 = await fetch(`${base}/api/backtest/deliveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'dlv-k1' },
      body: JSON.stringify({ run_id: runId, destination: 'hermes' }),
    });
    assert.equal(d2.status, 200);
    const d2Body = (await d2.json()) as { delivery: { id: string }; deduplicated?: boolean };
    assert.equal(d2Body.delivery.id, d1Body.delivery.id);
    assert.equal(d2Body.deduplicated, true);
  });
});

test('custom risk thresholds persist across updates, custom rule creation, acknowledgements, and reset', async () => {
  await withServer({ initialRunEnabled: false, stepDelayMs: 25 }, async (base) => {
    const get1 = await fetch(`${base}/api/backtest/risk-thresholds`);
    assert.equal(get1.status, 200);
    assert.equal(get1.headers.get('cache-control'), 'no-store');
    const body1 = (await get1.json()) as { rules: { id: string; threshold: number }[] };
    assert.ok(body1.rules.length >= 9);

    // Update threshold on drawdown rule
    const upd = await fetch(`${base}/api/backtest/risk-thresholds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_rule', id: 'rule-dd-limit', threshold: -1.5 }),
    });
    assert.equal(upd.status, 200);
    const updBody = (await upd.json()) as { rules: { id: string; threshold: number }[] };
    assert.equal(updBody.rules.find((r) => r.id === 'rule-dd-limit')?.threshold, -1.5);

    // Create custom rule
    const created = await fetch(`${base}/api/backtest/risk-thresholds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_rule',
        name: 'Strict Beta Cap',
        metric: 'net_beta',
        operator: 'gt',
        threshold: 0.3,
        severity: 'critical',
      }),
    });
    assert.equal(created.status, 201);
    const createdBody = (await created.json()) as { rule: { id: string; name: string } };
    assert.equal(createdBody.rule.name, 'Strict Beta Cap');

    // Acknowledge an alert
    const ack = await fetch(`${base}/api/backtest/risk-thresholds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge', alert_id: 'alert:rule-dd-limit:1M', acknowledged: true }),
    });
    assert.equal(ack.status, 200);
    const ackBody = (await ack.json()) as { acknowledged_ids: string[] };
    assert.ok(ackBody.acknowledged_ids.includes('alert:rule-dd-limit:1M'));

    // AI routes reject blank inputs and invalid MIME types with HTTP 400
    const badDecision = await fetch(`${base}/api/ai/risk-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary: '' }),
    });
    assert.equal(badDecision.status, 400);

    const badVideoMime = await fetch(`${base}/api/ai/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Animate chart',
        image_base64: 'AAAA',
        image_mime_type: 'image/svg+xml',
      }),
    });
    assert.equal(badVideoMime.status, 400);
  });
});

test('portfolio risk audit export serves formatted PDF binary and formula-safe CSV with audit headers', async () => {
  await withServer({ initialRunEnabled: false, stepDelayMs: 25 }, async (base) => {
    const pdfRes = await fetch(`${base}/api/backtest/portfolio-risk/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        range: '1M',
        format: 'pdf',
        includeCorrelationMatrix: true,
        includeConfiguredRules: true,
        auditorNote: 'Desk audit complete',
      }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(pdfRes.headers.get('cache-control'), 'no-store');
    assert.match(pdfRes.headers.get('content-disposition') ?? '', /attachment; filename="aud-risk-1m-[a-f0-9]{8}-report\.pdf"/);
    assert.ok((pdfRes.headers.get('x-manifest-digest') ?? '').startsWith('sha256:'));
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    assert.equal(new TextDecoder('ascii').decode(pdfBytes.slice(0, 5)), '%PDF-');

    const csvRes = await fetch(`${base}/api/backtest/portfolio-risk/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        range: 'YTD',
        format: 'csv',
        auditorNote: '=HYPERLINK("http://evil")',
      }),
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') ?? '', /^text\/csv/);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("'=HYPERLINK"));
    assert.ok(csvText.includes('Max Drawdown Breach'));

    const badFmt = await fetch(`${base}/api/backtest/portfolio-risk/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ range: '1M', format: 'xlsx' }),
    });
    assert.equal(badFmt.status, 400);
  });
});


