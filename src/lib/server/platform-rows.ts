import { and, eq, inArray } from 'drizzle-orm';
import { db } from './db/index.js';
import { jetbrainsSnapshots, snapshots, vsCodeSnapshots } from './db/schema.js';
import { AUTHOR_EXTENSIONS, AUTHOR_NAMESPACE, type PlatformId } from '../utils.js';
import type { LeaderboardRow } from '../types.js';

interface Dates {
	date: string;
	prevDate?: string;
	weekDate?: string;
	sparkDates: string[];
}

const SERIES: [PlatformId, typeof snapshots | typeof vsCodeSnapshots | typeof jetbrainsSnapshots][] = [
	['openvsx', snapshots],
	['vscode', vsCodeSnapshots],
	['jetbrains', jetbrainsSnapshots]
];

async function countsByDate(platform: PlatformId, extensionId: number, dates: string[]) {
	const table = SERIES.find(([id]) => id === platform)![1];
	const count = 'installCount' in table ? table.installCount : table.downloadCount;
	const rows = await db
		.select({ date: table.date, count })
		.from(table)
		.where(and(eq(table.extensionId, extensionId), inArray(table.date, dates)))
		.all();
	return new Map(rows.map((r) => [r.date, r.count]));
}

// One row per marketplace for the author's extensions. They link to the extension's own detail page,
// which shows all marketplaces together.
export async function getPlatformRows(
	rows: LeaderboardRow[],
	{ date, prevDate, weekDate, sparkDates }: Dates
): Promise<LeaderboardRow[]> {
	const dates = [date, prevDate, weekDate, ...sparkDates].filter((d): d is string => !!d);
	const result: LeaderboardRow[] = [];
	const own = rows.filter((r) => r.namespace === AUTHOR_NAMESPACE && AUTHOR_EXTENSIONS.includes(r.name));

	for (const ext of own) {
		for (const [index, [platform]] of SERIES.entries()) {
			const counts = await countsByDate(platform, ext.id, dates);
			const current = counts.get(date);
			if (current === undefined) continue;
			const since = (d: string | undefined) => {
				const before = d ? counts.get(d) : undefined;
				return before === undefined ? null : current - before;
			};
			const sparkline = sparkDates.slice(1).map((d, i) => {
				const prev = counts.get(sparkDates[i]);
				const curr = counts.get(d);
				return prev !== undefined && curr !== undefined ? curr - prev : null;
			});
			result.push({
				rank: ext.rank,
				// Negative: must not collide with the extension ids used as list keys
				id: -(ext.id * SERIES.length + index),
				namespace: ext.namespace,
				name: ext.name,
				displayName: ext.displayName,
				platform,
				downloadCount: current,
				version: ext.version,
				delta: since(prevDate),
				delta7: since(weekDate),
				sparkline: sparkline.some((d) => d !== null) ? sparkline : undefined
			});
		}
	}
	return result;
}
