<script lang="ts">
	import type { PageData } from './$types';
	import type { LatestAllJson, LeaderboardRow } from '$lib/types.js';
	import { formatNumber, EXTERNAL_SOURCES, PLATFORMS } from '$lib/utils.js';
	import Sparkline from '$lib/components/Sparkline.svelte';
	import { Pin, TrendingUp, TrendingDown, Minus, ArrowUp, ArrowDown, Flame } from 'lucide-svelte';
	import { onMount } from 'svelte';

	let { data }: { data: PageData } = $props();

	// The view (tab, source filter, search, sort, rows shown) is kept for the browser session, so coming back from a
	// detail page, with the back button or the "Back to leaderboard" link, shows what was selected before.
	const VIEW_KEY = 'ovsx-index-view';
	type SortKey = 'name' | 'source' | 'downloadCount' | 'delta' | 'delta7';
	type SavedView = {
		view: 'extensions' | 'other';
		sourceFilter: string;
		search: string;
		tagSearch: string;
		sort: { key: SortKey; desc: boolean } | null;
		limit: number;
	};
	function loadView(): Partial<SavedView> {
		try {
			return JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? '{}') as Partial<SavedView>;
		} catch {
			return {};
		}
	}
	const saved = loadView();

	let search = $state(typeof saved.search === 'string' ? saved.search : '');
	let tagSearch = $state(typeof saved.tagSearch === 'string' ? saved.tagSearch : '');

	// Two menus: Open VSX extensions, and the other tracked sources (Zenodo, package registries, …) plus one row per
	// marketplace for the author's extensions. All of these are in latest.json, so the second tab never needs the
	// full index.
	const isExternal = (r: LeaderboardRow) => r.namespace in EXTERNAL_SOURCES;
	let view = $state<'extensions' | 'other'>(saved.view === 'other' ? 'other' : 'extensions');
	let sourceFilter = $state<string>(typeof saved.sourceFilter === 'string' ? saved.sourceFilter : 'all');
	const externalCount = $derived(data.rows.filter(isExternal).length);
	const externalRows = $derived([...data.rows.filter(isExternal), ...data.platformRows]);
	const extensionTotal = $derived(data.totalCount - externalCount);
	const SOURCES: Record<string, { label: string; unit: string }> = { ...PLATFORMS, ...EXTERNAL_SOURCES };
	const sourceOf = (r: LeaderboardRow) => r.platform ?? r.namespace;
	const sourceCounts = $derived(
		Object.keys(SOURCES)
			.map((id) => ({ id, count: externalRows.filter((r) => sourceOf(r) === id).length }))
			.filter((s) => s.count > 0)
	);

	// Column sorting, shared by both tables. `null` keeps the default order (rank / total).
	let sort = $state<{ key: SortKey; desc: boolean } | null>(saved.sort ?? null);

	function toggleSort(key: SortKey) {
		// Numbers start with the largest first, names and sources alphabetically
		sort = sort?.key === key ? { key, desc: !sort.desc } : { key, desc: key !== 'name' && key !== 'source' };
		ensureAllRows();
	}

	function sortRows(rows: LeaderboardRow[]) {
		if (!sort) return rows;
		const { key, desc } = sort;
		const dir = desc ? -1 : 1;
		return [...rows].sort((a, b) => {
			if (key === 'name') return dir * a.displayName.localeCompare(b.displayName);
			if (key === 'source') {
				const label = (r: LeaderboardRow) => SOURCES[sourceOf(r)]?.label ?? r.namespace;
				return dir * label(a).localeCompare(label(b)) || b.downloadCount - a.downloadCount;
			}
			const x = a[key] ?? null;
			const y = b[key] ?? null;
			// Rows without a value stay at the bottom in either direction
			if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0);
			return dir * (x - y) || b.downloadCount - a.downloadCount;
		});
	}

	// The eager payload only holds the top rows; the full index is fetched
	// once, in the background, the first time the user starts filtering.
	let allRows: LeaderboardRow[] | null = $state(null);
	let allRequested = false;

	async function ensureAllRows() {
		if (allRequested || data.rows.length >= data.totalCount) return; // externals are all in data.rows
		allRequested = true;
		try {
			const res = await fetch('/latest-all.json');
			if (!res.ok) return;
			const full = (await res.json()) as LatestAllJson;
			const topById = new Map(data.rows.map((r) => [r.id, r]));
			allRows = full.rows.map((r) => topById.get(r.id) ?? r);
		} catch {
			allRequested = false;
		}
	}

	// How many rows to render when browsing (not searching). Starts at the eager
	// top rows; "Show more" loads the full index and reveals another page.
	const PAGE = 500;
	let limit = $state(Math.max(data.rows.length, typeof saved.limit === 'number' ? saved.limit : 0));

	const isFiltering = $derived(search.trim() !== '' || tagSearch.trim() !== '');
	const source = $derived(isFiltering || sort || limit > data.rows.length ? (allRows ?? data.rows) : data.rows);

	const matches = (r: LeaderboardRow) => {
		const s = search.toLowerCase();
		const t = tagSearch.toLowerCase().trim();
		const matchesText =
			!s ||
			r.displayName.toLowerCase().includes(s) ||
			`${r.namespace}.${r.name}`.toLowerCase().includes(s) ||
			(r.tags ?? []).some((tag) => tag.toLowerCase().includes(s));
		const matchesTag = !t || (r.tags ?? []).some((tag) => tag.toLowerCase().includes(t));
		return matchesText && matchesTag;
	};

	const otherDisplayed = $derived(
		sortRows(
			externalRows
				.filter((r) => (sourceFilter === 'all' || sourceOf(r) === sourceFilter) && matches(r))
				.sort((a, b) => b.downloadCount - a.downloadCount)
		)
	);

	const filtered = $derived(
		source.filter((r) => {
			if (isExternal(r)) return false;
			const s = search.toLowerCase();
			const t = tagSearch.toLowerCase().trim();
			const matchesText =
				!s ||
				r.displayName.toLowerCase().includes(s) ||
				`${r.namespace}.${r.name}`.toLowerCase().includes(s) ||
				(r.tags ?? []).some((tag) => tag.toLowerCase().includes(s));
			const matchesTag = !t || (r.tags ?? []).some((tag) => tag.toLowerCase().includes(t));
			return matchesText && matchesTag;
		})
	);

	// When searching, show every match; when browsing, page through with the limit.
	const sorted = $derived(sortRows(filtered));
	const displayed = $derived(isFiltering ? sorted : sorted.slice(0, limit));

	// A restored view that needs more than the eager rows loads the full index
	onMount(() => {
		if (limit > data.rows.length || sort || isFiltering) ensureAllRows();
	});

	$effect(() => {
		const view_: SavedView = { view, sourceFilter, search, tagSearch, sort, limit };
		try {
			sessionStorage.setItem(VIEW_KEY, JSON.stringify(view_));
		} catch {
			// storage unavailable (private mode): the view is simply not kept
		}
	});

	async function showMore() {
		await ensureAllRows();
		limit = Math.min(limit + PAGE, extensionTotal);
	}
