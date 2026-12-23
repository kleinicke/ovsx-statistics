import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export function formatNumber(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
	return n.toString();
}

export function formatNumberFull(n: number): string {
	return n.toLocaleString('en-US');
}

// Non-extension sources are tracked as pseudo-extensions: namespace = source,
// name = the source's own ID. They are ranked after all Open VSX extensions.
export const EXTERNAL_SOURCES: Record<string, { label: string; unit: string; url: (id: string) => string }> = {
	zenodo: { label: 'Zenodo', unit: 'unique downloads', url: (id) => `https://zenodo.org/records/${id}` },
	// IDs are "<owner>~<repo>" (Hugging Face datasets: "datasets~<owner>~<repo>"): a "/" would split the detail URL
	// Keys with a dot: an Open VSX publisher name cannot contain one (there are publishers "huggingface" and "GitHub")
	'huggingface.co': {
		label: 'Hugging Face',
		unit: 'downloads',
		url: (id) => `https://huggingface.co/${id.replaceAll('~', '/')}`
	},
	'github.com': { label: 'GitHub', unit: 'stars', url: (id) => `https://github.com/${id.replaceAll('~', '/')}` },
	'releases.github.com': {
		label: 'GitHub releases',
		unit: 'downloads',
		url: (id) => `https://github.com/${id.replaceAll('~', '/')}/releases`
	},
	'registry.comfy.org': { label: 'ComfyUI', unit: 'downloads', url: (id) => `https://registry.comfy.org/nodes/${id}` },
	'npmjs.com': { label: 'npm', unit: 'downloads', url: (id) => `https://www.npmjs.com/package/${id}` },
	'pypi.org': { label: 'PyPI', unit: 'downloads', url: (id) => `https://pypistats.org/packages/${id}` },
	'crates.io': { label: 'crates.io', unit: 'downloads', url: (id) => `https://crates.io/crates/${id}` }
};

export const ZENODO_NAMESPACE = 'zenodo';
export const HUGGINGFACE_NAMESPACE = 'huggingface.co';
export const GITHUB_NAMESPACE = 'github.com';
export const GITHUB_RELEASES_NAMESPACE = 'releases.github.com';
export const COMFY_NAMESPACE = 'registry.comfy.org';
export const NPM_NAMESPACE = 'npmjs.com';
export const PYPI_NAMESPACE = 'pypi.org';
export const CRATES_NAMESPACE = 'crates.io';

// The author's extensions are published on several marketplaces; the "Other sources" list shows one row each
export const PLATFORMS = {
	openvsx: { label: 'Open VSX', unit: 'downloads' },
	vscode: { label: 'VS Code', unit: 'installs' },
	jetbrains: { label: 'JetBrains', unit: 'downloads' }
};
export type PlatformId = keyof typeof PLATFORMS;
export const AUTHOR_NAMESPACE = 'kleinicke';
export const AUTHOR_EXTENSIONS = ['tiff-visualizer', 'ply-visualizer'];

// Display labels for source_metrics keys, in display order
export const METRIC_LABELS: Record<string, { label: string }> = {
	unique_downloads: { label: 'Unique downloads' },
	downloads: { label: 'Total downloads' },
	unique_views: { label: 'Unique views' },
	views: { label: 'Total views' },
	version_unique_downloads: { label: 'Unique downloads (this version)' },
	version_downloads: { label: 'Total downloads (this version)' },
	version_unique_views: { label: 'Unique views (this version)' },
	version_views: { label: 'Total views (this version)' },
	downloads_all_time: { label: 'Downloads (all time)' },
	downloads_tracked: { label: 'Downloads (since first recorded day)' },
	downloads_30d: { label: 'Downloads (last 30 days)' },
	likes: { label: 'Likes' },
	stars: { label: 'Stars' },
	forks: { label: 'Forks' },
	watchers: { label: 'Watchers' },
	open_issues: { label: 'Open issues and pull requests' }
};
