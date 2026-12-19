import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
export function makeEnv() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      function bind(...args) {
        return {
          bind,
          first() {
            return stmt.get(...args);
          },
          all() {
            return { results: stmt.all(...args) };
          },
          run() {
            return { meta: { changes: stmt.run(...args).changes } };
          },
        };
      }
      return bind();
    },
    batch(stmts) {
      sql.exec('BEGIN');
      try {
        const r = stmts.map((s) => s.run());
        sql.exec('COMMIT');
        return r;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { DB, sql, SETUP_TOKEN: 'local-fixture-key', SESSION_SECRET: crypto.randomUUID(), APP_ENV: 'production' };
}
export function client(env) {
  let cookie = '';
  return async function request(path, body, method = body ? 'POST' : 'GET') {
    const req = new Request('https://local.example/api/' + path, {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const response = await worker.fetch(req, env);
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, ...(await response.json()) };
  };
}
