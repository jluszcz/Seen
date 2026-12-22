import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { env, applyD1Migrations } from 'cloudflare:test';
import { generateKeyPair } from 'jose';
import worker from '../../src/index.js';
import { accessEnv, signAccessToken, stubJwksEndpoint } from './access-token.js';

// An API path that answers 200 for an allowed caller without leaving the Worker.
const PATH = '/api/categories';

function req({ token, email, envOverrides } = {}) {
    const headers = {};
    if (token) headers['Cf-Access-Jwt-Assertion'] = token;
    if (email) headers['Cf-Access-Authenticated-User-Email'] = email;
    return worker.fetch(new Request(`https://example.com${PATH}`, { headers }), {
        ...env,
        ...accessEnv,
        DEV_USER_EMAIL: undefined,
        ...envOverrides,
    });
}

beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
    await stubJwksEndpoint();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('Access token verification', () => {
    it('allows a validly signed token', async () => {
        const r = await req({ token: await signAccessToken() });
        expect(r.status).toBe(200);
    });

    it('rejects a request with no token', async () => {
        const r = await req();
        expect(r.status).toBe(403);
        expect((await r.json()).error).toMatch(/access/i);
    });

    it('does not trust the plaintext identity header', async () => {
        expect((await req({ email: 'alice@example.com' })).status).toBe(403);
    });

    it.each([
        ['is for another application', { aud: 'some-other-application-aud-tag' }],
        ['is from another team', { issuer: 'https://attacker.cloudflareaccess.com' }],
        ['has expired', { expiresIn: '-1h' }],
        ['never expires', { expiresIn: null }],
    ])('rejects a token that %s', async (_, options) => {
        expect((await req({ token: await signAccessToken(options) })).status).toBe(403);
    });

    it('rejects a token signed by an unknown key', async () => {
        const { privateKey } = await generateKeyPair('RS256', { extractable: true });
        expect((await req({ token: await signAccessToken({ key: privateKey }) })).status).toBe(403);
    });

    it('fails closed when Access is not configured', async () => {
        const r = await req({
            token: await signAccessToken(),
            envOverrides: { ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined },
        });
        expect(r.status).toBe(500);
    });

    it('allows local development, which has no token', async () => {
        const r = await req({ envOverrides: { DEV_USER_EMAIL: 'dev@example.com' } });
        expect(r.status).toBe(200);
    });

    it('verifies a token even when a development user is set', async () => {
        const r = await req({
            token: await signAccessToken({ expiresIn: '-1h' }),
            envOverrides: { DEV_USER_EMAIL: 'dev@example.com' },
        });
        expect(r.status).toBe(403);
    });
});
