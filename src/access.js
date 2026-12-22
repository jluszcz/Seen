import { createRemoteJWKSet, jwtVerify } from 'jose';

// Cloudflare Access signs its tokens with RS256. Pinning the algorithm means a
// token that nominates any other one never reaches signature verification.
const ALGORITHMS = ['RS256'];

// jose's remote key set caches the JWKS and refetches it on key rotation. Keep
// one per team domain for the isolate's lifetime, or every request refetches.
const keySets = new Map();

function keySetFor(certsUrl) {
    let keySet = keySets.get(certsUrl);
    if (!keySet) {
        keySet = createRemoteJWKSet(new URL(certsUrl));
        keySets.set(certsUrl, keySet);
    }
    return keySet;
}

// Accept a bare hostname as well as the `https://team.cloudflareaccess.com`
// form. The issuer is still compared exactly.
function normalizeTeamDomain(value) {
    const trimmed = value.replace(/\/+$/, '');
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Returns null when Cloudflare Access let this request through, or the
 * `{ status, error }` to refuse it with.
 *
 * Access protects only the hostnames its application covers, while a Worker
 * answers on every hostname bound to it, workers.dev included. The signed token
 * is what proves a request came through Access; the plaintext
 * Cf-Access-Authenticated-User-Email header can be sent by anyone.
 *
 * `wrangler dev` has no Access in front of it, so there DEV_USER_EMAIL stands in
 * for a token. Never set it on a deployed Worker.
 */
export async function accessDenial(request, env) {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) {
        return env.DEV_USER_EMAIL
            ? null
            : { status: 403, error: 'Sign in through Cloudflare Access' };
    }

    const teamDomain = (env.ACCESS_TEAM_DOMAIN || '').trim();
    const audience = (env.ACCESS_AUD || '').trim();
    if (!teamDomain || !audience) {
        console.error('Cannot verify an Access token: set ACCESS_TEAM_DOMAIN and ACCESS_AUD');
        return { status: 500, error: 'Access verification is not configured' };
    }

    const issuer = normalizeTeamDomain(teamDomain);
    try {
        await jwtVerify(token, keySetFor(`${issuer}/cdn-cgi/access/certs`), {
            issuer,
            // Per application: without it, a token for any other application in
            // the same Zero Trust account would pass.
            audience,
            algorithms: ALGORITHMS,
            // Without this, a token that omits `exp` would never expire.
            requiredClaims: ['exp', 'iat'],
        });
        return null;
    } catch (err) {
        // The reason is for `wrangler tail`, not the caller.
        console.warn(`Access token verification failed: ${err.message}`);
        return { status: 403, error: 'Access token verification failed' };
    }
}
