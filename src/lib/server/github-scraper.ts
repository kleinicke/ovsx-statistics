import { fetchJson } from './http.js';
import { saveExternal } from './external.js';
import { GITHUB_NAMESPACE } from '../utils.js';

const GITHUB_API = 'https://api.github.com/repos';

// GitHub repos whose stars are tracked ("owner/name").
const REPOS = ['kleinicke/fastforks', 'kleinicke/tapirscan', 'kleinicke/tiff-visualizer', 'kleinicke/ply-visualizer'];

interface GithubRepo {
	full_name: string;
	description: string | null;
	html_url: string;
	stargazers_count: number;
	forks_count: number;
	subscribers_count?: number;
	open_issues_count: number;
	pushed_at?: string;
}

// The charted series is the star count; forks, watchers and open issues go to source_metrics. In Actions the
// workflow token raises the rate limit (unauthenticated: 60 requests an hour, plenty for a few repos).
export async function scrapeGithubStars(): Promise<{ scraped: number; errors: string[] }> {
	const now = new Date();
	const date = now.toISOString().slice(0, 10);
	const scrapedAt = now.toISOString();
	const errors: string[] = [];
	let scraped = 0;
	const headers: Record<string, string> = {
		'User-Agent': 'vscode-extension-tracker/1.0',
		Accept: 'application/vnd.github+json'
	};
	if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

	for (const full of REPOS) {
		try {
			const repo = await fetchJson<GithubRepo>(`${GITHUB_API}/${full}`, { headers });
			if (typeof repo.stargazers_count !== 'number') {
				errors.push(`${full}: no star count returned`);
				continue;
			}
			await saveExternal(
				{
					namespace: GITHUB_NAMESPACE,
					name: repo.full_name.replaceAll('/', '~'),
					displayName: repo.full_name,
					description: repo.description?.slice(0, 300) ?? null,
					repoUrl: repo.html_url,
					pinned: true,
					tag: repo.full_name.split('/')[0],
					count: repo.stargazers_count,
					version: repo.pushed_at?.slice(0, 10) ?? '1',
					metrics: {
						stars: repo.stargazers_count,
						forks: repo.forks_count,
						watchers: repo.subscribers_count ?? 0,
						open_issues: repo.open_issues_count
					}
				},
				date,
				scrapedAt
			);
			scraped++;
		} catch (e) {
			errors.push(`${full}: ${e}`);
		}
	}

	console.log(`[github-scraper] Scraped ${scraped} repos. Errors: ${errors.length}`);
	return { scraped, errors };
}
