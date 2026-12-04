const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const routes = [
  '/sonerie',
  '/sonerie?from=installed-app',
  '/sonerie/acces/old-code',
  '/sonerie/manifest.webmanifest',
  '/chat',
  '/chat/login',
  '/dashboard/chat-intern',
  '/dashboard/chat-intern/conversation',
  '/sms',
  '/sms/settings',
  '/dashboard',
  '/dashboard/bransamente',
  '/dashboard/contabilitate',
  '/',
  '/politica-de-confidentialitate',
  '/chat-removed.html',
  '/sonerie-removed.html',
  '/sonerie-other',
  '/chatty',
  '/dashboard/chat-internal',
];

function worker(file, rejectPath = null) {
  const listeners = new Map();
  const state = { navigations: [], skipWaiting: 0, claims: 0, unregisters: 0, matches: [] };
  const windows = routes.map(route => ({
    url: `https://elmont.example.test${route}`,
    navigate(target) {
      state.navigations.push({ from: route, target });
      if (route === rejectPath) return Promise.reject(new Error('Synthetic closed client'));
      return Promise.resolve(this);
    },
  }));
  const clientApi = {
    async matchAll(options) { state.matches.push(options); return windows; },
    async claim() { state.claims++; },
  };
  const self = {
    addEventListener(name, handler) {
      assert.equal(listeners.has(name), false, `duplicate ${name} handler`);
      listeners.set(name, handler);
    },
    async skipWaiting() { state.skipWaiting++; },
    registration: { async unregister() { state.unregisters++; return true; } },
    clients: clientApi,
  };
  const filename = path.join(__dirname, '../public', file);
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { self, clients: clientApi, URL }, { filename });

  async function activate() {
    const pending = [];
    const handler = listeners.get('activate');
    assert.equal(typeof handler, 'function');
    handler({ waitUntil(promise) { pending.push(promise); } });
    assert.equal(pending.length, 1, 'activation work is kept alive');
    await Promise.all(pending);
    assert.equal(state.matches.length, 1);
    assert.equal(state.matches[0].type, 'window');
    assert.equal(state.matches[0].includeUncontrolled, true);
  }
  return { listeners, state, activate };
}

function expectedNavigations(file) {
  const result = routes.filter(route => new URL(`https://elmont.example.test${route}`).pathname === '/sonerie'
    || new URL(`https://elmont.example.test${route}`).pathname.startsWith('/sonerie/'))
    .map(from => ({ from, target: '/sonerie-removed.html' }));
  if (file === 'retired-worker.js') {
    result.push(...['/chat', '/chat/login', '/dashboard/chat-intern', '/dashboard/chat-intern/conversation']
      .map(from => ({ from, target: '/chat-removed.html' })));
  }
  return result;
}

for (const file of ['retired-worker.js', 'app-sw.js']) {
  test(`${file} navigates only its retired app routes, leaving SMS, dashboard and public pages alone`, async () => {
    const instance = worker(file);
    await instance.activate();
    assert.deepEqual(instance.state.navigations, expectedNavigations(file));
    assert.equal(instance.state.unregisters, file === 'retired-worker.js' ? 1 : 0);
  });

  test(`${file} continues after one client rejects navigation`, async () => {
    const instance = worker(file, '/sonerie');
    await assert.doesNotReject(instance.activate());
    assert.deepEqual(instance.state.navigations, expectedNavigations(file));
    assert.equal(instance.state.unregisters, file === 'retired-worker.js' ? 1 : 0);
  });
}

test('the general app worker keeps its PWA lifecycle and has no retired Sonerie push handlers', async () => {
  const instance = worker('app-sw.js');
  const install = instance.listeners.get('install');
  assert.equal(typeof install, 'function');
  await install({});
  await instance.activate();
  assert.equal(instance.state.skipWaiting, 1);
  assert.equal(instance.state.claims, 1);
  assert.equal(instance.state.unregisters, 0);
  assert.equal(typeof instance.listeners.get('fetch'), 'function');
  assert.equal(instance.listeners.has('push'), false);
  assert.equal(instance.listeners.has('notificationclick'), false);
});
