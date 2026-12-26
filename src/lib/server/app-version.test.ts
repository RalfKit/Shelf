import { describe, expect, it } from 'vitest';
import { formatAppVersion, resolveAppVersion } from './app-version.js';

describe('formatAppVersion', () => {
	it('normalizes release versions to a v-prefixed semver', () => {
		expect(formatAppVersion('1.1.0')).toBe('v1.1.0');
		expect(formatAppVersion('v1.1.0')).toBe('v1.1.0');
		expect(formatAppVersion('  v1.0.0\n')).toBe('v1.0.0');
	});

	it('rejects empty or non-release values', () => {
		expect(formatAppVersion(null)).toBeNull();
		expect(formatAppVersion('')).toBeNull();
		expect(formatAppVersion('dev')).toBeNull();
		expect(formatAppVersion('1.1')).toBeNull();
		expect(formatAppVersion('v1.1.0-2-gabc1234')).toBeNull();
	});
});

describe('resolveAppVersion', () => {
	it('prefers the Docker/runtime stamp over package.json', () => {
		expect(
			resolveAppVersion({
				envVersion: '1.1.0',
				stampedVersion: '1.0.0',
				releaseFile: '1.0.0',
				gitTag: 'v1.0.0',
				packageVersion: '0.0.1'
			})
		).toBe('v1.1.0');
	});

	it('uses the stamped release file when no environment version is set', () => {
		expect(
			resolveAppVersion({
				stampedVersion: '1.1.0\n',
				packageVersion: '0.0.1'
			})
		).toBe('v1.1.0');
	});

	it('falls back to the latest git tag before the placeholder package version', () => {
		expect(
			resolveAppVersion({
				gitTag: 'v1.1.0',
				packageVersion: '0.0.1'
			})
		).toBe('v1.1.0');
	});

	it('uses package.json when no release stamp is available', () => {
		expect(resolveAppVersion({ packageVersion: '0.0.1' })).toBe('v0.0.1');
	});
});
