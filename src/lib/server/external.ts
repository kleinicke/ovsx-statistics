import { and, eq, sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { extensions, extensionTags, snapshots } from './db/schema.js';
import { saveMetrics } from './metrics.js';

export interface ExternalItem {
	namespace: string;
	name: string;
	displayName: string;
	description: string | null;
	repoUrl: string;
	pinned: boolean;
	tag: string;
	/** The charted series: a cumulative count (daily numbers come from consecutive snapshots). */
	count: number;
	version: string;
	/** Further numbers for source_metrics. */
	metrics: Record<string, number>;
}

// Store one pseudo-extension (namespace = source) and today's snapshot, like the Zenodo and YouTube scrapers do.
export async function saveExternal(item: ExternalItem, date: string, scrapedAt: string): Promise<void> {
	const meta = {
		displayName: item.displayName,
		description: item.description,
		repoUrl: item.repoUrl,
		pinned: item.pinned
	};
	await db
		.insert(extensions)
		.values({ namespace: item.namespace, name: item.name, ...meta })
		.onConflictDoUpdate({ target: [extensions.namespace, extensions.name], set: meta });
	const ext = await db
		.select({ id: extensions.id })
		.from(extensions)
		.where(and(eq(extensions.namespace, item.namespace), eq(extensions.name, item.name)))
		.get();

	await db.insert(extensionTags).values({ extensionId: ext!.id, tag: item.tag }).onConflictDoNothing();
	await db
		.insert(snapshots)
		.values({ extensionId: ext!.id, date, scrapedAt, downloadCount: item.count, version: item.version })
		.onConflictDoUpdate({
			target: [snapshots.extensionId, snapshots.date],
			set: {
				downloadCount: sql`excluded.download_count`,
				version: sql`excluded.version`,
				scrapedAt: sql`excluded.scraped_at`
			}
		});
	await saveMetrics(ext!.id, date, item.metrics);
}
