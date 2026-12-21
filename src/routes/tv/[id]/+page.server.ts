import { loadTitlePage, titleActions } from '#lib/server/title-page.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadTitlePage(event, 'tv');

export const actions = titleActions('tv') satisfies Actions;
