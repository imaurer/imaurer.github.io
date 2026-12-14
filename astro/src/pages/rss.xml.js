import rss from '@astrojs/rss';
import { getCollection, render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

const SITE = 'https://www.imaurer.com';

function absolutizeUrls(html) {
  return html.replace(/(href|src)="(\/[^"]*)"/g, (_, attr, path) => `${attr}="${SITE}${path}"`);
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function talkFeedHtml(entry) {
  const parts = [];
  if (entry.data.summary) {
    for (const para of entry.data.summary.trim().split(/\n\s*\n/)) {
      parts.push(`<p>${escapeHtml(para)}</p>`);
    }
  } else if (entry.data.description) {
    parts.push(`<p>${escapeHtml(entry.data.description)}</p>`);
  }
  if (entry.data.takeaways?.length) {
    parts.push(
      `<h3>Key takeaways</h3><ul>${entry.data.takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
    );
  }
  parts.push(`<p><a href="${SITE}/talks/${entry.id}/">Read the full transcript on imaurer.com →</a></p>`);
  return parts.join('\n');
}

export async function GET(context) {
  const container = await AstroContainer.create();

  const collect = async (name, prefix) => {
    const entries = await getCollection(
      name,
      ({ data }) => !data.draft && !data.external
    );
    return Promise.all(
      entries.map(async (entry) => {
        let html;
        if (name === 'talks') {
          html = talkFeedHtml(entry);
        } else {
          const { Content } = await render(entry);
          html = absolutizeUrls(await container.renderToString(Content));
        }
        return {
          title: entry.data.title,
          description: entry.data.description,
          pubDate: entry.data.date,
          link: `/${prefix}/${entry.id}/`,
          content: html,
        };
      })
    );
  };

  const items = (
    await Promise.all([
      collect('writing', 'writing'),
      collect('talks', 'talks'),
      collect('projects', 'projects'),
      collect('papers', 'papers'),
    ])
  )
    .flat()
    .sort((a, b) => b.pubDate.valueOf() - a.pubDate.valueOf());

  return rss({
    title: 'Ian Maurer',
    description:
      'CTO of GenomOncology. I write about AI agents doing real biomedical work.',
    site: context.site,
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>en-us</language><atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />`,
    items,
  });
}
