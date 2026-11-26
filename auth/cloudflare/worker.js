// Sign-in exchange for the tracker, as a Cloudflare Worker (an alternative to auth/bluehost/token.php).
//
// Set these in the Worker's settings (Variables and Secrets). None of them is in the
// tracker's public code or page.
//   GITHUB_CLIENT_ID      text
//   GITHUB_CLIENT_SECRET  secret
//   ALLOWED_ORIGINS       text, comma separated, e.g. https://your-org.github.io,http://localhost:5173
//   ALLOWED_LOGINS        secret, comma separated: the GitHub usernames (or numeric account IDs)
//                         allowed to sign in. Anyone else is refused. Required.
// Then put the Worker's address in the tracker's config.json as "authProxyUrl".

const GITHUB = 'https://github.com';
const API = 'https://api.github.com';
const UA = 'project-x-haiti-tracker';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).includes(origin);
    const cors = allowed
      ? {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
        }
      : {};
    const reply = (status, body) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
      });

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    if (!allowed) return reply(403, { error: 'origin_not_allowed' });

    // Fail closed: with no list, nobody signs in.
    const people = (env.ALLOWED_LOGINS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (people.length === 0) {
      return reply(503, { error: 'not_configured', error_description: 'Sign-in is not open yet: the list of allowed accounts has not been set.' });
    }

    let input;
    try {
      input = await request.json();
    } catch {
      return reply(400, { error: 'bad_request' });
    }

    const fields = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET });
    if (typeof input?.refresh_token === 'string' && input.refresh_token) {
      fields.set('grant_type', 'refresh_token');
      fields.set('refresh_token', input.refresh_token);
    } else if (typeof input?.code === 'string' && input.code) {
      fields.set('code', input.code);
      if (typeof input.redirect_uri === 'string') fields.set('redirect_uri', input.redirect_uri);
      if (typeof input.code_verifier === 'string') fields.set('code_verifier', input.code_verifier);
    } else {
      return reply(400, { error: 'bad_request', error_description: 'Expected a code or a refresh_token.' });
    }

    let data;
    try {
      const res = await fetch(`${GITHUB}/login/oauth/access_token`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'User-Agent': UA },
        body: fields,
      });
      data = await res.json();
    } catch {
      return reply(502, { error: 'github_unreachable' });
    }
    if (data.error) return reply(400, { error: data.error, error_description: data.error_description ?? '' });
    if (!data.access_token) {
      return reply(502, { error: 'no_token', error_description: `GitHub did not return a token${data.message ? `: ${data.message}` : '.'}` });
    }

    // Who is this? Only accounts on the list get their token.
    let who;
    try {
      const res = await fetch(`${API}/user`, {
        headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA },
      });
      who = res.ok ? await res.json() : null;
    } catch {
      who = null;
    }
    if (!who?.login) return reply(502, { error: 'identity_unknown', error_description: 'Could not confirm which GitHub account signed in.' });
    if (!people.includes(String(who.login).toLowerCase()) && !people.includes(String(who.id))) {
      // Withdraw the authorization GitHub just recorded, so nothing is left behind. Best effort.
      try {
        await fetch(`${API}/applications/${env.GITHUB_CLIENT_ID}/grant`, {
          method: 'DELETE',
          headers: {
            Authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': UA,
          },
          body: JSON.stringify({ access_token: data.access_token }),
        });
      } catch {
        /* the token was never handed out; nothing more to do */
      }
      return reply(403, { error: 'not_allowed', error_description: 'This tracker is private. Your GitHub account is not on its list.' });
    }

    const out = {};
    for (const key of ['access_token', 'refresh_token', 'expires_in', 'refresh_token_expires_in', 'scope', 'token_type']) {
      if (data[key] !== undefined) out[key] = data[key];
    }
    return reply(200, out);
  },
};
