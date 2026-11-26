<?php
// Copy this file to gh-oauth-config.php and fill it in. Never commit the copy:
// it holds the secret of your GitHub OAuth app.
return [
    'client_id'     => 'Ov23li................',
    'client_secret' => '........................................',
    // The exact sites allowed to use this exchange: scheme + host, no path, no trailing slash.
    // The GitHub usernames (or numeric account IDs) allowed to sign in. Anyone else is refused.
    // This list stays on the server: it is never part of the tracker's public page or code.
    'allowed_logins' => [
        'your-github-username',
    ],
    'allowed_origins' => [
        'https://YOUR-ORG.github.io',
        'http://localhost:5173',
    ],
];
