import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * `npm run dev:me` only. Signs the page in as whoever the GitHub CLI is signed in as on
 * this computer, so nothing has to be pasted. The token goes straight from `gh` to the
 * page running on localhost: it is never printed, written to a file, or built into the
 * published site. Requests that do not come from the page itself are refused.
 */
function devGitHubLogin(): Plugin {
  return {
    name: 'dev-github-login',
    apply: 'serve',
    configureServer(server) {
      if (process.env.PXH_DEV_GH !== '1') return;
      server.middlewares.use('/__dev/github-token', (req, res) => {
        const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
        const site = req.headers['sec-fetch-site'];
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        if (!['localhost', '127.0.0.1', '[::1]'].includes(host) || (site && site !== 'same-origin')) {
          res.statusCode = 403;
          res.end('{"error":"forbidden"}');
          return;
        }
        try {
          const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
          res.end(JSON.stringify({ token }));
        } catch {
          res.statusCode = 503;
          res.end('{"error":"The GitHub CLI is not signed in. Run: gh auth login"}');
        }
      });
    },
  };
}

// base './' keeps every asset path relative, so the same build works at
// https://<owner>.github.io/<repo>/ and on any other static host.
export default defineConfig({
  base: './',
  plugins: [react(), devGitHubLogin()],
});
