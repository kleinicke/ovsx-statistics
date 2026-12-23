import { and, desc, eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { extensions, jetbrainsSnapshots, snapshots, vsCodeSnapshots } from './db/schema.js';
import { AUTHOR_EXTENSIONS, AUTHOR_NAMESPACE } from '../utils.js';


// Latest count per marketplace for the author's own extensions. Exported as a
// static file because the personal website reads it cross-origin.
export async function getAuthorStats() {
	const result: Record<string, { openVsx?: number; vsCode?: number; jetbrains?: number }> = {};

	for (const name of AUTHOR_EXTENSIONS) {
		const ext = await db
			.select({ id: extensions.id })
			.from(extensions)
			.where(and(eq(extensions.namespace, AUTHOR_NAMESPACE), eq(extensions.name, name)))
			.get();
		if (!ext) continue;

		const openVsx = await db
			.select({ count: snapshots.downloadCount })
			.from(snapshots)
			.where(eq(snapshots.extensionId, ext.id))
			.orderBy(desc(snapshots.date))
			.limit(1)
			.get();
		const vsCode = await db
			.select({ count: vsCodeSnapshots.installCount })
			.from(vsCodeSnapshots)
			.where(eq(vsCodeSnapshots.extensionId, ext.id))
			.orderBy(desc(vsCodeSnapshots.date))
			.limit(1)
			.get();
		const jetbrains = await db
			.select({ count: jetbrainsSnapshots.downloadCount })
			.from(jetbrainsSnapshots)
			.where(eq(jetbrainsSnapshots.extensionId, ext.id))
			.orderBy(desc(jetbrainsSnapshots.date))
			.limit(1)
			.get();

		result[name] = { openVsx: openVsx?.count, vsCode: vsCode?.count, jetbrains: jetbrains?.count };
	}

	return { generatedAt: new Date().toISOString(), extensions: result };
}
