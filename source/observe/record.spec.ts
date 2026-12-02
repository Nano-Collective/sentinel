import test from 'ava';
import type {ReconcileResult} from '../dedup/reconcile.js';
import type {Finding} from '../findings/types.js';
import type {RunReport} from '../run/run.js';
import type {PackOutcome, RepoOutcome} from '../run/types.js';
import {buildRunRecord, isReadableRecord, recordFilename} from './record.js';
import {RUN_RECORD_SCHEMA_VERSION, type RunRecord} from './types.js';

console.log('\nobserve/record.spec.ts');

const TS = '2026-07-21T06:00:00.000Z';

function finding(severity: Finding['severity']): Finding {
	return {
		rule: 'p/r',
		file: 'a.ts',
		lineRange: {start: 1, end: 2},
		category: 'security',
		severity,
		confidence: 'high',
		offendingSnippet: 'x',
	};
}

function pack(
	findings: Finding[],
	overrides: Partial<PackOutcome> = {},
): PackOutcome {
	return {
		pack: 'p',
		version: '1.0.0',
		findings,
		attempts: 1,
		ok: true,
		errors: [],
		usage: {durationMs: 1000, promptTokens: 400, outputTokens: 50},
		severityOverrides: [],
		...overrides,
	};
}

function repo(name: string, packs: PackOutcome[]): RepoOutcome {
	return {repo: name, packs, missingPacks: [], unresolvedPacks: []};
}

function result(overrides: Partial<ReconcileResult> = {}): ReconcileResult {
	return {
		targetRepo: 'org/a',
		created: [],
		touched: 0,
		incremented: 0,
		resolved: 0,
		held: 0,
		suppressed: 0,
		suppressedByOverride: 0,
		errors: [],
		...overrides,
	};
}

function report(overrides: Partial<RunReport> = {}): RunReport {
	return {
		outcome: {repos: []},
		reconciled: [],
		previews: [],
		packLoadErrors: [],
		targetErrors: [],
		packRunErrors: [],
		filed: false,
		...overrides,
	};
}

test('counts findings by severity per repo and in totals', t => {
	const r = report({
		outcome: {
			repos: [
				repo('org/a', [pack([finding('critical'), finding('high')])]),
				repo('org/b', [pack([finding('high'), finding('low')])]),
			],
		},
	});
	const record = buildRunRecord(r, TS, 'audit-only');
	t.is(record.totals.repos, 2);
	t.is(record.totals.findings, 4);
	t.deepEqual(record.totals.bySeverity, {
		low: 1,
		medium: 0,
		high: 2,
		critical: 1,
	});
	t.is(record.repos[0]?.bySeverity.critical, 1);
	t.is(record.repos[0]?.packs[0]?.findings, 2);
});

test('records the timestamp and mode', t => {
	const record = buildRunRecord(report(), TS, 'dry-run');
	t.is(record.timestamp, TS);
	t.is(record.mode, 'dry-run');
	t.is(record.filing, undefined);
});

test('includes every filing counter on a live run', t => {
	const r = report({
		filed: true,
		reconciled: [
			{
				repo: 'org/a',
				result: result({
					created: [{number: 1, url: 'u'}],
					touched: 2,
					incremented: 3,
					resolved: 1,
					suppressed: 4,
					suppressedByOverride: 5,
				}),
			},
		],
	});
	const record = buildRunRecord(r, TS, 'live');
	t.deepEqual(record.filing, {
		filed: 1,
		touched: 2,
		incremented: 3,
		suppressed: 4,
		suppressedByOverride: 5,
		resolved: 1,
	});
});

test('sums every filing counter across repos', t => {
	const r = report({
		filed: true,
		reconciled: [
			{
				repo: 'org/a',
				result: result({
					created: [{number: 1, url: 'u'}],
					touched: 1,
					incremented: 2,
					resolved: 3,
					suppressed: 4,
					suppressedByOverride: 5,
				}),
			},
			{
				repo: 'org/b',
				result: result({
					created: [
						{number: 2, url: 'v'},
						{number: 3, url: 'w'},
					],
					touched: 10,
					incremented: 20,
					resolved: 30,
					suppressed: 40,
					suppressedByOverride: 50,
				}),
			},
		],
	});
	t.deepEqual(buildRunRecord(r, TS, 'live').filing, {
		filed: 3,
		touched: 11,
		incremented: 22,
		suppressed: 44,
		suppressedByOverride: 55,
		resolved: 33,
	});
});

test('a live run that reconciled nothing zeroes every filing counter', t => {
	t.deepEqual(buildRunRecord(report({filed: true}), TS, 'live').filing, {
		filed: 0,
		touched: 0,
		incremented: 0,
		suppressed: 0,
		suppressedByOverride: 0,
		resolved: 0,
	});
});

test('carries target errors', t => {
	const record = buildRunRecord(
		report({targetErrors: ['boom']}),
		TS,
		'audit-only',
	);
	t.deepEqual(record.targetErrors, ['boom']);
});

test('totals the measured model usage across every pack pass', t => {
	const r = report({
		outcome: {
			repos: [
				repo('org/a', [
					pack([], {
						attempts: 2,
						usage: {durationMs: 3000, promptTokens: 800, outputTokens: 90},
					}),
					pack([]),
				]),
				repo('org/b', [pack([])]),
			],
		},
	});
	const record = buildRunRecord(r, TS, 'audit-only');
	// 2 attempts on the first pass, 1 on each of the others.
	t.deepEqual(record.totals.usage, {
		requests: 4,
		durationMs: 5000,
		promptTokens: 1600,
		outputTokens: 190,
	});
});

