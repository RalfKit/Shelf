import { afterEach, describe, expect, it, vi } from 'vitest';
import { startSequentialPoll } from './poll-status.js';

afterEach(() => {
	vi.useRealTimers();
});

describe('startSequentialPoll', () => {
	it('starts the next poll only after the previous request finishes', async () => {
		vi.useFakeTimers();
		let inFlight = 0;
		let maxInFlight = 0;
		let calls = 0;
		const task = vi.fn(async () => {
			calls += 1;
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			await Promise.resolve();
			inFlight -= 1;
		});

		const stop = startSequentialPoll(task, 2000);
		await vi.advanceTimersByTimeAsync(0);
		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1999);
		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1);
		expect(calls).toBe(2);
		expect(maxInFlight).toBe(1);

		stop();
		await vi.advanceTimersByTimeAsync(4000);
		expect(calls).toBe(2);
	});

	it('does not overlap a slow status request', async () => {
		vi.useFakeTimers();
		let release: (() => void) | undefined;
		let calls = 0;
		const task = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					calls += 1;
					release = resolve;
				})
		);

		const stop = startSequentialPoll(task, 2000);
		await Promise.resolve();
		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(5000);
		expect(calls).toBe(1);

		release?.();
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(2000);
		expect(calls).toBe(2);

		stop();
	});
});
