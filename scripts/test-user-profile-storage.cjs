const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const zod = require('zod');

// All database, authentication and crypto dependencies are synthetic; no real
// credentials, database or production requests are used by these checks.
function loadModule(relativePath, dependencies) {
  const file = path.join(__dirname, '..', relativePath);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    require(id) {
      if (id === 'zod') return zod;
      if (id === 'next/server') return {
        NextResponse: { json(body, options) { return { body, status: options?.status || 200 }; } },
      };
      if (Object.hasOwn(dependencies, id)) return dependencies[id];
      throw new Error(`Unexpected dependency: ${id}`);
    },
  }, { filename: file });
  return mod.exports;
}

test('profile storage initializes only the legacy profile table and shares its promise', async () => {
  const statements = [];
  const api = loadModule('lib/user-profile-storage.ts', {
    '@/lib/prisma': { prisma: { $executeRawUnsafe: async sql => { statements.push(sql); return 0; } } },
  });
  const first = api.ensureUserProfileStorage();
  const concurrent = api.ensureUserProfileStorage();
  assert.equal(first, concurrent);
  await Promise.all([first, concurrent]);
  await api.ensureUserProfileStorage();
  assert.equal(statements.length, 2);
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS "InternalChatProfile"/);
  assert.match(statements[1], /CREATE INDEX IF NOT EXISTS "InternalChatProfile_business_idx"/);
  assert.doesNotMatch(statements.join('\n'), /InternalChat(?:Message|Receipt|Signal|PushSubscription)|DROP|TRUNCATE/);
});