</script>

<svelte:head>
	<title>Open VSX Tracker — extension download leaderboard</title>
	<meta
		name="description"
		content="Daily download and install statistics for Open VSX and VS Code Marketplace extensions."
	/>
</svelte:head>

{#snippet extIcon(row: LeaderboardRow, size: string)}
	{#if row.iconUrl}
		<img
			src={row.iconUrl}
			alt=""
			loading="lazy"
			class="{size} rounded-md border border-[var(--color-border)] object-contain bg-[var(--color-card)] shrink-0"
		/>
	{:else}
		<div
			class="{size} rounded-md border border-[var(--color-border)] bg-[var(--color-muted)] text-[var(--color-muted-foreground)] flex items-center justify-center text-xs font-semibold uppercase shrink-0"
		>
			{row.displayName.slice(0, 1)}
		</div>
	{/if}
{/snippet}

{#snippet deltaCell(value: number | null | undefined)}
	{#if value === null || value === undefined}
		<span class="text-[var(--color-muted-foreground)]">—</span>
	{:else if value > 0}
		<span class="text-[var(--color-emerald)] flex items-center justify-end gap-0.5">
			<TrendingUp class="h-3 w-3" />
			+{formatNumber(value)}
		</span>
	{:else if value < 0}
		<span class="text-[var(--color-rose)] flex items-center justify-end gap-0.5">
			<TrendingDown class="h-3 w-3" />
			{formatNumber(value)}
		</span>
	{:else}
		<span class="text-[var(--color-muted-foreground)]">
			<Minus class="h-3 w-3 inline" />
		</span>
	{/if}
{/snippet}

{#snippet sortHeader(key: SortKey, label: string, classes: string)}
	<th
		class="{classes} font-medium text-[var(--color-muted-foreground)]"
		aria-sort={sort?.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}
	>
		<button
			type="button"
			onclick={() => toggleSort(key)}
			class="inline-flex items-center gap-0.5 whitespace-nowrap hover:text-[var(--color-foreground)] {sort?.key === key
				? 'text-[var(--color-foreground)]'
				: ''}"
		>
			{label}
			{#if sort?.key === key}
				{#if sort.desc}
					<ArrowDown class="h-3 w-3" />
				{:else}
					<ArrowUp class="h-3 w-3" />
				{/if}
			{/if}
		</button>
	</th>
{/snippet}

<div class="space-y-8">
	<div class="flex items-start justify-between gap-4 flex-wrap">
		<div>
			<h1 class="text-2xl font-bold">Extension Downloads</h1>
			{#if data.latestDate}
				<p class="text-sm text-[var(--color-muted-foreground)] mt-1">
					Last scraped: {data.latestDate}
				</p>
			{:else}
				<p class="text-sm text-[var(--color-muted-foreground)] mt-1">
					Scraping on startup — check back shortly.
				</p>
			{/if}
		</div>

		<div class="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm">
			<div class="font-semibold text-xl">{view === 'extensions' ? extensionTotal : externalRows.length}</div>
			<div class="text-[var(--color-muted-foreground)]">
				{view === 'extensions' ? 'Extensions tracked' : 'Other items tracked'}
			</div>
		</div>
	</div>

	{#snippet tab(label: string, active: boolean, count: number, onclick: () => void)}
		<button
			type="button"
			{onclick}
			aria-pressed={active}
			class="rounded-md px-3 py-1.5 text-sm font-medium transition-colors {active
				? 'bg-[var(--color-card)] shadow-sm'
				: 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'}"
		>
			{label}
			<span class="ml-1 text-xs text-[var(--color-muted-foreground)] tabular-nums">{count}</span>
		</button>
	{/snippet}

	<div class="inline-flex gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-muted)] p-1" role="group" aria-label="What to show">
		{@render tab('Extensions', view === 'extensions', extensionTotal, () => (view = 'extensions'))}
		{@render tab('Other sources', view === 'other', externalRows.length, () => (view = 'other'))}
	</div>

	{#if view === 'extensions' && data.movers.length > 0}
		<div class="space-y-3">
			<h2 class="font-semibold text-lg flex items-center gap-1.5">
				<Flame class="h-4 w-4 text-[var(--color-amber)]" />
				Top movers
				<span class="text-xs font-normal text-[var(--color-muted-foreground)]">
					{data.movers[0].delta7 != null ? 'past 7 days' : 'past 24 hours'}
				</span>
			</h2>
			<div class="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
				{#each data.movers as mover (mover.id)}
					<a
						href="/{mover.namespace}/{mover.name}"
						class="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-3 hover:bg-[var(--color-accent)] transition-colors min-w-0"
					>
						<div class="flex items-center gap-2">
							{@render extIcon(mover, 'h-8 w-8')}
							<div class="min-w-0">
								<div class="text-sm font-medium truncate">{mover.displayName}</div>
								<div class="text-xs text-[var(--color-emerald)] tabular-nums">
									+{formatNumber(mover.delta7 ?? mover.delta ?? 0)} downloads
								</div>
							</div>
						</div>
					</a>
				{/each}
			</div>
		</div>
	{/if}

	{#if view === 'other'}
		<div class="space-y-4">
			<div class="flex items-center gap-2 flex-wrap">
				<div class="flex gap-1.5 flex-wrap" role="group" aria-label="Source">
					{#each [{ id: 'all', count: externalRows.length }, ...sourceCounts] as s (s.id)}
						<button
							type="button"
							onclick={() => (sourceFilter = s.id)}
							aria-pressed={sourceFilter === s.id}
							class="rounded-full border px-3 py-1 text-xs font-medium transition-colors {sourceFilter === s.id
								? 'border-[var(--color-primary)] bg-[var(--color-accent)]'
								: 'border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:bg-[var(--color-accent)]'}"
						>
							{s.id === 'all' ? 'All' : SOURCES[s.id].label}
							<span class="tabular-nums">{s.count}</span>
						</button>
					{/each}
				</div>
				<input
					bind:value={search}
					placeholder="Filter…"
					class="ml-auto h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm outline-none focus:ring-2 focus:ring-[var(--color-primary)]/20 w-48"
				/>
			</div>

			<div class="rounded-lg border border-[var(--color-border)] overflow-x-auto">
				<table class="w-full text-sm">
					<thead>
						<tr class="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
							{@render sortHeader('name', 'Name', 'px-3 py-3 sm:px-4 text-left')}
							{@render sortHeader('source', 'Source', 'hidden sm:table-cell px-4 py-3 text-left')}
							{@render sortHeader('downloadCount', 'Total', 'px-3 py-3 sm:px-4 text-right')}
							{@render sortHeader('delta', '+24h', 'px-3 py-3 sm:px-4 text-right')}
							{@render sortHeader('delta7', '+7d', 'hidden sm:table-cell px-4 py-3 text-right')}
							<th class="hidden md:table-cell px-4 py-3 text-right font-medium text-[var(--color-muted-foreground)]">Trend</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-[var(--color-border)]">
						{#each otherDisplayed as row (row.id)}
							{@const src = SOURCES[sourceOf(row)]}
							<tr class="hover:bg-[var(--color-accent)] transition-colors">
								<td class="px-3 py-2.5 sm:px-4 sm:py-3 min-w-0">
									<a href="/{row.namespace}/{row.name}" class="hover:underline flex items-center gap-1.5 font-medium">
										{#if row.pinned}
											<Pin class="h-3 w-3 text-[var(--color-amber)] shrink-0" />
										{/if}
										<span class="truncate max-w-[16rem] sm:max-w-[28rem]" title={row.displayName}>{row.displayName}</span>
									</a>
								</td>
								<td class="hidden sm:table-cell px-4 py-3 text-xs text-[var(--color-muted-foreground)] whitespace-nowrap">
									{src.label}
								</td>
								<td class="px-3 py-2.5 sm:px-4 sm:py-3 text-right tabular-nums font-medium whitespace-nowrap text-xs sm:text-sm">
									{formatNumber(row.downloadCount)}
									<span class="text-[var(--color-muted-foreground)] font-normal text-xs">{src.unit}</span>
								</td>
								<td class="px-3 py-2.5 sm:px-4 sm:py-3 text-right tabular-nums text-xs whitespace-nowrap">
									{@render deltaCell(row.delta)}
								</td>
								<td class="hidden sm:table-cell px-4 py-3 text-right tabular-nums text-xs whitespace-nowrap">
									{@render deltaCell(row.delta7)}
								</td>
								<td class="hidden md:table-cell px-4 py-3 text-right">
									{#if row.sparkline}
										<div class="flex justify-end"><Sparkline values={row.sparkline} /></div>
									{:else}
										<span class="text-[var(--color-muted-foreground)] text-xs">—</span>
									{/if}
								</td>
							</tr>
						{/each}
						{#if otherDisplayed.length === 0}
							<tr>
								<td colspan="6" class="px-4 py-8 text-center text-[var(--color-muted-foreground)]">No results</td>
							</tr>
						{/if}
					</tbody>
				</table>
			</div>
		</div>
	{:else}
	<div class="space-y-4">
		<div class="flex items-center gap-2 flex-wrap">
			<h2 class="font-semibold text-lg">Leaderboard</h2>
			{#if !isFiltering && data.rows.length < data.totalCount}
				<span class="text-xs text-[var(--color-muted-foreground)]">
					top {data.rows.length - externalCount} — search covers all {extensionTotal}
				</span>
			{:else if isFiltering && !allRows && data.rows.length < data.totalCount}
				<span class="text-xs text-[var(--color-muted-foreground)]">loading full index…</span>
			{/if}
			<div class="ml-auto flex items-center gap-2">
				<input
					bind:value={tagSearch}
					oninput={ensureAllRows}
					placeholder="Filter by tag…"
					class="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm outline-none focus:ring-2 focus:ring-[var(--color-primary)]/20 w-36"
					title="Tag search only works for extensions that have been visited at least once"
				/>
				<input
					bind:value={search}
					oninput={ensureAllRows}
					placeholder="Filter extensions…"
					class="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm outline-none focus:ring-2 focus:ring-[var(--color-primary)]/20 w-48"
				/>
			</div>
		</div>

		<div class="rounded-lg border border-[var(--color-border)] overflow-x-auto">
			<table class="w-full text-sm">
				<thead>
					<tr class="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
						<th class="px-3 py-3 sm:px-4 text-left font-medium text-[var(--color-muted-foreground)] w-14 sm:w-16">
							<button type="button" onclick={() => (sort = null)} title="Sort by rank">#</button>
						</th>
						{@render sortHeader('name', 'Extension', 'px-3 py-3 sm:px-4 text-left')}
						{@render sortHeader('downloadCount', 'Downloads', 'px-3 py-3 sm:px-4 text-right')}
						{@render sortHeader('delta', '+24h', 'px-3 py-3 sm:px-4 text-right')}
						{@render sortHeader('delta7', '+7d', 'hidden sm:table-cell px-4 py-3 text-right')}
						<th class="hidden md:table-cell px-4 py-3 text-right font-medium text-[var(--color-muted-foreground)]">Trend</th>
						<th class="hidden lg:table-cell px-4 py-3 text-right font-medium text-[var(--color-muted-foreground)]">Version</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-[var(--color-border)]">
					{#each displayed as row (row.id)}
						<tr class="hover:bg-[var(--color-accent)] transition-colors">
							<td class="px-3 py-2.5 sm:px-4 sm:py-3 text-[var(--color-muted-foreground)] tabular-nums text-xs sm:text-sm whitespace-nowrap">
								{row.rank}
								{#if row.rankDelta}
									{#if row.rankDelta > 0}
										<span class="text-[var(--color-emerald)] text-[10px]">
											<ArrowUp class="h-2.5 w-2.5 inline -mt-0.5" />{row.rankDelta}
										</span>
									{:else}
										<span class="text-[var(--color-rose)] text-[10px]">
											<ArrowDown class="h-2.5 w-2.5 inline -mt-0.5" />{-row.rankDelta}
										</span>
									{/if}
								{/if}
							</td>
							<td class="px-3 py-2.5 sm:px-4 sm:py-3 min-w-0">
								<a href="/{row.namespace}/{row.name}" class="hover:underline">
									<div class="flex items-center gap-2.5">
										{@render extIcon(row, 'h-8 w-8')}
										<div class="min-w-0">
											<div class="flex items-center gap-1.5 font-medium leading-tight">
												{#if row.pinned}
													<Pin class="h-3 w-3 text-[var(--color-amber)] shrink-0" />
												{/if}
												<span class="truncate">{row.displayName}</span>
											</div>
											<div class="text-[var(--color-muted-foreground)] font-normal text-xs mt-0.5 truncate">
												{row.namespace}.{row.name}
											</div>
										</div>
									</div>
								</a>
							</td>
							<td class="px-3 py-2.5 sm:px-4 sm:py-3 text-right tabular-nums font-medium whitespace-nowrap text-xs sm:text-sm">
								{formatNumber(row.downloadCount)}
							</td>
							<td class="px-3 py-2.5 sm:px-4 sm:py-3 text-right tabular-nums text-xs whitespace-nowrap">
								{@render deltaCell(row.delta)}
							</td>
							<td class="hidden sm:table-cell px-4 py-3 text-right tabular-nums text-xs whitespace-nowrap">
								{@render deltaCell(row.delta7)}
							</td>
							<td class="hidden md:table-cell px-4 py-3 text-right">
								{#if row.sparkline}
									<div class="flex justify-end">
										<Sparkline values={row.sparkline} />
									</div>
								{:else}
									<span class="text-[var(--color-muted-foreground)] text-xs">—</span>
								{/if}
							</td>
							<td class="hidden lg:table-cell px-4 py-3 text-right whitespace-nowrap">
								<span class="text-xs text-[var(--color-muted-foreground)] font-mono">
									v{row.version}
								</span>
							</td>
						</tr>
					{/each}
					{#if displayed.length === 0}
						<tr>
							<td colspan="7" class="px-4 py-8 text-center text-[var(--color-muted-foreground)]">
								{data.rows.length === 0 ? 'Scraping in progress…' : 'No results'}
							</td>
						</tr>
					{/if}
				</tbody>
			</table>
		</div>

		{#if !isFiltering && displayed.length < extensionTotal}
			<div class="flex items-center justify-center gap-3 pt-1">
				<span class="text-xs text-[var(--color-muted-foreground)]">
					Showing {displayed.length.toLocaleString('en-US')} of {extensionTotal.toLocaleString('en-US')}
				</span>
				<button
					type="button"
					onclick={showMore}
					class="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--color-accent)] transition-colors"
				>
					Show more
				</button>
			</div>
		{/if}
	</div>
{/if}
</div>
