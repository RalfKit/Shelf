import { loadTitlePage, titleActions } from '#lib/server/title-page.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadTitlePage(event, 'movie');

export const actions = titleActions('movie') satisfies Actions;
