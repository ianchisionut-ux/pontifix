const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');

const file = path.join(__dirname, '../components/sms-gateway-dashboard.tsx');
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const mod = { exports: {} };
vm.runInNewContext(`${compiled}\nmodule.exports.createSmsDashboardRefresh = createSmsDashboardRefresh;`, {
  module: mod,
  exports: mod.exports,
  AbortController,
  require: () => ({}),
});

const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
function harness() {
  const requests = [];
  const snapshots = [];
  const refresh = mod.exports.createSmsDashboardRefresh((config, messages) => snapshots.push({ config, messages }), (url, options) => {
    return new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }));
  });
  function resolvePair(offset, version) {
    requests[offset].resolve({ ok: true, json: async () => ({ version }) });
    requests[offset + 1].resolve({ ok: true, json: async () => [{ version }] });
  }
  return { refresh, requests, snapshots, resolvePair };
}

test('automatic and repeated manual refreshes share one pair of requests', async () => {
  const { refresh, requests, snapshots, resolvePair } = harness();
  const automatic = refresh.refresh(new AbortController().signal);
  const manual = refresh.refresh();
  assert.equal(automatic, manual);
  await flush();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.signal, requests[1].options.signal);
  assert.equal(requests[0].options.cache, 'no-store');
  resolvePair(0, 'first');
  await Promise.all([automatic, manual]);
  assert.equal(snapshots.length, 1);
});

test('one failed endpoint cannot leave its sibling overlapping the next refresh', async () => {
  const { refresh, requests, resolvePair } = harness();
  const current = refresh.refresh();
  const rejection = assert.rejects(current, /Synthetic network failure/);
  await flush();
  requests[0].reject(new Error('Synthetic network failure'));
  await flush();
  assert.equal(refresh.refresh(), current);
  assert.equal(requests.length, 2);
  requests[1].resolve({ ok: true, json: async () => [] });
  await rejection;
  const next = refresh.refresh();
  await flush();
  assert.equal(requests.length, 4);
  resolvePair(2, 'recovered');
  await next;
});

test('pairing or stopping waits for an old response and then fetches a fresh snapshot', async () => {
  const { refresh, requests, snapshots, resolvePair } = harness();
  const beforeAction = refresh.refresh();
  await flush();
  const afterAction = refresh.afterAction();
  assert.equal(requests.length, 2);
  resolvePair(0, 'before-action');
  await beforeAction;
  await flush();
  assert.equal(requests.length, 4);
  resolvePair(2, 'after-action');
  await afterAction;
  assert.equal(snapshots.at(-1).config.version, 'after-action');
});

test('polling AbortSignal cancels both reads and prevents stale state updates', async () => {
  const { refresh, requests, snapshots, resolvePair } = harness();
  const controller = new AbortController();
  const current = refresh.refresh(controller.signal);
  await flush();
  controller.abort();
  assert.ok(requests.every(request => request.options.signal.aborted));
  resolvePair(0, 'aborted');
  await current;
  assert.equal(snapshots.length, 0);
});

test('unmount aborts manual reads and prevents a late action from restarting them', async () => {
  const { refresh, requests, snapshots, resolvePair } = harness();
  const current = refresh.refresh();
  await flush();
  const afterAction = refresh.afterAction();
  refresh.abort();
  assert.ok(requests.every(request => request.options.signal.aborted));
  resolvePair(0, 'unmounted');
  await Promise.all([current, afterAction]);
  assert.equal(requests.length, 2);
  assert.equal(snapshots.length, 0);
  refresh.resume();
  const resumed = refresh.refresh();
  await flush();
  resolvePair(2, 'remounted');
  await resumed;
  assert.equal(snapshots[0].config.version, 'remounted');
});