test('failed profile initialization can retry without changing existing rows', async () => {
  let attempts = 0;
  const statements = [];
  const api = loadModule('lib/user-profile-storage.ts', {
    '@/lib/prisma': { prisma: { $executeRawUnsafe: async sql => {
      statements.push(sql);
      if (++attempts === 1) throw new Error('Synthetic initialization failure');
      return 0;
    } } },
  });
  await assert.rejects(api.ensureUserProfileStorage());
  await api.ensureUserProfileStorage();
  assert.equal(attempts, 3);
  assert.doesNotMatch(statements.join('\n'), /INSERT|UPDATE "|DELETE FROM|DROP|TRUNCATE/);
});

function adminHarness(file) {
  const state = { profileChecks: 0, statements: [], updates: [] };
  const admin = { userId: 'admin-a', businessId: 'business-a', email: 'admin@example.test' };
  const prisma = {
    $queryRaw: async (strings, ...values) => {
      state.statements.push({ sql: strings.join('?'), values });
      return [{ id: 'existing', email: 'existing@example.test', role: 'STAFF', displayName: 'Existing name', disabledAt: null }];
    },
    $executeRaw: async (strings, ...values) => { state.statements.push({ sql: strings.join('?'), values }); return 1; },
    user: {
      findUnique: async () => null,
      findFirst: async () => ({ id: 'existing', email: 'existing@example.test', role: 'STAFF' }),
      create: async ({ data }) => ({ id: 'new-user', email: data.email, role: data.role }),
      update: async args => { state.updates.push(args); return {}; },
    },
  };
  const api = loadModule(file, {
    '@/lib/prisma': { prisma },
    '@/lib/user-profile-storage': { ensureUserProfileStorage: async () => { state.profileChecks++; } },
    '@/lib/user-administration': { requireUserAdministrator: async () => admin, ensureUserAdministrationStorage: async () => {} },
    bcryptjs: { hash: async () => 'synthetic-hash' },
    crypto: { randomBytes: length => Buffer.alloc(length, 1) },
  });
  return { api, state };
}

test('admin reads preserve legacy display names and creation writes the same profile contract', async () => {
  const { api, state } = adminHarness('app/api/admin/users/route.ts');
  const listed = await api.GET();
  assert.equal(listed.body.users[0].displayName, 'Existing name');
  assert.match(state.statements[0].sql, /LEFT JOIN "InternalChatProfile"/);
  assert.ok(state.statements[0].values.includes('business-a'));
  const created = await api.POST({ json: async () => ({ email: 'NEW@example.test', displayName: 'New name', role: 'STAFF' }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.user.displayName, 'New name');
  assert.equal(created.body.user.email, 'new@example.test');
  assert.equal(state.profileChecks, 2);
  assert.match(state.statements[1].sql, /INSERT INTO "InternalChatProfile"/);
  assert.ok(state.statements[1].values.includes('New name'));
  assert.doesNotMatch(state.statements.map(item => item.sql).join('\n'), /InternalChat(?:Message|Receipt|Signal|PushSubscription)/);
});

test('admin edits keep using profile-only initialization and existing displayName fields', async () => {
  const { api, state } = adminHarness('app/api/admin/users/[id]/route.ts');
  const result = await api.PATCH({ json: async () => ({ action: 'edit', email: 'edited@example.test', displayName: 'Edited name', role: 'STAFF' }) }, { params: Promise.resolve({ id: 'existing' }) });
  assert.equal(result.status, 200);
  assert.equal(state.profileChecks, 1);
  assert.equal(state.updates[0].where.id, 'existing');
  assert.match(state.statements[0].sql, /INSERT INTO "InternalChatProfile"/);
  assert.ok(state.statements[0].values.includes('business-a'));
  assert.ok(state.statements[0].values.includes('Edited name'));
});

test('business badges query only customer messages, quotes and DEER; fallback creates no chat storage', async () => {
  const state = { queries: [], quoteChecks: 0, messageChecks: 0, deerChecks: 0 };
  const api = loadModule('app/api/business/notification-counts/route.ts', {
    '@/lib/auth': { auth: async () => ({ businessId: 'business-a', userId: 'admin-a', role: 'SUPER_ADMIN' }) },
    '@/lib/prisma': { prisma: { $queryRaw: async (strings, ...values) => {
      state.queries.push({ sql: strings.join('?'), values });
      if (state.queries.length === 1) throw { code: '42P01' };
      return [{ offers: 2n, messages: 3n, deer: 4n }];
    } } },
    '@/lib/ensure-quote-storage': { ensureQuoteStorage: async () => { state.quoteChecks++; } },
    '@/lib/ensure-message-storage': { ensureMessageStorage: async () => { state.messageChecks++; } },
    '@/lib/deer-borderou': { ensureDeerBorderouStorage: async () => { state.deerChecks++; } },
    '@/lib/deer-borderou-shared': { DATR_EMAIL_FILENAME_PATTERN: 'synthetic-pattern' },
  });
  const result = await api.GET();
  assert.equal(result.body.needsOperatorCount, 3);
  assert.equal(result.body.newOffersCount, 2);
  assert.equal(result.body.deerDocumentsCount, 4);
  assert.equal(Object.hasOwn(result.body, 'internalChatCount'), false);
  assert.equal(state.quoteChecks, 1);
  assert.equal(state.messageChecks, 1);
  assert.equal(state.deerChecks, 1);
  assert.match(state.queries[0].sql, /FROM "DeerBorderou"/);
  assert.ok(state.queries.every(item => item.values.includes('business-a')));
  assert.doesNotMatch(state.queries.map(item => item.sql).join('\n'), /InternalChat/);
});

for (const role of ['STAFF', 'OWNER']) {
  test(`${role} badges never initialize or query DEER, and keep the response contract`, async () => {
    const queries = [];
    const api = loadModule('app/api/business/notification-counts/route.ts', {
      '@/lib/auth': { auth: async () => ({ businessId: 'business-b', userId: 'user-b', role }) },
      '@/lib/prisma': { prisma: { $queryRaw: async (strings, ...values) => {
        queries.push({ sql: strings.join('?'), values });
        return [{ offers: 7n, messages: 8n, deer: 999n }];
      } } },
      '@/lib/ensure-quote-storage': { ensureQuoteStorage: async () => {} },
      '@/lib/ensure-message-storage': { ensureMessageStorage: async () => {} },
      get '@/lib/deer-borderou'() { throw new Error('Loading DEER storage is forbidden for this role'); },
      '@/lib/deer-borderou-shared': { DATR_EMAIL_FILENAME_PATTERN: 'synthetic-pattern' },
    });
    const result = await api.GET();
    assert.equal(result.status, 200);
    assert.equal(result.body.needsOperatorCount, 8);
    assert.equal(result.body.newOffersCount, 7);
    assert.equal(result.body.unseenConfirmationsCount, 0);
    assert.equal(result.body.deerDocumentsCount, 0);
    assert.equal(queries.length, 1);
    assert.doesNotMatch(queries[0].sql, /DeerBorderou/);
    assert.ok(queries[0].values.every(value => value === 'business-b'));
  });
}
