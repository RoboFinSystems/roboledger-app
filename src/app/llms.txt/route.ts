import { getAllPosts } from '@/lib/blog'
import type { DocsPage } from '@/lib/docs'
import {
  DOCS_SITE,
  getDocsCatalog,
  getDocsNav,
  orBuildFallback,
} from '@/lib/docs'
import { PRODUCT_PAGES, productPageUrl } from '@/lib/product-pages'
import { SITE_DESCRIPTION, SITE_NAME } from '@/lib/site'

// llms.txt (llmstxt.org): a plain-markdown map of the site for language models. Built from
// the same docs and blog catalogs as the sitemap, so it cannot list a page that is gone.

const BASE_URL = 'https://roboledger.ai'

export const revalidate = 300

function link(title: string, url: string, note?: string): string {
  const text = note?.replace(/\s+/g, ' ').trim()
  return text ? `- [${title}](${url}): ${text}` : `- [${title}](${url})`
}

function docsLinks(pages: DocsPage[]): string[] {
  return pages.map((p) => link(p.title, `${BASE_URL}${p.path}`, p.description))
}

export async function GET() {
  const [catalog, posts] = await Promise.all([
    orBuildFallback(getDocsCatalog(), null),
    orBuildFallback(getAllPosts(), []),
  ])
  const docs = catalog
    ? (getDocsNav(catalog, DOCS_SITE, 'product')?.ordered ?? [])
    : []

  const body = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    "RoboLedger keeps the books of a company or a whole group of companies (a holding company and its LLCs, a franchise operator, a founder with several companies), each with its own chart of accounts and close, and builds the group's consolidated statements from them: the assistant drafts the consolidating entries (eliminations, intercompany balances, noncontrolling interest, equity-method results) and a person posts them. Keep the books where they are today, in QuickBooks or another ledger, or keep them on RoboLedger: QuickBooks connects directly (the group parent's company), any other ledger comes in through the API, and bank feeds (Plaid and Mercury) serve the companies kept on RoboLedger. Either way the books land in a knowledge graph that Claude, ChatGPT or any MCP client can query at https://api.robosystems.ai/v1/mcp/roboledger: financial statements, forecasts that roll off actuals, comparisons with public companies from their SEC filings, and a month-end close that is drafted for review. Nothing is written back to QuickBooks until a person posts it. Managed hosting starts at $99 a month per graph (https://robosystems.ai/pricing). It is the general ledger built on RoboSystems (https://robosystems.ai), the open-source knowledge graph for finance (Apache 2.0 and MIT), by RFS LLC. To talk to us: https://roboledger.ai/book.",
    '',
    'RoboLedger runs on the RoboSystems managed platform, which has a SOC 2 Type II report on the Security criteria, issued by Sensiba LLP, an independent auditor, for the period August 15 to November 14, 2026. The report covers the service RFS LLC operates, not a self-hosted deployment, and is available under NDA through the Trust Center: https://trust.robosystems.ai',
    '',
    '## Product',
    ...PRODUCT_PAGES.map((page) =>
      link(page.navLabel, productPageUrl(page), page.description)
    ),
    '',
    '## Docs',
    ...docsLinks(docs),
    '',
    '## Blog',
    ...posts.map((post) =>
      link(
        post.title,
        `${BASE_URL}/blog/${post.slug}`,
        post.metaDescription || post.excerpt
      )
    ),
    '',
    '## Company',
    link(
      'About RoboSystems',
      'https://robosystems.ai/about',
      'who builds RoboLedger and the company behind it'
    ),
    link('RoboSystems platform', 'https://robosystems.ai/platform'),
    '',
  ].join('\n')

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
