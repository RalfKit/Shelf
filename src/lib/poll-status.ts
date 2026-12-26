export function startSequentialPoll(task: () => Promise<unknown>, intervalMs = 2000) {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const schedule = () => {
		if (stopped) return;
		timer = setTimeout(() => {
			void run();
		}, intervalMs);
	};

	const run = async () => {
		if (stopped) return;
		try {
			await task();
		} catch {
			// Keep polling after a failed status request.
		} finally {
			schedule();
		}
	};

	void run();

	return () => {
		stopped = true;
		if (timer !== undefined) clearTimeout(timer);
	};
}
