import { and, desc, eq, lte } from 'drizzle-orm';
import { db } from './db/index.js';
import { extensions, snapshots } from './db/schema.js';
import { fetchJson } from './http.js';
import { saveExternal, type ExternalItem } from './external.js';
import { COMFY_NAMESPACE, CRATES_NAMESPACE, NPM_NAMESPACE, PYPI_NAMESPACE } from '../utils.js';

// Packages on package registries: the author's own and, for comparison, other barcode libraries.
// (Barleader is on no registry; its GitHub release downloads are tracked in github-scraper.ts.)
const COMFY_NODES = ['fastforks'];
const NPM_PACKAGES = ['tapirscan', 'zxing-wasm', 'rxing-wasm', 'zedbar'];
const PYPI_PACKAGES = ['fastforks', 'tapirscan', 'zxing-cpp'];
const CRATES = ['tapirscan', 'rxing', 'zedbar', 'zxing-cpp'];
const OWN_PACKAGES = new Set(['fastforks', 'tapirscan']);

const AUTHOR_TAG = 'kleinicke';
const COMPARISON_TAG = 'barcode';
const HEADERS = { 'User-Agent': 'vscode-extension-tracker/1.0', Accept: 'application/json' };
const NPM_RANGE_DAYS = 365; // the range API serves at most 18 months per request

interface Day {
	day: string;
	downloads: number;
}

