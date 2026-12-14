import { getCollection } from 'astro:content';
import { markdownHeaders } from '../lib/markdown';

const SITE = 'https://www.imaurer.com';

export async function GET() {
  const writingAll = await getCollection('writing', ({ data }) => !data.draft);
  const localWriting = writingAll
    .filter((e) => !e.data.external)
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
  const externalWriting = writingAll
    .filter((e) => Boolean(e.data.external))
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());

  const talks = (await getCollection('talks', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf()
  );
  const papers = (await getCollection('papers', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf()
  );
  const projects = (await getCollection('projects', ({ data }) => !data.draft)).sort(
    (a, b) => (a.data.order ?? 99) - (b.data.order ?? 99) || b.data.date.valueOf() - a.data.date.valueOf()
  );

  const lines: string[] = [
    '# Ian Maurer',
    '',
    '> Ian Maurer is CTO of GenomOncology. He writes about AI agents doing real biomedical and software engineering work: precision oncology, curated knowledge graphs, decision models, and the tools that ground language models. Every local entry below has a raw Markdown twin at the listed URL, and https://www.imaurer.com/llms-full.txt concatenates all local entries in one fetch.',
    '',
    '## Author',
    '',
    `- [About](${SITE}/about/): Bio and background`,
    '- [GitHub](https://github.com/imaurer): Open-source code and gists',
    '- [X](https://x.com/imaurer): Updates and technical notes',
    '- [LinkedIn](https://www.linkedin.com/in/ianmaurer/): Professional profile',
    `- [RSS Feed](${SITE}/rss.xml): Recent posts, talks, projects, and papers`,
    '',
    '## Writing',
    '',
    ...localWriting.map(
      (e) => `- [${e.data.title}](${SITE}/writing/${e.id}.md): ${e.data.description}`
    ),
    '',
    '## Talks',
    '',
    ...talks.map(
      (e) => `- [${e.data.title}](${SITE}/talks/${e.id}.md): ${e.data.description}`
    ),
    '',
    '## Papers',
    '',
    ...papers.map(
      (e) => `- [${e.data.title}](${SITE}/papers/${e.id}.md): ${e.data.description}`
    ),
    '',
    '## Projects',
    '',
    ...projects.map(
      (e) => `- [${e.data.title}](${SITE}/projects/${e.id}.md): ${e.data.description}`
    ),
  ];

  if (externalWriting.length) {
    lines.push(
      '',
      '## Elsewhere',
      '',
      ...externalWriting.map(
        (e) => `- [${e.data.title}](${e.data.external}): ${e.data.description}`
      )
    );
  }

  return new Response(lines.join('\n') + '\n', { headers: markdownHeaders });
}
