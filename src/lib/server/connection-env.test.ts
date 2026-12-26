import { describe, expect, it } from 'vitest';
import {
	effectiveConnection,
	envBadgeActive,
	envConnectionConfigured,
	fieldSource,
	nextAllowInsecureTls,
	resetClientId,
	resetConnectionOverrides
} from './connection-env.js';

describe('resetConnectionOverrides', () => {
	it('clears url, api key, and tls when every matching .env value is set', () => {
		expect(
			resetConnectionOverrides({
				dbUrl: 'http://sonarr:8989',
				dbApiKey: 'db-key',
				dbAllowInsecureTls: false,
				envUrl: 'http://nas.local:8989',
				envApiKey: 'env-key',
				envTlsConfigured: true
			})
		).toEqual({
			url: null,
			apiKey: null,
			allowInsecureTls: null
		});
	});

	it('preserves the DB url when only the API key is set in .env', () => {
		expect(
			resetConnectionOverrides({
				dbUrl: 'http://sonarr:8989',
				dbApiKey: 'db-key',
				dbAllowInsecureTls: true,
				envUrl: '',
				envApiKey: 'env-key',
				envTlsConfigured: false
			})
		).toEqual({
			url: 'http://sonarr:8989',
			apiKey: null,
			allowInsecureTls: true
		});
	});

	it('does not re-save a stale DB url after a full connection reset', () => {
		const reset = resetConnectionOverrides({
			dbUrl: 'http://jellyfin:8096',
			dbApiKey: 'stale-db-key',
			dbAllowInsecureTls: false,
			envUrl: 'http://nas.local:8096',
			envApiKey: 'env-jellyfin-key',
			envTlsConfigured: true
		});
		expect(reset.url).toBeNull();
		expect(
			effectiveConnection({
				dbUrl: reset.url,
				dbApiKey: reset.apiKey,
				dbAllowInsecureTls: reset.allowInsecureTls,
				envUrl: 'http://nas.local:8096',
				envApiKey: 'env-jellyfin-key',
				envAllowInsecureTls: true
			})
		).toEqual({
			url: 'http://nas.local:8096',
			apiKey: 'env-jellyfin-key',
			allowInsecureTls: true
		});
	});
});

describe('resetClientId', () => {
	it('clears the DB client id only when TRAKT_CLIENT_ID is set', () => {
		expect(resetClientId('db-client', 'env-client')).toBeNull();
		expect(resetClientId('db-client', '')).toBe('db-client');
	});
});

describe('nextAllowInsecureTls', () => {
	it('keeps the DB tls override empty when the checkbox still matches .env', () => {
		expect(
			nextAllowInsecureTls({
				submitted: true,
				current: null,
				envValue: true,
				envConfigured: true
			})
		).toBeNull();
	});

	it('stores an explicit tls override when the checkbox differs from .env', () => {
		expect(
			nextAllowInsecureTls({
				submitted: false,
				current: null,
				envValue: true,
				envConfigured: true
			})
		).toBe(false);
	});
});

describe('.env badge status', () => {
	it('marks .env as active when the connection currently uses env values', () => {
		const envConfigured = envConnectionConfigured({
			url: 'http://nas.local:8989',
			apiKey: 'env-key',
			tls: 'true'
		});
		expect(
			envBadgeActive({
				envConfigured,
				urlSource: fieldSource('', 'http://nas.local:8989'),
				keySource: fieldSource('', 'env-key')
			})
		).toBe(true);
	});

	it('marks .env as overridden when DB values currently supply the connection', () => {
		const envConfigured = envConnectionConfigured({
			url: 'http://nas.local:8989',
			apiKey: 'env-key',
			tls: 'true'
		});
		expect(
			envBadgeActive({
				envConfigured,
				urlSource: fieldSource('http://sonarr:8989', 'http://nas.local:8989'),
				keySource: fieldSource('db-key', 'env-key')
			})
		).toBe(false);
	});

	it('marks .env as active after a partial reset that falls back to the env API key', () => {
		const envConfigured = envConnectionConfigured({ apiKey: 'env-key' });
		expect(
			envBadgeActive({
				envConfigured,
				urlSource: fieldSource('http://sonarr:8989', ''),
				keySource: fieldSource('', 'env-key')
			})
		).toBe(true);
	});
});
