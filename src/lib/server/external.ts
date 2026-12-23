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
	/** Earlier days of the series, for sources that report them. */
	history?: { date: string; count: number }[];
	/** Further numbers for source_metrics. */
	metrics: Record<string, number>;
}

// Store one pseudo-extension (namespace = source) and today's snapshot, like the Zenodo scraper does.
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
	// Today's row comes last and replaces a history row of the same date
	const series = [...(item.history ?? []).filter((h) => h.date < date), { date, count: item.count }];
	// In chunks: a long history would exceed the statement's parameter limit
	for (let i = 0; i < series.length; i += 500) {
		await db
			.insert(snapshots)
			.values(
				series.slice(i, i + 500).map((h) => ({
					extensionId: ext!.id,
					date: h.date,
					scrapedAt,
					downloadCount: h.count,
					version: item.version
				}))
			)
			.onConflictDoUpdate({
				target: [snapshots.extensionId, snapshots.date],
				set: {
					downloadCount: sql`excluded.download_count`,
					version: sql`excluded.version`,
					scrapedAt: sql`excluded.scraped_at`
				}
			});
	}
	await saveMetrics(ext!.id, date, item.metrics);
}
