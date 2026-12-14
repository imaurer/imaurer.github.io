import type { CollectionEntry, CollectionKey } from 'astro:content';

const SITE = 'https://www.imaurer.com';

export function entryMarkdown(
  kind: CollectionKey,
  entry: CollectionEntry<CollectionKey>
): string {
  const data = entry.data as Record<string, unknown> & {
    title: string;
    description?: string;
    date: Date;
    updated?: Date;
    event?: string;
    eventDate?: Date;
    venue?: string;
    doi?: string;
    pmid?: string;
    authors?: string[];
    repo?: string;
    link?: string;
    status?: string;
    youtubeId?: string;
    episodeUrl?: string;
    summary?: string;
    takeaways?: string[];
    chapters?: { time: string; label: string }[];
    tags?: string[];
  };

  const parts = [data.date.toISOString().slice(0, 10)];
  if (typeof data.event === 'string') parts.push(data.event);
  if (typeof data.venue === 'string') parts.push(data.venue);
  if (typeof data.status === 'string') parts.push(data.status);
  parts.push(`${SITE}/${kind}/${entry.id}/`);

  const blocks: string[] = [`# ${data.title}`, parts.join(' · ')];

  if (data.description) blocks.push(`> ${data.description}`);

  const metaLines: string[] = [];
  if (data.updated) metaLines.push(`- Updated: ${data.updated.toISOString().slice(0, 10)}`);
  if (data.authors?.length) metaLines.push(`- Authors: ${data.authors.join(', ')}`);
  if (data.doi) metaLines.push(`- DOI: https://doi.org/${data.doi}`);
  if (data.pmid) metaLines.push(`- PubMed: https://pubmed.ncbi.nlm.nih.gov/${data.pmid}/`);
  if (data.repo) metaLines.push(`- Repository: ${data.repo}`);
  if (data.link) metaLines.push(`- Website: ${data.link}`);
  if (data.youtubeId) metaLines.push(`- Video: https://www.youtube.com/watch?v=${data.youtubeId}`);
  if (data.episodeUrl) metaLines.push(`- Episode: ${data.episodeUrl}`);
  if (data.tags?.length) metaLines.push(`- Tags: ${data.tags.join(', ')}`);
  if (metaLines.length) blocks.push(metaLines.join('\n'));

  if (data.takeaways?.length) {
    blocks.push(`## Key takeaways\n\n${data.takeaways.map((t) => `- ${t}`).join('\n')}`);
  }
  if (data.summary?.trim()) {
    blocks.push(`## Summary\n\n${data.summary.trim()}`);
  }
  if (data.chapters?.length) {
    blocks.push(
      `## Chapters\n\n${data.chapters.map((c) => `- ${c.time} ${c.label}`).join('\n')}`
    );
  }

  const body = (entry.body ?? '').trim();
  if (body) {
    blocks.push(kind === 'talks' ? `## Transcript\n\n${body}` : body);
  }

  return blocks.join('\n\n') + '\n';
}

export const markdownHeaders = {
  'Content-Type': 'text/markdown; charset=utf-8',
};
