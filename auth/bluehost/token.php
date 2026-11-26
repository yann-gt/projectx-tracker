<?php
// Sign-in exchange for the tracker.
//
// GitHub sends each person back to the tracker with a one-time code. Turning that
// code into an access token needs the app's client secret, which must never be in
// the browser. This file holds the secret on your server and does the swap.
//
// Setup: copy gh-oauth-config.sample.php to gh-oauth-config.php, fill it in, and
// upload both files to a folder of your site (for example public_html/gh-auth/).
// Then put the public address of this file in the tracker's config.json as
// "authProxyUrl".

$config = require __DIR__ . '/gh-oauth-config.php';

$origin  = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = in_array($origin, $config['allowed_origins'], true);

if ($allowed) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 600');
}
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code($allowed ? 204 : 403);
    exit;
}

header('Content-Type: application/json');
header('Cache-Control: no-store');

function reply(int $status, array $body): void
{
    http_response_code($status);
    echo json_encode($body);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    reply(405, ['error' => 'method_not_allowed']);
}
if (!$allowed) {
    reply(403, ['error' => 'origin_not_allowed', 'error_description' => 'This address is not on the list of sites allowed to sign in.']);
}

// Fail closed: with no list of allowed accounts, nobody signs in.
$people = array_values(array_filter(array_map(
    static fn ($v) => strtolower(trim((string) $v)),
    $config['allowed_logins'] ?? []
)));
if (count($people) === 0) {
    reply(503, ['error' => 'not_configured', 'error_description' => 'Sign-in is not open yet: the list of allowed accounts has not been set.']);
}

$github = rtrim($config['github_base'] ?? 'https://github.com', '/');
$api    = rtrim($config['api_base'] ?? 'https://api.github.com', '/');

$in = json_decode(file_get_contents('php://input'), true);
if (!is_array($in)) {
    reply(400, ['error' => 'bad_request']);
}

$fields = [
    'client_id'     => $config['client_id'],
    'client_secret' => $config['client_secret'],
];
if (!empty($in['refresh_token']) && is_string($in['refresh_token'])) {
    $fields['grant_type']    = 'refresh_token';
    $fields['refresh_token'] = $in['refresh_token'];
} elseif (!empty($in['code']) && is_string($in['code'])) {
    $fields['code'] = $in['code'];
    if (!empty($in['redirect_uri']) && is_string($in['redirect_uri'])) {
        $fields['redirect_uri'] = $in['redirect_uri'];
    }
    if (!empty($in['code_verifier']) && is_string($in['code_verifier'])) {
        $fields['code_verifier'] = $in['code_verifier'];
    }
} else {
    reply(400, ['error' => 'bad_request', 'error_description' => 'Expected a code or a refresh_token.']);
}

$ch = curl_init($github . '/login/oauth/access_token');
curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query($fields),
    CURLOPT_HTTPHEADER     => ['Accept: application/json', 'User-Agent: project-x-haiti-tracker'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
]);
$raw = curl_exec($ch);
if ($raw === false) {
    reply(502, ['error' => 'github_unreachable', 'error_description' => curl_error($ch)]);
}
curl_close($ch);

$data = json_decode($raw, true);
if (!is_array($data)) {
    reply(502, ['error' => 'github_unreadable']);
}
if (!empty($data['error'])) {
    reply(400, ['error' => $data['error'], 'error_description' => $data['error_description'] ?? '']);
}

if (empty($data['access_token'])) {
    reply(502, ['error' => 'no_token', 'error_description' => 'GitHub did not return a token' . (isset($data['message']) ? ': ' . $data['message'] : '.')]);
}

// Who is this? Only accounts on the list get their token.
$ch = curl_init($api . '/user');
curl_setopt_array($ch, [
    CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . $data['access_token'], 'Accept: application/vnd.github+json', 'User-Agent: project-x-haiti-tracker'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
]);
$who = json_decode((string) curl_exec($ch), true);
curl_close($ch);
if (!is_array($who) || empty($who['login'])) {
    reply(502, ['error' => 'identity_unknown', 'error_description' => 'Could not confirm which GitHub account signed in.']);
}
if (!in_array(strtolower($who['login']), $people, true) && !in_array((string) ($who['id'] ?? ''), $people, true)) {
    // Withdraw the authorization GitHub just recorded, so nothing is left behind. Best effort.
    $ch = curl_init($api . '/applications/' . rawurlencode($config['client_id']) . '/grant');
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => 'DELETE',
        CURLOPT_USERPWD        => $config['client_id'] . ':' . $config['client_secret'],
        CURLOPT_POSTFIELDS     => json_encode(['access_token' => $data['access_token']]),
        CURLOPT_HTTPHEADER     => ['Accept: application/vnd.github+json', 'Content-Type: application/json', 'User-Agent: project-x-haiti-tracker'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    curl_exec($ch);
    curl_close($ch);
    reply(403, ['error' => 'not_allowed', 'error_description' => 'This tracker is private. Your GitHub account is not on its list.']);
}

// Pass on only what the tracker needs.
$out = [];
foreach (['access_token', 'refresh_token', 'expires_in', 'refresh_token_expires_in', 'scope', 'token_type'] as $key) {
    if (isset($data[$key])) {
        $out[$key] = $data[$key];
    }
}
reply(200, $out);
