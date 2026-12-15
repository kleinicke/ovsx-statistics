import { fetchJson } from './http.js';
import { saveExternal } from './external.js';
import { HUGGINGFACE_NAMESPACE } from '../utils.js';

const HF_API = 'https://huggingface.co/api';
const PAGE = 1000;

// Every model and dataset repo of these Hugging Face authors is tracked; new repos are picked up automatically.
const AUTHORS = ['fastforks'];

interface HfRepo {
	id: string; // "<author>/<name>"
	downloads?: number; // last 30 days
	downloadsAllTime?: number;
	likes?: number;
	lastModified?: string;
}

// Hugging Face exposes only the last-30-days and all-time totals, so the charted series is `downloadsAllTime`
// and the daily numbers come from consecutive snapshots. Names: "<author>/<name>" would add a path segment to
// the detail-page URL, so a model is stored as "<author>~<name>" and a dataset as "datasets~<author>~<name>".
export async function scrapeHuggingfaceDownloads(): Promise<{ scraped: number; errors: string[] }> {
	const now = new Date();
	const date = now.toISOString().slice(0, 10);
	const scrapedAt = now.toISOString();
	const errors: string[] = [];
	let scraped = 0;

	for (const author of AUTHORS) {
		for (const kind of ['models', 'datasets'] as const) {
			let repos: HfRepo[];
			try {
				const query = `author=${author}&limit=${PAGE}&expand[]=downloads&expand[]=downloadsAllTime&expand[]=likes&expand[]=lastModified`;
				repos = await fetchJson<HfRepo[]>(`${HF_API}/${kind}?${query}`, {
					headers: { 'User-Agent': 'vscode-extension-tracker/1.0', Accept: 'application/json' }
				});
			} catch (e) {
				errors.push(`${author} ${kind}: ${e}`);
				continue;
			}
			if (repos.length >= PAGE) errors.push(`${author} ${kind}: ${PAGE} or more repos, only the first page is tracked`);

			for (const repo of repos) {
				try {
					if (typeof repo.downloadsAllTime !== 'number') {
						errors.push(`${repo.id}: no all-time download count returned`);
						continue;
					}
					const prefix = kind === 'datasets' ? 'datasets/' : '';
					await saveExternal(
						{
							namespace: HUGGINGFACE_NAMESPACE,
							name: `${prefix}${repo.id}`.replaceAll('/', '~'),
							displayName: kind === 'datasets' ? `${repo.id} (dataset)` : repo.id,
							description: null,
							repoUrl: `https://huggingface.co/${prefix}${repo.id}`,
							pinned: false,
							tag: author,
							count: repo.downloadsAllTime,
							version: repo.lastModified?.slice(0, 10) ?? '1',
							metrics: { downloads_all_time: repo.downloadsAllTime, downloads_30d: repo.downloads ?? 0, likes: repo.likes ?? 0 }
						},
						date,
						scrapedAt
					);
					scraped++;
				} catch (e) {
					errors.push(`${repo.id}: ${e}`);
				}
			}
		}
	}

	console.log(`[huggingface-scraper] Scraped ${scraped} repos. Errors: ${errors.length}`);
	return { scraped, errors };
}