test('records zeroed usage when nothing was audited', t => {
	const record = buildRunRecord(report(), TS, 'dry-run');
	t.deepEqual(record.totals.usage, {
		requests: 0,
		durationMs: 0,
		promptTokens: 0,
		outputTokens: 0,
	});
});

test('recordFilename is filesystem-safe', t => {
	t.is(recordFilename(TS), '2026-07-21T06-00-00-000Z.json');
	t.false(recordFilename(TS).includes(':'));
});

test('a pack that failed to load is carried into the durable record', t => {
	// The record is the artifact the dashboard reads back. Without this, a run
	// where every pack failed to parse persists as findings: 0 and is
	// indistinguishable from a clean estate long after the console output is
	// gone.
	const built = buildRunRecord(
		report({
			packLoadErrors: [
				{file: 'broken.md', errors: [{field: 'name', message: 'missing'}]},
			],
		}),
		TS,
		'live',
	);
	t.deepEqual(built.packLoadErrors, ['broken.md — name: missing']);
});

test('a pack that audited nothing is carried into the record with its reason', t => {
	// Before this the record kept only `ok: false` on the pack. Every scheduled
	// self-audit that timed out committed a record with no reason in it.
	const built = buildRunRecord(
		report({
			packRunErrors: [
				{
					repo: 'org/a',
					pack: 'untrusted-content',
					reason: 'run error: nanocoder timed out',
				},
			],
		}),
		TS,
		'live',
	);
	t.deepEqual(built.packRunErrors, [
		'org/a: untrusted-content — run error: nanocoder timed out',
	]);
});

test('a clean run records no packRunErrors field at all', t => {
	t.false('packRunErrors' in buildRunRecord(report(), TS, 'live'));
});

test('a pack load error with no detail still records the file', t => {
	const built = buildRunRecord(
		report({packLoadErrors: [{file: 'broken.md', errors: []}]}),
		TS,
		'live',
	);
	t.deepEqual(built.packLoadErrors, ['broken.md — could not be parsed']);
});

test('a clean run records no packLoadErrors field at all', t => {
	// Absent, not empty: an older record has no such field, and the reader must
	// not have to tell "clean" from "written before this existed".
	const built = buildRunRecord(report(), TS, 'live');
	t.false('packLoadErrors' in built);
});

test('a run that held nothing writes no held key', t => {
	// Absent is not zero. A record without the field cannot say whether the run
	// held nothing or predates the field, and the record is the durable artifact
	// — the same reason packLoadErrors is optional rather than defaulted.
	const record = buildRunRecord(
		report({filed: true, reconciled: [{repo: 'org/a', result: result()}]}),
		'2026-07-21T06:00:00.000Z',
		'live',
	);
	t.false('held' in (record.filing ?? {}));
});

test('held issues are carried into the durable record', t => {
	const record = buildRunRecord(
		report({
			filed: true,
			reconciled: [
				{repo: 'org/a', result: result({held: 2})},
				{repo: 'org/b', result: result({held: 3})},
			],
		}),
		'2026-07-21T06:00:00.000Z',
		'live',
	);
	t.is(record.filing?.held, 5, 'summed across repos');
});

test('full-pass reasons reach the durable record', t => {
	// The run report is an Actions step summary that expires. An operator asking
	// a week later why a run did a full read needs it in the record, which is
	// also their only signal that incremental scanning is not saving anything.
	const record = buildRunRecord(
		report({
			outcome: {
				repos: [
					{
						repo: 'org/a',
						packs: [pack([])],
						missingPacks: [],
						unresolvedPacks: [],
						fullPasses: [{pack: 'db-safety', reason: 'sha-unreachable'}],
					},
				],
			},
		}),
		'2026-07-21T06:00:00.000Z',
		'live',
	);
	t.is(record.repos[0]?.fullPasses?.length, 1);
	t.true(record.repos[0]?.fullPasses?.[0]?.includes('db-safety'));
	t.true(record.repos[0]?.fullPasses?.[0]?.includes('unreachable'));
});

test('a repo with no full passes writes no key', t => {
	const built = buildRunRecord(
		report({
			outcome: {
				repos: [
					{
						repo: 'org/a',
						packs: [pack([])],
						missingPacks: [],
						unresolvedPacks: [],
					},
				],
			},
		}),
		'2026-07-21T06:00:00.000Z',
		'audit-only',
	);
	t.is(built.repos[0]?.fullPasses, undefined);
});

test('a new record is stamped with the current schema version', t => {
	const record = buildRunRecord(report(), TS, 'live');
	t.is(record.schemaVersion, RUN_RECORD_SCHEMA_VERSION);
});

test('records from this version and older are readable', t => {
	// Absent means the pre-versioning shape, which differs only by fields that
	// were already optional — so it stays readable rather than being discarded.
	t.true(isReadableRecord({schemaVersion: undefined} as RunRecord));
	t.true(isReadableRecord({schemaVersion: 0} as RunRecord));
	t.true(
		isReadableRecord({schemaVersion: RUN_RECORD_SCHEMA_VERSION} as RunRecord),
	);
});

test('a record from a future schema is not readable', t => {
	// Skipped rather than parsed hopefully: a dashboard rendered from a shape
	// this build does not understand is wrong without looking wrong.
	t.false(
		isReadableRecord({
			schemaVersion: RUN_RECORD_SCHEMA_VERSION + 1,
		} as RunRecord),
	);
});
