import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, REQUEST_TIMEOUT_MS } from '../../frontend/api.js';

afterEach(() => vi.unstubAllGlobals());

// The parts of a Response that api() reads.
const response = (over = {}) => ({
    type: 'basic',
    ok: true,
    status: 200,
    json: async () => ({}),
    ...over,
});

const stubFetch = (impl) => {
    const spy = vi.fn(impl);
    vi.stubGlobal('fetch', spy);
    return spy;
};

const settlesOnlyOnAbort = (signal) =>
    new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
    });

describe('api', () => {
    it('returns the parsed body and passes the request through', async () => {
        const spy = stubFetch(async () => response({ json: async () => ({ items: [] }) }));
        expect(await api('/api/items', { method: 'PUT', body: '{}' })).toEqual({ items: [] });
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0][1]).toMatchObject({
            method: 'PUT',
            body: '{}',
            redirect: 'manual',
        });
    });

    it("carries the server's message and status on a failure", async () => {
        stubFetch(async () =>
            response({ ok: false, status: 409, json: async () => ({ error: 'Has items' }) }),
        );
        const err = await api('/api/categories/x', { method: 'DELETE' }).catch((e) => e);
        expect(err).toMatchObject({ message: 'Has items', status: 409 });
        expect(err.signedOut).toBe(false);
        expect(err.unconfirmed).toBeUndefined();
    });

    it('names the request when a failure has no JSON body', async () => {
        stubFetch(async () =>
            response({
                ok: false,
                status: 500,
                json: async () => {
                    throw new SyntaxError('Unexpected token');
                },
            }),
        );
        await expect(api('/api/items')).rejects.toThrow('GET /api/items failed: 500');
    });

    it('gives every request a timeout by default', async () => {
        const spy = stubFetch(async () => response());
        await api('/api/items');
        expect(spy.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
        expect(REQUEST_TIMEOUT_MS).toBeGreaterThan(0);
    });

    it('abandons a read that never answers', async () => {
        stubFetch((path, init) => settlesOnlyOnAbort(init.signal));
        await expect(api('/api/items', { timeoutMs: 20 })).rejects.toMatchObject({
            timeout: true,
            unconfirmed: false,
        });
    });

    it('sends a timed-out write once and reports it as unconfirmed', async () => {
        const spy = stubFetch((path, init) => settlesOnlyOnAbort(init.signal));
        await expect(api('/api/items/x', { method: 'PUT', timeoutMs: 20 })).rejects.toMatchObject({
            timeout: true,
            unconfirmed: true,
        });
        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('covers a body that stalls after the headers arrive', async () => {
        stubFetch(async (path, init) => response({ json: () => settlesOnlyOnAbort(init.signal) }));
        await expect(api('/api/items', { method: 'POST', timeoutMs: 20 })).rejects.toMatchObject({
            timeout: true,
            unconfirmed: true,
        });
    });

    it('names an unreachable server instead of passing on the browser wording', async () => {
        stubFetch(async () => {
            throw new TypeError('Load failed');
        });
        await expect(api('/api/items')).rejects.toMatchObject({
            message: expect.stringContaining('the server'),
            timeout: false,
        });
    });

    it("honours a caller's signal and rejects with the caller's reason", async () => {
        stubFetch((path, init) => settlesOnlyOnAbort(init.signal));
        const controller = new AbortController();
        const reason = new Error('no longer needed');
        const request = api('/api/items', { signal: controller.signal });
        controller.abort(reason);
        await expect(request).rejects.toBe(reason);
    });

    it("keeps the timeout alongside a caller's signal", async () => {
        stubFetch((path, init) => settlesOnlyOnAbort(init.signal));
        const { signal } = new AbortController();
        await expect(api('/api/items', { signal, timeoutMs: 20 })).rejects.toMatchObject({
            timeout: true,
        });
    });

    it('reads an unfollowed Access redirect as signed out', async () => {
        stubFetch(async () => response({ type: 'opaqueredirect', ok: false, status: 0 }));
        await expect(api('/api/items')).rejects.toMatchObject({
            signedOut: true,
            message: expect.stringContaining('Signed out'),
        });
    });

    it("keeps the Worker's reason on a 403", async () => {
        stubFetch(async () =>
            response({
                ok: false,
                status: 403,
                json: async () => ({ error: 'Access token verification failed' }),
            }),
        );
        await expect(api('/api/items')).rejects.toMatchObject({
            signedOut: true,
            status: 403,
            message: 'Not signed in: Access token verification failed.',
        });
    });
});
