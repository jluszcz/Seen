import { isSignedOut, noAnswerMessage, signedOutMessage } from './utils.js';

// A page suspended mid-request can leave a fetch that never settles, and the
// cell or batch panel waiting on it would stay disabled for good. Generous,
// because giving up on a write leaves it unknown whether it was saved.
export const REQUEST_TIMEOUT_MS = 20_000;

function noAnswerError(cause, method) {
    const timedOut = cause?.name === 'TimeoutError';
    const err = new Error(noAnswerMessage({ timedOut, method }), { cause });
    err.timeout = timedOut;
    err.unconfirmed = method !== 'GET';
    return err;
}

export async function api(path, options = {}) {
    // Only tests pass `timeoutMs`; they can't wait out the real one.
    const { timeoutMs = REQUEST_TIMEOUT_MS, signal, ...init } = options;
    const method = init.method || 'GET';
    const timeout = AbortSignal.timeout(timeoutMs);

    // The signal covers the body as well as the headers, so both reads can
    // fail without an answer.
    const answered = async (promise) => {
        try {
            return await promise;
        } catch (err) {
            if (signal?.aborted) throw err;
            throw noAnswerError(err, method);
        }
    };

    const r = await answered(
        fetch(path, {
            ...init,
            // Followed, Access's cross-origin login redirect fails exactly like
            // being offline.
            redirect: 'manual',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        }),
    );

    if (r.ok) return answered(r.json());

    let reason;
    try {
        reason = (await r.json()).error;
    } catch {}

    const signedOut = isSignedOut(r);
    let message = reason || `${method} ${path} failed: ${r.status}`;
    if (signedOut)
        message = reason
            ? `Not signed in: ${reason}.`
            : signedOutMessage({ isWrite: method !== 'GET' });

    const err = new Error(message);
    err.status = r.status;
    err.signedOut = signedOut;
    throw err;
}