function addDays(date: string, days: number): string {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

function get<T>(url: string): Promise<T> {
	return fetchJson<T>(url, { headers: HEADERS });
}

// npm and PyPI report downloads per day, not a running total. Sum them into one snapshot per day: the snapshot
// dated D holds everything up to D-1, which is what a scrape on D sees. Days without data count as zero.
function cumulate(days: Day[], base: number): { date: string; count: number }[] {
	if (days.length === 0) return [];
	const byDay = new Map(days.map((d) => [d.day, d.downloads]));
	const sorted = [...byDay.keys()].sort();
	const history: { date: string; count: number }[] = [];
	let count = base;
	for (let day = sorted[0]; day <= sorted[sorted.length - 1]; day = addDays(day, 1)) {
		count += byDay.get(day) ?? 0;
		history.push({ date: addDays(day, 1), count });
	}
	return history;
}

function last30Days(days: Day[], today: string): number {
	const from = addDays(today, -30);
	return days.filter((d) => d.day >= from).reduce((sum, d) => sum + d.downloads, 0);
}

type Item = Omit<ExternalItem, 'pinned' | 'tag'>;

async function comfyNode(id: string): Promise<Item> {
	const node = await get<{
		name?: string;
		description?: string;
		downloads?: number;
		latest_version?: { version?: string };
	}>(`https://api.comfy.org/nodes/${id}`);
	if (typeof node.downloads !== 'number') throw new Error('no download count returned');
	return {
		namespace: COMFY_NAMESPACE,
		name: id,
		displayName: node.name || id,
		description: node.description?.slice(0, 300) ?? null,
		repoUrl: `https://registry.comfy.org/nodes/${id}`,
		count: node.downloads,
		version: node.latest_version?.version ?? '1',
		metrics: { downloads_all_time: node.downloads }
	};
}

async function crate(name: string): Promise<Item> {
	const { crate } = await get<{
		crate: { description?: string; downloads?: number; max_version?: string };
	}>(`https://crates.io/api/v1/crates/${name}`);
	if (typeof crate?.downloads !== 'number') throw new Error('no download count returned');
	return {
		namespace: CRATES_NAMESPACE,
		name,
		displayName: name,
		description: crate.description?.slice(0, 300) ?? null,
		repoUrl: `https://crates.io/crates/${name}`,
		count: crate.downloads,
		version: crate.max_version ?? '1',
		metrics: { downloads_all_time: crate.downloads }
	};
}

async function npmPackage(name: string, today: string): Promise<Item> {
	const info = await get<{
		description?: string;
		time: { created: string };
		'dist-tags': { latest?: string };
	}>(`https://registry.npmjs.org/${name}`);
	const yesterday = addDays(today, -1);
	const days: Day[] = [];
	for (let from = info.time.created.slice(0, 10); from <= yesterday; from = addDays(from, NPM_RANGE_DAYS)) {
		const end = addDays(from, NPM_RANGE_DAYS - 1);
		const range = await get<{ downloads: Day[] }>(
			`https://api.npmjs.org/downloads/range/${from}:${end < yesterday ? end : yesterday}/${name}`
		);
		days.push(...range.downloads);
	}
	const history = cumulate(days, 0);
	const total = history.at(-1)?.count ?? 0;
	return {
		namespace: NPM_NAMESPACE,
		name,
		displayName: name,
		description: info.description?.slice(0, 300) ?? null,
		repoUrl: `https://www.npmjs.com/package/${name}`,
		count: total,
		history,
		version: info['dist-tags'].latest ?? '1',
		metrics: { downloads_all_time: total, downloads_30d: last30Days(days, today) }
	};
}

// Running total stored for a date, or the closest one before it (0 for a new package).
async function storedCount(namespace: string, name: string, date: string): Promise<number> {
	const row = await db
		.select({ count: snapshots.downloadCount })
		.from(snapshots)
		.innerJoin(extensions, eq(snapshots.extensionId, extensions.id))
		.where(and(eq(extensions.namespace, namespace), eq(extensions.name, name), lte(snapshots.date, date)))
		.orderBy(desc(snapshots.date))
		.limit(1)
		.get();
	return row?.count ?? 0;
}

// pypistats keeps only 180 days, so the sum continues from the total stored before the first day it returns.
// Mirror traffic is excluded, matching the numbers shown on pypistats.org.
async function pypiPackage(name: string, today: string): Promise<Item> {
	const stats = await get<{ data: { date: string; downloads: number }[] }>(
		`https://pypistats.org/api/packages/${name}/overall?mirrors=false`
	);
	const { info } = await get<{ info: { summary?: string; version?: string } }>(
		`https://pypi.org/pypi/${name}/json`
	);
	const days = stats.data.map((d) => ({ day: d.date, downloads: d.downloads }));
	if (days.length === 0) throw new Error('no download data returned');
	const first = days.map((d) => d.day).sort()[0];
	const history = cumulate(days, await storedCount(PYPI_NAMESPACE, name, first));
	const total = history.at(-1)!.count;
	return {
		namespace: PYPI_NAMESPACE,
		name,
		displayName: name,
		description: info.summary?.slice(0, 300) ?? null,
		repoUrl: `https://pypi.org/project/${name}/`,
		count: total,
		history,
		version: info.version ?? '1',
		// For older packages the sum starts 180 days back, so it is not an all-time total
		metrics: {
			[OWN_PACKAGES.has(name) ? 'downloads_all_time' : 'downloads_tracked']: total,
			downloads_30d: last30Days(days, today)
		}
	};
}

export async function scrapePackageDownloads(): Promise<{ scraped: number; errors: string[] }> {
	const now = new Date();
	const date = now.toISOString().slice(0, 10);
	const scrapedAt = now.toISOString();
	const errors: string[] = [];
	let scraped = 0;

	const sources: [string, string[], (name: string, today: string) => Promise<Item>][] = [
		['comfy', COMFY_NODES, comfyNode],
		['npm', NPM_PACKAGES, npmPackage],
		['pypi', PYPI_PACKAGES, pypiPackage],
		['crates', CRATES, crate]
	];
	for (const [source, names, load] of sources) {
		for (const name of names) {
			try {
				const item = await load(name, date);
				const own = OWN_PACKAGES.has(name);
				await saveExternal({ ...item, pinned: own, tag: own ? AUTHOR_TAG : COMPARISON_TAG }, date, scrapedAt);
				scraped++;
			} catch (e) {
				errors.push(`${source} ${name}: ${e}`);
			}
		}
	}

	console.log(`[package-scraper] Scraped ${scraped} packages. Errors: ${errors.length}`);
	return { scraped, errors };
}
