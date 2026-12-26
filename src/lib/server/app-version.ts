import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SEMVER = /^v?(\d+\.\d+\.\d+)$/;

export type AppVersionSources = {
	envVersion?: string | null;
	stampedVersion?: string | null;
	releaseFile?: string | null;
	gitTag?: string | null;
	packageVersion?: string | null;
};

export function formatAppVersion(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const match = raw.trim().match(SEMVER);
	return match ? `v${match[1]}` : null;
}

export function resolveAppVersion(sources: AppVersionSources): string {
	return (
		formatAppVersion(sources.envVersion) ??
		formatAppVersion(sources.stampedVersion) ??
		formatAppVersion(sources.releaseFile) ??
		formatAppVersion(sources.gitTag) ??
		formatAppVersion(sources.packageVersion) ??
		'v0.0.0'
	);
}

function readTextFile(path: string): string | null {
	try {
		return readFileSync(path, 'utf8');
	} catch {
		return null;
	}
}

function readPackageVersion(cwd: string): string | null {
	const raw = readTextFile(join(cwd, 'package.json'));
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as { version?: unknown };
		return typeof parsed.version === 'string' ? parsed.version : null;
	} catch {
		return null;
	}
}

function readGitTag(cwd: string): string | null {
	try {
		return execFileSync('git', ['describe', '--tags', '--abbrev=0'], {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		});
	} catch {
		return null;
	}
}

let cached: string | undefined;

export function appVersion(cwd = process.cwd()): string {
	if (cached) return cached;
	cached = resolveAppVersion({
		envVersion: process.env.SHELF_VERSION,
		stampedVersion: readTextFile(join(cwd, 'shelf-version')),
		releaseFile: readTextFile(join(cwd, 'release-version.txt')),
		gitTag: readGitTag(cwd),
		packageVersion: readPackageVersion(cwd)
	});
	return cached;
}
