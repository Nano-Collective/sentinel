import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';
import test from 'ava';
import {prepareRepo} from '../run/clone.js';
import {ghRepoLister} from '../run/repo-lister.js';
import {ghIssueClient} from './gh-client.js';
import {buildGhEnv} from './gh-env.js';

console.log('\nissues/gh-env.spec.ts');

const SECRETS = {
	SENTINEL_MODEL_KEY: 'model-secret',
	ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'oidc-secret',
	ACTIONS_RUNTIME_TOKEN: 'cache-secret',
	NPM_TOKEN: 'npm-secret',
	AWS_SECRET_ACCESS_KEY: 'aws-secret',
};

test('buildGhEnv keeps the tokens gh authenticates with', t => {
	const tokens = {
		GH_TOKEN: 'a',
		GITHUB_TOKEN: 'b',
		GH_ENTERPRISE_TOKEN: 'c',
		GITHUB_ENTERPRISE_TOKEN: 'd',
	};
	t.deepEqual(buildGhEnv({PATH: '/bin', ...tokens, ...SECRETS}), {
		PATH: '/bin',
		...tokens,
	});
});

test('buildGhEnv keeps what a local session and an SSH clone depend on', t => {
	const settings = {
		HOME: '/home/me',
		GH_HOST: 'github.example.com',
		GH_CONFIG_DIR: '/home/me/gh',
		DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
		HTTPS_PROXY: 'http://proxy:3128',
		SSL_CERT_FILE: '/etc/ca.pem',
		SSH_AUTH_SOCK: '/tmp/agent.sock',
		GH_TELEMETRY: '0',
	};
	t.deepEqual(buildGhEnv({...settings, ...SECRETS}), settings);
});

test('buildGhEnv does not let the model passthrough reach gh', t => {
	const env = buildGhEnv({
		GH_TOKEN: 'a',
		OPENAI_API_KEY: 'model-secret',
		SENTINEL_PASSTHROUGH_ENV: 'OPENAI_API_KEY',
	});
	t.deepEqual(env, {GH_TOKEN: 'a'});
});

/**
 * Run `action` with a stand-in `gh` first on PATH and secrets in the parent
 * environment, and return the environment that `gh` was started with.
 */
async function envSeenByGh(
	action: (dir: string) => Promise<unknown>,
): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), 'sentinel-gh-env-'));
	const bin = join(dir, 'bin');
	mkdirSync(bin);
	const gh = join(bin, 'gh');
	writeFileSync(gh, '#!/bin/sh\nenv > "$HOME/seen"\necho "[]"\n');
	chmodSync(gh, 0o755);

	const before = {...process.env};
	Object.assign(process.env, SECRETS, {
		PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
		HOME: dir,
		GH_TOKEN: 'github-token',
	});
	try {
		await action(dir);
		return readFileSync(join(dir, 'seen'), 'utf8');
	} finally {
		for (const name of Object.keys(process.env)) {
			if (!(name in before)) {
				delete process.env[name];
			}
		}
		Object.assign(process.env, before);
		rmSync(dir, {recursive: true, force: true});
	}
}

const SPAWNS: Record<string, (dir: string) => Promise<unknown>> = {
	'filing issues': () =>
		ghIssueClient.listIssues({repo: 'my-org/api', label: 'sentinel'}),
	'listing repositories': () => ghRepoLister.list('my-org'),
	'cloning a repository': dir =>
		prepareRepo('my-org/api', join(dir, 'checkout')),
};

// The stand-in is a shell script, which Windows cannot start as `gh`.
const posixTest = process.platform === 'win32' ? test.skip : test;

for (const [name, action] of Object.entries(SPAWNS)) {
	posixTest(`${name} starts gh with the token and no other secret`, async t => {
		const seen = await envSeenByGh(action);
		t.regex(seen, /^GH_TOKEN=github-token$/m);
		for (const secret of Object.keys(SECRETS)) {
			t.notRegex(seen, new RegExp(`^${secret}=`, 'm'));
		}
	});
}
