import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { errorResponseSchema, preferencesSchema } from '../../shared/index.ts';
import { all } from '../db/database.ts';
import { createTestEnv, type ApiResponse, type TestEnv } from '../test/helpers.ts';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  env.cleanup();
});

function expectError(res: ApiResponse, status: number, code: string): string {
  expect(res.status).toBe(status);
  const { error } = errorResponseSchema.parse(res.body);
  expect(error.code).toBe(code);
  return error.message;
}

describe('GET /api/me/preferences', () => {
  it('starts every member on the band layout', async () => {
    const res = await env.request('GET', '/api/me/preferences');
    expect(res.status).toBe(200);
    expect(preferencesSchema.parse(res.body)).toEqual({ bookLayout: 'band' });
  });

  it('needs a session', async () => {
    env.cookie = null;
    expectError(await env.request('GET', '/api/me/preferences'), 401, 'unauthorised');
  });
});

describe('PUT /api/me/preferences', () => {
  it('saves the layout, returns it and keeps it', async () => {
    env.clock.advance(60_000);
    for (const bookLayout of ['ambient', 'halo', 'classic', 'band'] as const) {
      const res = await env.request('PUT', '/api/me/preferences', { bookLayout });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ bookLayout });
      expect((await env.request('GET', '/api/me/preferences')).body).toEqual({ bookLayout });
    }
    expect(
      all(env.ctx.db, 'SELECT book_layout, updated_at FROM members WHERE id = ?', [env.owner.id]),
    ).toEqual([{ book_layout: 'band', updated_at: '2026-11-14T12:01:00.000Z' }]);
  });

  it('refuses an unknown layout or a missing one, changing nothing', async () => {
    await env.request('PUT', '/api/me/preferences', { bookLayout: 'halo' });
    expect(
      expectError(
        await env.request('PUT', '/api/me/preferences', { bookLayout: 'grid' }),
        400,
        'validation_error',
      ),
    ).toMatch(/^bookLayout: /);
    expectError(await env.request('PUT', '/api/me/preferences', {}), 400, 'validation_error');
    expectError(await env.request('PUT', '/api/me/preferences', '{"book'), 400, 'validation_error');
    expect((await env.request('GET', '/api/me/preferences')).body).toEqual({ bookLayout: 'halo' });
  });

  it('needs a session', async () => {
    env.cookie = null;
    expectError(
      await env.request('PUT', '/api/me/preferences', { bookLayout: 'halo' }),
      401,
      'unauthorised',
    );
    expect(all(env.ctx.db, 'SELECT book_layout FROM members WHERE id = ?', [env.owner.id])).toEqual(
      [{ book_layout: 'band' }],
    );
  });

  it('changes only the signed-in member’s layout, children included', async () => {
    const jo = env.addMember({ name: 'Jo' });
    const kit = env.addMember({ name: 'Kit', role: 'child' });

    expect(
      (await kit.request('PUT', '/api/me/preferences', { bookLayout: 'classic' })).body,
    ).toEqual({ bookLayout: 'classic' });
    expect(
      (await env.request('PUT', '/api/me/preferences', { bookLayout: 'ambient' })).status,
    ).toBe(200);

    expect((await kit.request('GET', '/api/me/preferences')).body).toEqual({
      bookLayout: 'classic',
    });
    expect((await env.request('GET', '/api/me/preferences')).body).toEqual({
      bookLayout: 'ambient',
    });
    expect((await jo.request('GET', '/api/me/preferences')).body).toEqual({ bookLayout: 'band' });
  });
});
