import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcrypt';
const mocks = vi.hoisted(() => ({ createPool: vi.fn(), loadDotenv: vi.fn() }));
vi.mock('mysql2/promise', () => ({ default: { createPool: mocks.createPool } }));
vi.mock('dotenv', () => ({ default: { config: mocks.loadDotenv } }));

function res() {
  return { code: 200, body: undefined,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.body = body; return this; },
    header(name, value) {
      this.headers ??= {};
      this.headers[name] = value;
      return this;
    },
    attachment(filename) {
      this.filename = filename;
      return this;
    }
  };
}
async function route(app, method, path, user, body = {}, id = '11', query = {}) {
  const registered = app.router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]);
  expect(registered, `${method} ${path} is registered`).toBeDefined();
  const response = res();
  const req = { session: { user }, body, headers: {}, params: { id }, query };
  for (const layer of registered.route.stack) {
    let continued = false;
    await layer.handle(req, response, () => { continued = true; });
    if (!continued) break;
  }
  return response;
}
function stubEnv(name, extra = {}) {
  for (const key of Object.keys(process.env)) {
    if (/^(DB_|DEMO_DB_|MYSQL|DATABASE_URL$|RAILWAY_)/.test(key)) vi.stubEnv(key, undefined);
  }
  for (const [key, value] of Object.entries({
    APP_ENV: name, CI: '', NODE_ENV: '', VITEST: '', DEMO_MODE: 'false', BUILD_COMMIT_SHA: '', SESSION_SECRET: name === 'production' ? 'synthetic-only-secret-0123456789-ABCDEF' : '',
    ...(name === 'test' ? {} : { DB_HOST: '127.0.0.1', DB_USER: 'fixture', DB_PASSWORD: 'fixture' }),
    ...extra
  })) vi.stubEnv(key, value);
}
function installPool(name) {
  const database = { dev: 'careerops_dev', qa: 'careerops_qa', demo: 'careerops_demo', production: 'railway' }[name];
  const connection = {
    query: vi.fn(async sql => {
      if (sql === 'SELECT DATABASE() AS db') return [[{ db: database }]];
      if (sql.includes('partial_revokes')) return [[{ partial_revokes: 0 }]];
      if (sql === 'SHOW GRANTS FOR CURRENT_USER') return [[{ grant: "GRANT SELECT, INSERT, UPDATE, DELETE ON `careerops\\_dev`.* TO 'fixture'@'localhost'" }]];
      return [{ insertId: 42 }];
    }), release: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn()
  };
  const pool = { query: vi.fn(async () => [[]]), getConnection: vi.fn(async () => connection), end: vi.fn() };
  mocks.createPool.mockReturnValue(pool);
  return { pool, connection };
}
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('Single-owner LIVE registration and access', () => {
  it.each([undefined, '', 'careerops-secret', 'x'.repeat(64)])('fails production startup before DB access for missing or weak secrets %#', secret => {
    stubEnv('production', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture', SESSION_SECRET: secret });
    return expect(import('../../src/server.js')).rejects.toThrow('SESSION_SECRET').then(() => {
      expect(mocks.createPool).not.toHaveBeenCalled();
    });
  });

  it('uses Secure HttpOnly cookies behind one HTTPS proxy for login, persisted contacts, and logout', async () => {
    stubEnv('production', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool('production');
    const password = 'synthetic-fixture-password';
    const account = { id: 7, email: 'owner-fixture@example.test', full_name: 'Fixture Owner', password_hash: await bcrypt.hash(password, 4) };
    pool.query.mockImplementation(async sql => /FROM users/.test(sql) ? [[account]] : [{ insertId: 42, affectedRows: 1 }]);
    const { app } = await import('../../src/server.js');
    expect(app.get('trust proxy')).toBe(1);
    expect(app.get('trust proxy fn')('127.0.0.1', 1)).toBe(false);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (path, method = 'GET', data, cookie, proto = 'https') => fetch(base + path, {
      method, headers: { 'X-Forwarded-Proto': proto, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {})
    });
    try {
      const login = await request('/api/auth/login', 'POST', { email: account.email, password });
      expect(login.status).toBe(200);
      const setCookie = login.headers.get('set-cookie');
      expect(setCookie).toMatch(/; Secure(?:;|$)/i);
      expect(setCookie).toMatch(/; HttpOnly(?:;|$)/i);
      const cookie = setCookie.split(';')[0];
      expect((await (await request('/api/auth/me', 'GET', undefined, cookie)).json()).user.id).toBe(account.id);
      const contact = { company: 'Fixture Employer', reported_unemployment: 'Yes', notes: 'Fixture notes' };
      expect((await request('/api/contacts', 'POST', contact, cookie)).status).toBe(201);
      expect((await request('/api/contacts/42', 'PUT', contact, cookie)).status).toBe(200);
      expect((await request('/api/contacts/42', 'DELETE', undefined, cookie)).status).toBe(200);
      const logout = await request('/api/auth/logout', 'POST', {}, cookie);
      expect(logout.status).toBe(200);
      expect(logout.headers.get('set-cookie')).toMatch(/; Secure(?:;|$)/i);
      expect(logout.headers.get('set-cookie')).toMatch(/; HttpOnly(?:;|$)/i);
      expect((await request('/api/auth/me', 'GET', undefined, cookie)).status).toBe(401);
      const httpLogin = await request('/api/auth/login', 'POST', { email: account.email, password }, undefined, 'http');
      expect(httpLogin.headers.get('set-cookie')).toBeNull();
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });

  it('keeps DEMO guest sessions usable over HTTP without trusting forwarded headers', async () => {
    stubEnv('demo', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    installPool('demo');
    const { app } = await import('../../src/server.js');
    expect(app.get('trust proxy')).toBe(false);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const me = await fetch(base + '/api/auth/me', { headers: { 'X-Forwarded-Proto': 'https' } });
      expect((await me.json()).user.role).toBe('guest');
      const setCookie = me.headers.get('set-cookie');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).not.toMatch(/; Secure(?:;|$)/i);
      const write = await fetch(base + '/api/contacts', { method: 'POST', headers: { Cookie: setCookie.split(';')[0] } });
      expect(write.status).toBe(403);
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });

  it.each([undefined, { role: 'guest' }, { role: 'admin' }])('denies production registration before any database work %#', async user => {
    stubEnv('production', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool('production');
    const { app } = await import('../../src/server.js');
    pool.getConnection.mockClear();
    for (const body of [{}, { email: 'fixture@example.test', password: 'fixture-password' }]) {
      expect((await route(app, 'post', '/api/auth/register', user, body)).code).toBe(403);
    }
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.getConnection).not.toHaveBeenCalled();
  });

  it('preserves existing password-backed LIVE login and authorized SQL contact operations', async () => {
    stubEnv('production', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool('production');
    const password = 'synthetic-fixture-password';
    const account = { id: 7, email: 'owner-fixture@example.test', full_name: 'Fixture Owner',
      password_hash: await bcrypt.hash(password, 4) };
    pool.query.mockImplementation(async sql => /FROM users/.test(sql) ? [[account]] : [{ insertId: 42, affectedRows: 1 }]);
    const { app } = await import('../../src/server.js');
    expect(mocks.createPool.mock.calls[0][0].database).toBe('railway');
    const login = await route(app, 'post', '/api/auth/login', undefined,
      { email: account.email, password });
    expect(login.code).toBe(200);
    expect(login.body.user.id).toBe(account.id);
    expect(login.body.user).not.toHaveProperty('password_hash');
    expect((await route(app, 'post', '/api/auth/login', undefined,
      { email: account.email, password: 'incorrect' })).code).toBe(401);
    pool.query.mockClear();
    const contact = { company: 'Fixture Employer', notes: 'Fixture notes', reported_unemployment: 'Yes' };
    expect((await route(app, 'post', '/api/contacts', login.body.user, contact)).code).toBe(201);
    expect((await route(app, 'put', '/api/contacts/:id', login.body.user, contact)).code).toBe(200);
    expect((await route(app, 'delete', '/api/contacts/:id', login.body.user)).code).toBe(200);
    const calls = pool.query.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[0][0]).toMatch(/INSERT INTO recruiter_tracker/);
    expect(calls[0][1]).toContain('Yes');
    expect(calls[0][1]).toContain('Fixture notes');
    expect(calls[1][0]).toMatch(/UPDATE recruiter_tracker/);
    expect(calls[1][1]).toContain('Yes');
    expect(calls[1][1]).toContain('Fixture notes');
    expect(calls[2][0]).toMatch(/DELETE FROM recruiter_tracker/);
    for (const [method, path] of [['post', '/api/contacts'], ['put', '/api/contacts/:id'], ['delete', '/api/contacts/:id']]) {
      expect((await route(app, method, path, undefined, contact)).code).toBe(401);
    }
    expect(pool.query).toHaveBeenCalledTimes(3);
  });

  it('preserves public DEMO guest access while blocking registration and contact writes', async () => {
    stubEnv('demo', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool('demo');
    const { app } = await import('../../src/server.js');
    const me = await route(app, 'get', '/api/auth/me', undefined);
    expect(me.code).toBe(200);
    expect(me.body.user.role).toBe('guest');
    expect(me.body.app_env).toBe('demo');
    const contact = { id: 7, company: 'Fixture Employer', notes: 'Fixture notes', reported_unemployment: 'Yes' };
    pool.query.mockResolvedValue([[contact]]);
    expect((await route(app, 'get', '/api/contacts', undefined)).body).toEqual([
      { id: 7, company: 'Fixture Employer', reported_unemployment: 'Yes' }
    ]);
    pool.query.mockClear();
    for (const [method, path] of [['post', '/api/auth/register'], ['post', '/api/contacts'], ['put', '/api/contacts/:id'], ['delete', '/api/contacts/:id']]) {
      expect((await route(app, method, path, undefined, contact)).code).toBe(403);
    }
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('Contact mutation release safeguards', () => {
  it.each(['demo', 'production'])('blocks all contact mutations in %s read-only mode before SQL', async name => {
    stubEnv(name, { DEMO_MODE: name === 'production' ? 'true' : 'false',
      RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool, connection } = installPool(name);
    const { app } = await import('../../src/server.js');
    pool.query.mockClear();
    pool.getConnection.mockClear();
    connection.query.mockClear();
    for (const user of [{ role: 'admin' }, { role: 'guest' }]) {
      for (const [method, path] of [['post', '/api/contacts'], ['put', '/api/contacts/:id'], ['delete', '/api/contacts/:id']]) {
        expect((await route(app, method, path, user, { company: 'blocked' })).code).toBe(403);
      }
    }
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.getConnection).not.toHaveBeenCalled();
    expect(connection.query).not.toHaveBeenCalled();
  });

  it('supports exactly one isolated fixture through create, update, and delete, requiring authentication', async () => {
    stubEnv('test', { CI: 'true', DEMO_MODE: 'true' });
    const { app } = await import('../../src/server.js');
    for (const [method, path] of [['post', '/api/contacts'], ['put', '/api/contacts/:id'], ['delete', '/api/contacts/:id']]) {
      expect((await route(app, method, path, undefined)).code).toBe(401);
    }
    const user = { role: 'admin' };
    const created = await route(app, 'post', '/api/contacts', user, { company: 'fixture', notes: 'PRIVATE fixture notes' });
    expect(created.code).toBe(201);
    const id = String(created.body.id);
    expect((await route(app, 'get', '/api/contacts', user)).body).toHaveLength(1);
    expect((await route(app, 'put', '/api/contacts/:id', user, { company: 'updated' }, id)).code).toBe(200);
    expect((await route(app, 'get', '/api/contacts', user)).body[0].company).toBe('updated');
    expect((await route(app, 'delete', '/api/contacts/:id', user, {}, id)).code).toBe(200);
    expect((await route(app, 'get', '/api/contacts', user)).body).toEqual([]);
    expect(mocks.createPool).not.toHaveBeenCalled();
    expect(mocks.loadDotenv).not.toHaveBeenCalled();
    expect(JSON.stringify(console.log.mock.calls)).not.toContain('PRIVATE fixture notes');
  });
});

describe('DEMO contact privacy', () => {
  it('hides private recruiter fields from guest contact-list responses', async () => {
    stubEnv('demo', {
      RAILWAY_PROJECT_ID: 'fixture-project',
      RAILWAY_ENVIRONMENT_ID: 'fixture-environment',
      SESSION_SECRET: 'demo-fixture-secret-synthetic-only-0123456789-ABCDEF'
    });

    const { pool } = installPool('demo');

    const storedContact = {
      id: 7,
      recruiter_name: 'Public Recruiter',
      company: 'Public Employer',
      notes: 'PRIVATE recruiter notes',
      reported_unemployment: 'Yes'
    };

    pool.query.mockResolvedValue([[storedContact]]);

    const { app } = await import('../../src/server.js');

    const response = await route(
      app, 'get', '/api/contacts', { role: 'guest' }
    );

    expect(response.code).toBe(200);
    expect(response.body).toEqual([{
      id: 7,
      recruiter_name: 'Public Recruiter',
      company: 'Public Employer',
      reported_unemployment: 'Yes'
    }]);

    expect(storedContact.notes).toBe('PRIVATE recruiter notes');
    expect(storedContact.reported_unemployment).toBe('Yes');
  });
});
describe('Weekly-report detail privacy', () => {
  it.each([
    ['demo', false],
    ['production', true]
  ])('handles private employer fields correctly in %s', async (environmentName, includePrivate) => {
    stubEnv(environmentName, {
      RAILWAY_PROJECT_ID: 'fixture-project',
      RAILWAY_ENVIRONMENT_ID: 'fixture-environment',
      SESSION_SECRET: 'fixture-secret-synthetic-only-0123456789-ABCDEF'
    });

    const { pool } = installPool(environmentName);

    const employer = Object.freeze({
      id: 7,
      recruiter_name: 'Public Recruiter',
      company: 'Public Employer',
      notes: 'PRIVATE recruiter notes',
      reported_to_unemployment: 'Yes'
    });

    pool.query
      .mockResolvedValueOnce([[{
        id: 11,
        week_start: '2026-10-05',
        submitted: 1
      }]])
      .mockResolvedValueOnce([[employer]]);

    const { app } = await import('../../src/server.js');

    const response = await route(
      app, 'get', '/api/reports/:id',
      { role: 'guest' }
    );

    expect(response.code).toBe(200);
    expect(response.body.id).toBe(11);
    expect(response.body.employers).toHaveLength(1);

    const visible = response.body.employers[0];

    expect(visible.company).toBe('Public Employer');
    expect(visible.recruiter_name).toBe('Public Recruiter');
    expect(Object.hasOwn(visible, 'notes')).toBe(includePrivate);
    expect(visible.reported_to_unemployment).toBe('Yes');

    if (includePrivate) {
      expect(visible.notes).toBe('PRIVATE recruiter notes');
      expect(visible.reported_to_unemployment).toBe('Yes');
    }

    expect(employer.notes).toBe('PRIVATE recruiter notes');
    expect(employer.reported_to_unemployment).toBe('Yes');
  });
});
describe('Additional recruiter response NOTES protection', () => {
  it.each([
    ['demo', '/api/companies/details'],
    ['production', '/api/companies/details'],
    ['demo', '/api/reports/unemployment'],
    ['production', '/api/reports/unemployment']
  ])('suppresses only NOTES for %s %s without logging the record', async (name, path) => {
    stubEnv(name, { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool(name);
    const contact = Object.freeze({ id: 7, company: 'Public Employer',
      recruiter_name: 'Public Recruiter', email: 'fixture@example.test', phone: '555-0100',
      address: 'Fixture Address', comp_range: '120000', reported_unemployment: 'Yes',
      reported_to_unemployment: 'Yes', notes: 'PRIVATE recruiter notes' });
    pool.query.mockResolvedValue([[contact]]);
    const { app } = await import('../../src/server.js');
    const response = await route(app, 'get', path, { role: 'admin' }, {}, '11',
      { company: 'Public Employer', start: '2026-10-01', end: '2026-10-13' });
    expect(response.code).toBe(200);
    const visible = path === '/api/companies/details' ? response.body : response.body.jobs[0];
    const { notes, ...others } = contact;
    expect(visible).toEqual(name === 'demo' ? others : contact);
    expect(contact.notes).toBe('PRIVATE recruiter notes');
    expect(JSON.stringify(console.log.mock.calls)).not.toContain('PRIVATE recruiter notes');
  });

  it('retains authentication and the DEMO nonadmin unemployment-report restriction', async () => {
    stubEnv('demo', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    const { pool } = installPool('demo');
    const { app } = await import('../../src/server.js');
    expect((await route(app, 'get', '/api/reports/unemployment', { role: 'guest' })).code).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
    stubEnv('production', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' });
    vi.resetModules();
    installPool('production');
    const production = (await import('../../src/server.js')).app;
    for (const path of ['/api/companies/details', '/api/reports/unemployment']) {
      expect((await route(production, 'get', path, undefined)).code).toBe(401);
    }
  });
});

describe('CSV export privacy', () => {
  const fields = [
    'id', 'date_contacted', 'recruiter_name', 'company',
    'role_level', 'role_type', 'role_category', 'hiring_stage', 'position_status', 'location', 'comp_range',
    'status', 'relationship_status', 'phone', 'email',
    'address', 'website', 'notes'
  ];

  it.each([
    ['demo', false],
    ['production', true]
  ])('exports recruiter notes correctly in %s', async (environmentName, includeNotes) => {
    stubEnv(environmentName, {
      RAILWAY_PROJECT_ID: 'fixture-project',
      RAILWAY_ENVIRONMENT_ID: 'fixture-environment',
      SESSION_SECRET: 'fixture-secret-synthetic-only-0123456789-ABCDEF'
    });

    const { pool } = installPool(environmentName);
    const contact = {
      id: 7,
      date_contacted: null,
      recruiter_name: 'Public Recruiter',
      company: 'Public Employer',
      role_level: 'Senior',
      role_type: 'Remote',
      role_category: 'Individual Contributor', hiring_stage: 'HR Interview', position_status: 'Awaiting Decision',
      location: 'Nashville',
      comp_range: '120000',
      status: 'Applied',
      relationship_status: 'New',
      phone: '555-0100',
      email: 'recruiter@example.com',
      address: 'Public Address',
      website: 'https://example.com',
      notes: 'PRIVATE recruiter notes'
    };

    pool.query.mockResolvedValue([[
      Object.fromEntries(fields.map(field => [field, contact[field]]))
    ]]);

    const { app } = await import('../../src/server.js');
    const response = await route(
      app, 'get', '/api/contacts/export', { role: 'guest' }
    );

    expect(response.code).toBe(200);
    expect(response.filename).toBe('recruiter_export.csv');

    const lines = response.body.split('\n');
    const headers = lines[0].split(',');
    const values = lines[1].split(',');

    expect(headers.includes('Notes')).toBe(includeNotes);
    expect(response.body.includes('PRIVATE recruiter notes')).toBe(includeNotes);
    expect(headers.length).toBe(includeNotes ? 18 : 17);
    expect(values.length).toBe(headers.length);
    expect(response.body).toContain('Public Employer');
    expect(contact.notes).toBe('PRIVATE recruiter notes');
  });
});
describe('DEMO administrator read-only enforcement', () => {
  it.each([
    ['put', '/api/contacts/:id'],
    ['delete', '/api/contacts/:id'],
    ['post', '/api/reports']
  ])('blocks administrator %s %s before database access', async (method, endpoint) => {
    stubEnv('demo', {
      DB_HOST: 'mock-deployment',
      DB_PORT: '3306',
      SESSION_SECRET: 'demo-fixture-secret-synthetic-only-0123456789-ABCDEF',
      RAILWAY_PROJECT_ID: 'fixture-project',
      RAILWAY_ENVIRONMENT_ID: 'fixture-environment'
    });

    const { pool, connection } = installPool('demo');
    const { app } = await import('../../src/server.js');

    pool.query.mockClear();
    pool.getConnection.mockClear();
    connection.query.mockClear();

    const response = await route(
      app,
      method,
      endpoint,
      { role: 'admin' },
      { selectedIds: [1, 2, 3, 4] }
    );

    expect(response.code).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.getConnection).not.toHaveBeenCalled();
    expect(connection.query).not.toHaveBeenCalled();
  });
});
const sensitive = ['/setup-db', '/db-ping', '/debug-src', '/env-check', '/api/analytics/ping', '/api/demo-refresh', '/api/validation-runs/start', '/api/validation-runs/:id/complete'];
describe('actual administrative route wiring, with mocked infrastructure', () => {
  it.each(sensitive)('protects %s from anonymous and nonadmin sessions', async path => {
    stubEnv('dev'); installPool('dev');
    const { app } = await import('../../src/server.js');
    const method = path.endsWith('/complete') ? 'put' : path === '/api/demo-refresh' || path.endsWith('/start') ? 'post' : 'get';
    expect((await route(app, method, path, undefined)).code).toBe(401);
    expect((await route(app, method, path, { role: 'guest' })).code).toBe(403);
  });
  it('keeps only the authenticated validation-history route', async () => {
    stubEnv('dev'); installPool('dev');
    const { app } = await import('../../src/server.js');
    expect(app.router.stack.filter(layer => layer.route?.path === '/api/validation-runs')).toHaveLength(1);
    expect((await route(app, 'get', '/api/validation-runs', undefined)).code).toBe(401);
  });
  it('disables HTTP schema setup even for an administrator', async () => {
    stubEnv('dev'); const { connection, pool } = installPool('dev');
    const { app } = await import('../../src/server.js');
    connection.query.mockClear();
    expect((await route(app, 'get', '/setup-db', { role: 'admin' })).code).toBe(410);
    expect(pool.query).not.toHaveBeenCalled();
    expect(connection.query).not.toHaveBeenCalled();
  });
  it('prevents DEV administrators from invoking manual synchronization before any DB work', async () => {
    stubEnv('dev'); const { connection, pool } = installPool('dev');
    const { app } = await import('../../src/server.js');
    connection.query.mockClear();
    expect((await route(app, 'post', '/api/demo-refresh', { role: 'admin' })).code).toBe(403);
    expect(mocks.createPool).toHaveBeenCalledTimes(1);
    expect(pool.query).not.toHaveBeenCalled();
    expect(connection.query).not.toHaveBeenCalled();
  });
  it('generates a DEV weekly report without automatic DEMO synchronization', async () => {
    stubEnv('dev'); const { connection, pool } = installPool('dev');
    const { app } = await import('../../src/server.js');
    connection.query.mockClear();
    const response = await route(app, 'post', '/api/reports', { role: 'admin' }, { selectedIds: [1, 2, 3, 4] });
    expect(response.code).toBe(201);
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(pool.query).not.toHaveBeenCalled();
    expect(connection.query.mock.calls.some(([sql]) => /demo_refresh|DELETE FROM/.test(sql))).toBe(false);
    expect(mocks.createPool).toHaveBeenCalledTimes(1);
  });
  it('handles weekly-report connection failure without rollback or release', async () => {
    stubEnv('dev');
    const { pool, connection } = installPool('dev');
    const { app } = await import('../../src/server.js');

    pool.getConnection.mockReset();
    pool.getConnection.mockRejectedValueOnce(new Error('Connection unavailable'));
    connection.rollback.mockClear();
    connection.release.mockClear();

    const response = await route(
      app, 'post', '/api/reports',
      { role: 'admin' },
      { selectedIds: [1, 2, 3, 4] }
    );

    expect(response.code).toBe(500);
    expect(response.body).toEqual({
      error: 'Failed to generate weekly report'
    });
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.release).not.toHaveBeenCalled();
  });
  it('copies public PROD contacts to DEMO without private fields', async () => {
    stubEnv('production', {
      RAILWAY_PROJECT_ID: 'fixture-project',
      RAILWAY_ENVIRONMENT_ID: 'fixture-environment',
      SESSION_SECRET: 'fixture-session-secret-synthetic-only-0123456789-ABCDEF',
      DEMO_SYNC_ENABLED: 'true',
      DEMO_DB_HOST: 'mock-demo-host',
      DEMO_DB_USER: 'demo-fixture',
      DEMO_DB_PASSWORD: 'demo-fixture-password',
      DEMO_DB_NAME: 'careerops_demo'
    });

    const primary = installPool('production');
    const secondary = installPool('demo');

    mocks.createPool
      .mockImplementationOnce(() => primary.pool)
      .mockImplementationOnce(() => secondary.pool);

    const originalContact = Object.freeze({
      id: 7,
      recruiter_name: 'Public Recruiter',
      company: 'Public Employer',
      notes: 'PRIVATE recruiter notes',
      reported_to_unemployment: 'Yes'
    });

    const contactFields = Object.keys(originalContact)
      .map(name => ({ name }));

    primary.pool.query.mockImplementation(async sql => {
      if (/INSERT INTO demo_refresh_history/.test(sql))
        return [{ insertId: 55 }];

      if (/SELECT \* FROM recruiter_tracker/.test(sql))
        return [[originalContact], contactFields];

      if (/SELECT \* FROM weekly_reports/.test(sql))
        return [[{ id: 11 }], [{ name: 'id' }]];

      if (/SELECT \* FROM report_job_contacts/.test(sql))
        return [
          [{ report_id: 11, recruiter_tracker_id: 7 }],
          [{ name: 'report_id' }, { name: 'recruiter_tracker_id' }]
        ];

      if (/SELECT \*[\s\S]*FROM demo_refresh_history/.test(sql))
        return [[{ id: 55, status: 'COMPLETED' }]];

      if (/SHOW COLUMNS FROM demo_refresh_history/.test(sql))
        return [[{ Field: 'id' }, { Field: 'status' }]];

      return [{ affectedRows: 1 }];
    });

    secondary.pool.query.mockImplementation(async sql => {
      if (sql === 'SELECT DATABASE() AS db')
        return [[{ db: 'careerops_demo' }]];
      return [[]];
    });

    secondary.connection.query.mockImplementation(async sql => {
      if (/SELECT DATABASE\(\)/.test(sql))
        return [[{ db: 'careerops_demo' }]];

      if (/SELECT COUNT\(\*\)/.test(sql))
        return [[{ count: 1 }]];

      return [{ affectedRows: 1 }];
    });

    const { app } = await import('../../src/server.js');

    const response = await route(
      app, 'post', '/api/demo-refresh', { role: 'admin' }
    );

    expect(response.code).toBe(200);
    expect(response.body.rowsSynced).toBe(3);
    expect(mocks.createPool).toHaveBeenCalledTimes(2);

    const insert = secondary.connection.query.mock.calls.find(
      ([sql]) => /INSERT INTO `recruiter_tracker`/.test(sql)
    );

    expect(insert).toBeDefined();

    const [sql, values] = insert;
    expect(sql).toContain('`notes`');
    expect(sql).toContain('`reported_to_unemployment`');

    expect(values).toEqual([
      7,
      'Public Recruiter',
      'Public Employer',
      null,
      'Yes'
    ]);

    expect(originalContact.notes).toBe('PRIVATE recruiter notes');
    expect(originalContact.reported_to_unemployment).toBe('Yes');

    expect(secondary.connection.commit).toHaveBeenCalledTimes(2);
  });
  it('allows admin diagnostics without exposing connection bindings', async () => {
    stubEnv('dev'); installPool('dev');
    const { app } = await import('../../src/server.js');
    const response = await route(app, 'get', '/env-check', { role: 'admin' });
    expect(response.code).toBe(200);
    expect(response.body).toEqual({ app_env: 'dev', database: 'careerops_dev', demo_sync_enabled: false });
  });
  it('does not promote anonymous DEMO visitors to administrators', async () => {
    stubEnv('demo', { RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture' }); installPool('demo');
    const { app } = await import('../../src/server.js');
    expect((await route(app, 'get', '/env-check', undefined)).code).toBe(401);
    expect((await route(app, 'post', '/api/demo-refresh', { role: 'guest' })).code).toBe(403);
  });
  it('starts the actual QA application with CI=true, keeping SQL-backed authentication and runtime identity', async () => {
    const sha = 'b'.repeat(40);
    stubEnv('qa', {
      CI: 'true', RAILWAY_PROJECT_ID: 'fixture', RAILWAY_ENVIRONMENT_ID: 'fixture',
      DB_PORT: '3306', SESSION_SECRET: 'isolated-fixture-secret-synthetic-only-0123456789-ABCDEF', BUILD_COMMIT_SHA: sha
    });
    const { pool } = installPool('qa');
    const { app } = await import('../../src/server.js');
    expect(mocks.createPool).toHaveBeenCalledTimes(1);
    expect((await route(app, 'get', '/version', undefined)).body).toEqual({
      app: 'careerops-platform', environment: 'qa', commit: sha
    });
    const login = await route(app, 'post', '/api/auth/login', undefined, { email: 'fixture@example.test', password: 'fixture' });
    expect(login.code).toBe(401);
    expect(pool.query).toHaveBeenCalled();
  });
  it('keeps CI contacts and login functional while test mode creates no DB pools', async () => {
    stubEnv('test', { CI: 'true', DEMO_MODE: 'true' });
    const { app } = await import('../../src/server.js');
    expect(mocks.loadDotenv).not.toHaveBeenCalled();
    expect(mocks.createPool).not.toHaveBeenCalled();
    const login = await route(app, 'post', '/api/auth/login', undefined, { email: 'fixture@example.test', password: 'fixture' });
    expect(login.code).toBe(200);
    expect((await route(app, 'get', '/api/contacts', { role: 'admin' })).code).toBe(200);
    expect((await route(app, 'post', '/api/contacts', { role: 'admin' }, { company: 'fixture' })).code).toBe(201);
    expect((await route(app, 'post', '/api/demo-refresh', { role: 'admin' })).code).toBe(403);
    expect(mocks.createPool).not.toHaveBeenCalled();
  });
  it.each([
    { APP_ENV: 'dev', DB_NAME: 'careerops' },
    { APP_ENV: 'invalid' },
    { APP_ENV: 'production', DB_NAME: 'careerops' },
    { APP_ENV: 'dev', DEMO_DB_HOST: 'deployed-fixture' },
    { APP_ENV: 'test', DB_NAME: 'careerops' }
  ])('aborts unsafe actual server initialization before creating any pool %#', async change => {
    stubEnv('dev', change);
    await expect(import('../../src/server.js')).rejects.toThrow();
    expect(mocks.createPool).not.toHaveBeenCalled();
  });
});

describe('entry-time DEMO snapshot HTTP wiring', () => {
  it('keeps A fixed across reload, gives B fresh protected data, and blocks writes', async () => {
    stubEnv('demo', { RAILWAY_PROJECT_ID:'fixture', RAILWAY_ENVIRONMENT_ID:'fixture',
      DEMO_ENTRY_SNAPSHOT_ENABLED:'true',DEMO_SNAPSHOT_TOKEN:'synthetic-snapshot-token-0123456789-ABCDEFG',
      DEMO_SNAPSHOT_SOURCE_URL:'https://snapshot.example.invalid/internal/demo-snapshot' });
    const {pool}=installPool('demo');
    let company='Entry A',captures=0;
    const networkFetch=globalThis.fetch;
    vi.stubGlobal('fetch', async (url,options) => {
      if(String(url).startsWith('https://snapshot.example.invalid/')) {
        captures++;
        return new Response(JSON.stringify({schemaVersion:1,capturedAt:new Date().toISOString(),
          contacts:[{id:1,company,notes:'PRIVATE',email:'PRIVATE'}],reports:[],links:[]}));
      }
      return networkFetch(url,options);
    });
    const {app}=await import('../../src/server.js');
    const server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    const base='http://127.0.0.1:'+server.address().port;
    const request=(path,cookie,method='GET')=>networkFetch(base+path,{method,headers:cookie?{Cookie:cookie}:{}});
    try {
      expect((await request('/api/contacts')).status).toBe(401);
      const a=await request('/api/demo-snapshot/session',null,'POST');
      expect(a.status).toBe(200);
      const cookieA=a.headers.get('set-cookie').split(';')[0];
      expect(JSON.stringify(await (await request('/api/contacts',cookieA)).json())).not.toContain('PRIVATE');
      const stampA=await (await request('/api/demo-snapshot',cookieA)).json();
      company='Entry B';
      expect((await (await request('/api/contacts',cookieA)).json())[0].company).toBe('Entry A');
      expect(await (await request('/api/demo-snapshot',cookieA)).json()).toEqual(stampA);
      const b=await request('/api/demo-snapshot/session',null,'POST');
      const cookieB=b.headers.get('set-cookie').split(';')[0];
      expect((await (await request('/api/contacts',cookieB)).json())[0].company).toBe('Entry B');
      expect((await request('/api/contacts',cookieA,'POST')).status).toBe(403);
      expect((await request('/api/demo-refresh',cookieA,'POST')).status).toBe(403);
      expect((await request('/db-ping',cookieA)).status).toBe(403);
      expect((await (await request('/API/Contacts/',cookieA)).json())[0].company).toBe('Entry A');
      expect((await request('/API/Contacts/',cookieA,'HEAD')).status).toBe(200);
      expect((await request('/api/auth/login',cookieA,'POST')).status).toBe(403);
      expect(captures).toBe(2);
      // No business query touches the shared DEMO database in this mode.
      expect(pool.query).not.toHaveBeenCalled();
      expect((await request('/api/auth/logout',cookieA,'POST')).status).toBe(200);
      expect((await request('/api/contacts',cookieA)).status).toBe(401);
    } finally {
      vi.unstubAllGlobals();
      await new Promise(resolve=>server.close(resolve));
    }
  });
});

describe('enabled snapshot lifecycle HTTP acceptance', () => {
  async function fixture(check) {
    stubEnv('demo', {RAILWAY_PROJECT_ID:'fixture',RAILWAY_ENVIRONMENT_ID:'fixture',
      DEMO_ENTRY_SNAPSHOT_ENABLED:'true',DEMO_SNAPSHOT_TOKEN:'synthetic-snapshot-token-0123456789-ABCDEFG',
      DEMO_SNAPSHOT_SOURCE_URL:'https://snapshot.example.invalid/internal/demo-snapshot'});
    const {pool}=installPool('demo');
    const networkFetch=globalThis.fetch;
    let captures=0;
    let source=async()=>new Response(JSON.stringify({schemaVersion:1,capturedAt:new Date().toISOString(),
      contacts:[{id:1,company:'Synthetic employer',notes:'PRIVATE',email:'PRIVATE'}],reports:[],links:[]}));
    vi.stubGlobal('fetch',async(url,options)=>{
      if(String(url).startsWith('https://snapshot.example.invalid/')) {captures++;return source(url,options);}
      return networkFetch(url,options);
    });
    const servers=[];
    async function start(app) {
      const server=app.listen(0,'127.0.0.1');
      await new Promise(resolve=>server.once('listening',resolve));servers.push(server);
      const base='http://127.0.0.1:'+server.address().port;
      return Object.assign((path,cookie,method='GET')=>networkFetch(base+path,{method,headers:cookie?{Cookie:cookie}:{}}),{baseURL:base});
    }
    const {app}=await import('../../src/server.js');
    const request=await start(app);
    const enter=async(cookie)=>{
      const result=await request('/api/demo-snapshot/session',cookie,'POST');
      return {result,cookie:result.headers.get('set-cookie')?.split(';')[0]};
    };
    try {await check({request,enter,pool,start,setSource:fn=>{source=fn;},captures:()=>captures});}
    finally {vi.unstubAllGlobals();for(const server of servers)await new Promise(resolve=>server.close(resolve));}
  }
  it('expires HTTP access without recapturing or querying shared business data',async()=>{
    await fixture(async({enter,request,captures,pool})=>{
      const a=await enter();expect(a.result.status).toBe(200);
      const clock=Date.now();
      const spy=vi.spyOn(Date,'now').mockReturnValue(clock+60*60*1000+1);
      try {expect((await request('/api/contacts',a.cookie)).status).toBe(401);}
      finally {spy.mockRestore();}
      expect(captures()).toBe(1);expect(pool.query).not.toHaveBeenCalled();
      expect((await enter()).result.status).toBe(200);
      expect(captures()).toBe(2);
    });
  });
  it.each(['disconnect','timeout','invalid JSON','unavailable'])('fails closed on source %s and permits explicit retry',async(mode)=>{
    await fixture(async({enter,request,setSource,pool,captures})=>{
      setSource(async()=>{
        if(mode==='disconnect')throw new TypeError('PRIVATE network failure');
        if(mode==='timeout')throw new DOMException('PRIVATE timeout','TimeoutError');
        if(mode==='invalid JSON')return new Response('PRIVATE invalid payload');
        return new Response('PRIVATE',{status:503});
      });
      const failed=await enter();expect(failed.result.status).toBe(503);
      expect(JSON.stringify(await failed.result.json())).not.toContain('PRIVATE');
      expect((await request('/api/contacts',failed.cookie)).status).toBe(401);
      expect(pool.query).not.toHaveBeenCalled();expect(captures()).toBe(1);
      setSource(async()=>new Response(JSON.stringify({schemaVersion:1,capturedAt:new Date().toISOString(),contacts:[],reports:[],links:[]})));
      expect((await enter(failed.cookie)).result.status).toBe(200);
      expect(captures()).toBe(2);
    });
  });
  it('keeps simultaneous visitors independent while captures complete out of order',async()=>{
    await fixture(async({enter,request,setSource,captures,pool})=>{
      const pending=[];
      setSource(()=>new Promise(resolve=>pending.push(resolve)));
      const first=enter();
      await vi.waitFor(()=>expect(pending).toHaveLength(1));
      const second=enter();
      await vi.waitFor(()=>expect(pending).toHaveLength(2));
      const payload=company=>new Response(JSON.stringify({schemaVersion:1,capturedAt:new Date().toISOString(),
        contacts:[{id:1,company}],reports:[],links:[]}));
      pending[1](payload('Second visitor'));const b=await second;
      pending[0](payload('First visitor'));const a=await first;
      expect(a.result.status).toBe(200);expect(b.result.status).toBe(200);
      expect(a.cookie).not.toBe(b.cookie);
      expect((await(await request('/api/contacts',a.cookie)).json())[0].company).toBe('First visitor');
      expect((await(await request('/api/contacts',b.cookie)).json())[0].company).toBe('Second visitor');
      expect(captures()).toBe(2);expect(pool.query).not.toHaveBeenCalled();
    });
  });
  it('requires explicit re-entry after an application restart',async()=>{
    await fixture(async({enter,start,pool,captures})=>{
      const a=await enter();expect(a.result.status).toBe(200);
      vi.resetModules();
      const {app}=await import('../../src/server.js');
      const restarted=await start(app);
      expect((await restarted('/api/contacts',a.cookie)).status).toBe(401);
      expect(captures()).toBe(1);
      const reentered=await restarted('/api/demo-snapshot/session',a.cookie,'POST');
      expect(reentered.status).toBe(200);expect(captures()).toBe(2);
      expect(pool.query).not.toHaveBeenCalled();
    });
  });

  if(process.env.SNAPSHOT_BROWSER_ACCEPTANCE==='1') {
    for(const width of [1280,390]) it('serves enabled snapshot browser flow at '+width+'px',async()=>{
      const {chromium}=await import('playwright');
      const browser=await chromium.launch();
      try {
        await fixture(async({request,setSource,pool})=>{
          let company='Visitor A synthetic employer';
          setSource(async()=>new Response(JSON.stringify({schemaVersion:1,capturedAt:new Date().toISOString(),
            contacts:[{id:1,company,date_contacted:'2026-11-02',notes:'PRIVATE',email:'PRIVATE'}],reports:[],links:[]})));
          const a=await browser.newContext({viewport:{width,height:844}});
          const page=await a.newPage();
          await page.goto(request.baseURL+'/login.html');
          await page.locator('#guestLogin').click();
          await page.waitForURL(request.baseURL+'/');
          await vi.waitFor(async()=>expect(await page.locator('#dashboardDemoRefreshLabel').textContent()).toBe('Your DEMO snapshot:'));
          expect(JSON.stringify(await(await a.request.get(request.baseURL+'/api/contacts')).json())).not.toContain('PRIVATE');
          company='Visitor B synthetic employer';
          await page.reload();
          expect((await(await a.request.get(request.baseURL+'/api/contacts')).json())[0].company).toBe('Visitor A synthetic employer');
          const b=await browser.newContext({viewport:{width,height:844}});
          const second=await b.newPage();
          await second.goto(request.baseURL+'/login.html');await second.locator('#guestLogin').click();
          await second.waitForURL(request.baseURL+'/');
          expect((await(await b.request.get(request.baseURL+'/api/contacts')).json())[0].company).toBe('Visitor B synthetic employer');
          await page.locator('#exploreMenu summary').click();
          await page.getByTestId('saved-contacts-nav').click();
          await vi.waitFor(async()=>expect(await page.locator('#refreshProdView').isVisible()).toBe(true));
          expect(await page.locator('#prodViewCapturedAt').textContent()).not.toBe('Loading…');
          await page.locator('.select-checkbox').check();
          page.once('dialog', dialog=>dialog.dismiss());
          await page.locator('#refreshProdView').click();
          expect((await(await a.request.get(request.baseURL+'/api/contacts')).json())[0].company).toBe('Visitor A synthetic employer');
          page.once('dialog', dialog=>dialog.accept());
          await Promise.all([page.waitForEvent('load'), page.locator('#refreshProdView').click()]);
          await page.waitForFunction(()=>document.documentElement.dataset.careeropsReady==='true');
          await vi.waitFor(async()=>expect(await page.locator('#contactsTable').textContent()).toContain('Visitor B synthetic employer'));
          expect(await page.locator('#savedContactsSection').isVisible()).toBe(true);
          expect(await page.locator('.select-checkbox').isChecked()).toBe(false);
          company='Visitor C synthetic employer';
          await Promise.all([page.waitForEvent('load'), page.locator('#refreshProdView').click()]);
          await page.waitForFunction(()=>document.documentElement.dataset.careeropsReady==='true');
          await vi.waitFor(async()=>expect((await(await a.request.get(request.baseURL+'/api/contacts')).json())[0].company).toBe('Visitor C synthetic employer'));
          expect((await(await b.request.get(request.baseURL+'/api/contacts')).json())[0].company).toBe('Visitor B synthetic employer');
          expect((await a.request.post(request.baseURL+'/api/contacts',{data:{company:'forbidden'}})).status()).toBe(403);
          expect((await a.request.get(request.baseURL+'/api/contacts/export')).status()).toBe(200);
          expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
          expect(pool.query.mock.calls.some(([sql])=>/FROM recruiter_tracker|FROM weekly_reports|FROM report_job_contacts/i.test(sql))).toBe(false);
          await a.close();await b.close();
        });
      } finally {await browser.close();}
    },30000);
  }
});

describe('canonical workflow route round trips',()=>{
 it('preserves legacy fields and reporting flags across canonical edits and omitted fields',async()=>{
  stubEnv('test');const {app}=await import('../../src/server.js');const user={role:'admin'};
  const created=await route(app,'post','/api/contacts',user,{company:'Workflow fixture',role_type:'QE Transformation',status:'Offer',
    role_category:'Consultant',hiring_stage:'HR Interview',position_status:'Awaiting Decision',reported_unemployment:'Yes',date_reported:'2026-01-01'});
  expect(created.code).toBe(201);const id=String(created.body.id);
  expect((await route(app,'put','/api/contacts/:id',user,{hiring_stage:'Submitted',position_status:'On-hold'},id)).code).toBe(200);
  let record=(await route(app,'get','/api/contacts',user)).body.find(row=>String(row.id)===id);
  expect(record).toMatchObject({role_type:'QE Transformation',status:'Offer',role_category:'Consultant',hiring_stage:'Submitted',position_status:'On-hold',reported_unemployment:'Yes',date_reported:'2026-01-01'});
  await route(app,'put','/api/contacts/:id',user,{company:'Edited fixture'},id);
  record=(await route(app,'get','/api/contacts',user)).body.find(row=>String(row.id)===id);
  expect(record.position_status).toBe('On-hold');
  await route(app,'put','/api/contacts/:id',user,{hiring_stage:null},id);
  record=(await route(app,'get','/api/contacts',user)).body.find(row=>String(row.id)===id);
  expect(record.hiring_stage).toBeNull();expect(record.position_status).toBe('On-hold');
 });
 it('refuses invalid canonical choices before creating records',async()=>{
  stubEnv('test');const {app}=await import('../../src/server.js');
  expect((await route(app,'post','/api/contacts',{role:'admin'},{company:'Invalid',position_status:'Offer'})).code).toBe(400);
  expect((await route(app,'get','/api/contacts',{role:'admin'})).body).toHaveLength(0);
 });
 it('does not mark a new canonical Submitted stage as reported to unemployment',async()=>{
  stubEnv('test');const {app}=await import('../../src/server.js');const user={role:'admin'};
  const created=await route(app,'post','/api/contacts',user,{company:'Unreported fixture',hiring_stage:'Applied',position_status:'Awaiting Decision',reported_unemployment:'No'});
  await route(app,'put','/api/contacts/:id',user,{hiring_stage:'Submitted'},String(created.body.id));
  const record=(await route(app,'get','/api/contacts',user)).body[0];
  expect(record.reported_unemployment).toBe('No');
 });
});

it('derives only explicit legacy facts when an older client creates a new contact',async()=>{
 stubEnv('test');const {app}=await import('../../src/server.js');const user={role:'admin'};
 await route(app,'post','/api/contacts',user,{company:'Known fixture',role_type:'Leadership',status:'Applied'});
 await route(app,'post','/api/contacts',user,{company:'Ambiguous fixture',role_type:'QE Transformation',status:'Offer'});
 const rows=(await route(app,'get','/api/contacts',user)).body;
 expect(rows[0]).toMatchObject({role_category:'Leadership',hiring_stage:'Applied',position_status:null});
 expect(rows[1]).toMatchObject({role_category:null,hiring_stage:null,position_status:null,role_type:'QE Transformation',status:'Offer'});
});

 it('serves UI assets and HTML without retaining stale deployment content', async()=>{
  stubEnv('test');const {app}=await import('../../src/server.js');
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  try{
   const base='http://127.0.0.1:'+server.address().port;
   for(const path of ['/src/App.css?v=dashboard16','/src/app.js?v=dashboard16','/src/contactStatusView.js','/src/validateContact.js','/login.html','/index.html']){
    const response=await fetch(base+path);
    expect(response.status,path).toBe(200);expect(response.headers.get('cache-control'),path).toBe('no-store');
    if(path==='/index.html'){
     const html=await response.text();expect(html).toContain('/src/App.css?v=dashboard16');expect(html).toContain('/src/app.js?v=dashboard16');
    }
   }
  }finally{await new Promise(resolve=>server.close(resolve));}
 });
describe("Industry persistence through production contact routes", () => {
  it("inserts the normalized industry using the SQL column's parameter", async () => {
    stubEnv("production", { RAILWAY_PROJECT_ID: "fixture", RAILWAY_ENVIRONMENT_ID: "fixture" });
    const { pool } = installPool("production");
    pool.query.mockResolvedValue([{ insertId: 42 }]);
    const { app } = await import("../../src/server.js");
    const response = await route(app, "post", "/api/contacts", { role: "admin" },
      { company: "Industry fixture", industry: "  Cybersecurity  " });
    expect(response.code).toBe(201);
    const [sql, values] = pool.query.mock.calls.find(([sql]) => /INSERT INTO recruiter_tracker/.test(sql));
    const columns = sql.match(/recruiter_tracker\s*\(([\s\S]*?)\)\s*VALUES/)[1]
      .split(",").map(column => column.trim());
    expect(values[columns.indexOf("industry")]).toBe("Cybersecurity");
    expect(sql.match(/\?/g).length).toBe(values.length);
  });
  it.each([
    [{ industry: " Healthcare " }, true, "Healthcare"],
    [{ industry: "" }, true, null],
    [{}, false, null]
  ])("updates or preserves industry according to the supplied patch %j", async (body, supplied, value) => {
    stubEnv("production", { RAILWAY_PROJECT_ID: "fixture", RAILWAY_ENVIRONMENT_ID: "fixture" });
    const { pool } = installPool("production");
    pool.query.mockResolvedValue([{ affectedRows: 1 }]);
    const { app } = await import("../../src/server.js");
    const response = await route(app, "put", "/api/contacts/:id", { role: "admin" }, body);
    expect(response.code).toBe(200);
    const [sql, values] = pool.query.mock.calls.find(([sql]) => /UPDATE recruiter_tracker/.test(sql));
    expect(sql).toMatch(/industry = CASE WHEN \? THEN \? ELSE industry END/);
    const beforeIndustry = sql.slice(0, sql.indexOf("industry =")).match(/\?/g).length;
    expect(values.slice(beforeIndustry, beforeIndustry + 2)).toEqual([supplied, value]);
    expect(sql.match(/\?/g).length).toBe(values.length);
  });
  it("rejects an invalid industry before writing to the database", async () => {
    stubEnv("production", { RAILWAY_PROJECT_ID: "fixture", RAILWAY_ENVIRONMENT_ID: "fixture" });
    const { pool } = installPool("production");
    const { app } = await import("../../src/server.js");
    const response = await route(app, "post", "/api/contacts", { role: "admin" }, { industry: {} });
    expect(response.code).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
