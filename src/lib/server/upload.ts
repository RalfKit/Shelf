import { maxImportUploadBytes } from '#lib/file-import.js';

export async function readImportUpload(request: Request) {
	const form = await request.formData();
	const file = form.get('file');
	if (!(file instanceof File) || file.size === 0) {
		return { ok: false as const, error: 'Bitte eine Datei auswählen.', form };
	}
	if (file.size > maxImportUploadBytes) {
		return { ok: false as const, error: 'Die Datei ist größer als 8 MB.', form };
	}
	return { ok: true as const, text: await file.text(), form };
}
