/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			experimental: {
				remoteFunctions: true
			}
		})
	],
	test: {
		environment: 'node',
		include: ['src/**/*.{test,spec}.{js,ts}', '.github/scripts/**/*.test.{js,ts}'],
		env: {
			DATABASE_URL: '/tmp/shelf-vitest.sqlite',
			BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
			BETTER_AUTH_URL: 'http://localhost:5173'
		}
	}
});
