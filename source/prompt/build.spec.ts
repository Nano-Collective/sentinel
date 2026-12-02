import test from 'ava';
import {MAX_LINE} from '../findings/types.js';
import type {RulePack} from '../rule-packs/types.js';
import {buildAuditPrompt} from './build.js';

console.log('\nprompt/build.spec.ts');

function pack(overrides: Partial<RulePack['manifest']> = {}): RulePack {
	return {
		manifest: {
			name: 'solana-anchor',
			version: '1.2.0',
			description: '',
			appliesTo: {paths: ['programs/**/*.rs'], languages: ['rust']},
			severityWeighting: {'missing-signer-check': 'critical'},
			dependsOn: [],
			category: 'security',
			...overrides,
		},
		body: '# Audit\n\nFlag missing signer checks.',
	};
}

test('includes the pack body as the audit instructions', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/vault/lib.rs', content: 'fn main() {}'}],
	});
	t.true(prompt.includes('## Audit instructions'));
	t.true(prompt.includes('Flag missing signer checks.'));
});

test('scopes files by the pack applies_to and reports both sets', t => {
	const result = buildAuditPrompt({
		pack: pack(),
		files: [
			{path: 'programs/vault/lib.rs', content: 'a'},
			{path: 'app/index.ts', content: 'b'},
		],
	});
	t.deepEqual(result.includedFiles, ['programs/vault/lib.rs']);
	t.deepEqual(result.skippedFiles, ['app/index.ts']);
	t.true(result.prompt.includes('programs/vault/lib.rs'));
	t.false(result.prompt.includes('app/index.ts'));
});

test('an empty applies_to scope applies to every file', t => {
	const result = buildAuditPrompt({
		pack: pack({appliesTo: {paths: [], languages: []}}),
		files: [{path: 'anything.py', content: 'x'}],
	});
	t.deepEqual(result.includedFiles, ['anything.py']);
});

test('numbers file lines for line_range accuracy', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack({appliesTo: {paths: [], languages: []}}),
		files: [{path: 'a.rs', content: 'line one\nline two'}],
	});
	t.true(prompt.includes('1| line one'));
	t.true(prompt.includes('2| line two'));
});

test('states the snake_case reporting contract with the allowed scales', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/x.rs', content: 'x'}],
	});
	t.true(prompt.includes('"line_range"'));
	t.true(prompt.includes('"offending_snippet"'));
	t.true(prompt.includes('"low", "medium", "high", "critical"'));
	t.true(prompt.includes('"low", "medium", "high"'));
	t.true(prompt.includes('Return [] if you find nothing.'));
});

// The validator is the hard gate, but a prompt describing a looser contract
// than it enforces costs a whole model run before anything gets filed. Pin the
// two together: line numbers are integers, bounded by the same MAX_LINE.
test('advertises the line_range bounds the validator enforces', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/x.rs', content: 'x'}],
	});
	t.true(prompt.includes('{"start": <integer>, "end": <integer>}'));
	t.true(prompt.includes(`1 <= start <= end <= ${MAX_LINE}`));
});

test('renders severity weighting when present', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/x.rs', content: 'x'}],
	});
	t.true(prompt.includes('## Severity weighting'));
	t.true(prompt.includes('missing-signer-check: critical'));
});

test('omits severity weighting when empty', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack({severityWeighting: {}}),
		files: [{path: 'programs/x.rs', content: 'x'}],
	});
	t.false(prompt.includes('## Severity weighting'));
});

test('includes repo name, notes, and context files', t => {
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/x.rs', content: 'x'}],
		repoName: 'my-org/my-program',
		repoNotes: 'This program handles user funds.',
		context: [{path: 'Anchor.toml', content: '[programs]'}],
	});
	t.true(prompt.includes('`my-org/my-program`'));
	t.true(prompt.includes('## Additional context'));
	t.true(prompt.includes('This program handles user funds.'));
	t.true(prompt.includes('Anchor.toml'));
});

test('notes when no files match the scope', t => {
	const result = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'app/index.ts', content: 'x'}],
	});
	t.deepEqual(result.includedFiles, []);
	t.true(
		result.prompt.includes("No files matched this pack's applies_to scope"),
	);
});

test('the output contract bounds what comes before the array, not just after', t => {
	// A model that narrated its way through the files and then emitted the
	// fence was following the old contract exactly — until the output ceiling
	// cut it off mid-sentence, and a well-done audit came back as malformed.
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/a.rs', content: 'fn main() {}'}],
		repoName: 'org/repo',
	});
	t.true(prompt.includes('Write nothing after that line.'));
	t.true(prompt.includes('Write nothing before the fence either.'));
	t.true(prompt.includes('Do not narrate the analysis'));
});

test('the prompt says the listed files are the whole scope', t => {
	// "Files under audit" alone read to a model with read tools as a sample of
	// the repository: it re-read the listed files, surveyed the rest, and
	// timed out with nothing reported. The scope has to be stated, and it
	// has to come before the files.
	const {prompt} = buildAuditPrompt({
		pack: pack(),
		files: [{path: 'programs/a.rs', content: 'fn main() {}'}],
	});
	const scope = prompt.indexOf('complete scope of this audit');
	t.true(scope > prompt.indexOf('## Files under audit'));
	t.true(scope < prompt.indexOf('===== FILE: programs/a.rs'));
	t.true(prompt.includes('do not survey'));
});
