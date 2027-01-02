/**
 * The environment handed to every `gh` spawn.
 *
 * `gh` needs a GitHub token and a handful of settings. The process that starts
 * it also holds the model API key and whatever else the runner was given: the
 * Actions OIDC token, registry tokens, cloud keys. None of those are any use to
 * `gh`, so it gets an allowlist, the same way the model subprocess does in
 * `orchestrator/env.ts`.
 *
 * SENTINEL_PASSTHROUGH_ENV is not read here. It names credentials meant for the
 * model provider, and `gh` must not receive those.
 */

import {scopeEnv} from '../orchestrator/env.js';

const GH_ENV = [
	// Authentication, for github.com and for GitHub Enterprise Server.
	'GH_TOKEN',
	'GITHUB_TOKEN',
	'GH_ENTERPRISE_TOKEN',
	'GITHUB_ENTERPRISE_TOKEN',
	'GH_HOST',
	// A local `gh auth` session: its config, and the Linux keyring that can hold
	// the token.
	'GH_CONFIG_DIR',
	'XDG_RUNTIME_DIR',
	'DBUS_SESSION_BUS_ADDRESS',
	// Behaviour an operator may have set. Dropping a telemetry opt-out would
	// silently opt them back in.
	'GH_DEBUG',
	'GH_PROMPT_DISABLED',
	'GH_NO_UPDATE_NOTIFIER',
	'GH_TELEMETRY',
	'DO_NOT_TRACK',
	// Custom CA bundles. `gh` is a Go binary and does not read Node's variable.
	'SSL_CERT_FILE',
	'SSL_CERT_DIR',
	// `gh repo clone` runs git, which may clone over SSH.
	'SSH_AUTH_SOCK',
	'GIT_SSH',
	'GIT_SSH_COMMAND',
	'GIT_SSL_CAINFO',
	'GIT_CONFIG_GLOBAL',
];

/** Build the environment for a `gh` child process. Pure and tested. */
export function buildGhEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return scopeEnv(base, GH_ENV);
}
