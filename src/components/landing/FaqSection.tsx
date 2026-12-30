import { Dust } from '@robosystems/core/graph-stage'
import Link from 'next/link'
import type { ReactNode } from 'react'
import {
  HARBINGER_URL,
  QUICKBOOKS_AFFILIATE_URL,
  ROBOSYSTEMS_URL,
} from './constants'

// Every answer holds to gtm/plan.md §5: only the group parent's QuickBooks company
// connects; the assistant drafts the consolidating entries and a person posts them; what
// isn't built (other currencies, nested groups, revenue recognition) is said plainly. The
// price is the lowest managed plan on robosystems.ai/pricing, per graph, and a group shares
// one graph. Harbinger FinLab appears only as the Finance AI Deployment; it never keeps books.
const faqs: { q: string; a: ReactNode }[] = [
  {
    q: 'Can it consolidate a group of companies?',
    a: (
      <>
        Yes. A holding company and its LLCs, a franchise operator, a founder
        with three companies: each company keeps its own books, chart and close,
        and the group is built from shared reporting concepts, never from
        account names. Every month your AI drafts the consolidating entries (the
        parent&apos;s investment against each subsidiary&apos;s capital, what
        the companies owe and bill each other, an outside owner&apos;s share)
        and a person posts them. Equity-method companies, acquisitions, changes
        in ownership and a company sold out of the group are handled too. Not
        yet: companies in another currency, or a group inside a group.{' '}
        <Link
          href="/docs/consolidate-a-group"
          className="text-primary-400 hover:text-primary-300 font-medium"
        >
          How consolidation works
        </Link>
      </>
    ),
  },
  {
    q: 'Do I have to leave QuickBooks or my ERP?',
    a: (
      <>
        No. RoboLedger runs beside the ledger you close in today. An ERP or
        another ledger sends its entries through the API and is never written
        to. RoboLedger syncs the group parent&apos;s{' '}
        <a
          href={QUICKBOOKS_AFFILIATE_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className="text-primary-400 hover:text-primary-300 font-medium"
        >
          QuickBooks
        </a>{' '}
        chart of accounts and transactions. The other companies start from their
        opening balance sheet and come in through a bank feed or the API.
        Reading, analysis, and planning write nothing back; approved entries go
        back to QuickBooks only when you post them. With Shadow on, RoboLedger
        only reads QuickBooks and writes nothing back. If every company in a
        group keeps its books in another ledger, the group is read combined, and
        no consolidating entries are drafted here.
      </>
    ),
  },
  {
    q: 'Where does my financial data live?',
    a: (
      <>
        In your own isolated graph on the RoboSystems managed platform, in a
        Dedicated Deployment RoboSystems runs, or on your own infrastructure:
        RoboSystems is open source (Apache 2.0 and MIT), so you can run it in
        your cloud or on your own server. You keep the code and the data
        whatever happens to any vendor, including us. The app&apos;s own AI runs
        Claude through AWS Bedrock, and it doesn&apos;t train on your data. The
        managed platform has a SOC 2 Type II report on the Security criteria,
        from Sensiba LLP, an independent auditor; it is available under NDA
        through the{' '}
        <a
          href="https://trust.robosystems.ai"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary-400 hover:text-primary-300 font-medium"
        >
          Trust Center
        </a>
        .
      </>
    ),
  },
  {
    q: 'Do I need to know XBRL or US-GAAP?',
    a: (
      <>
        No. AI Auto-Map proposes a standard reporting concept, drawn from US
        GAAP, for each account in a company&apos;s chart, with confidence
        scores, and the rule engine validates every entry before you lock a
        period. You review and adjust, and you can add, rename, move or retire
        accounts in the app. The taxonomy work happens for you.
      </>
    ),
  },
  {
    q: 'What does the AI actually do?',
    a: (
      <>
        It answers questions about your books in plain English, opens any number
        down to the facts behind it, and rolls plans forward. It also sorts bank
        lines into accounts, drafts the month&apos;s schedule entries and the
        group&apos;s consolidating entries, and proposes posting rules. You stay
        in control at every step: previews of what would post, balanced-entry
        checks, and nothing posts until a person approves it.
      </>
    ),
  },
  {
    q: 'Can I forecast, or is this only historical accounting?',
    a: (
      <>
        You can plan forward. Once you&apos;ve closed a month, the Plan surface
        puts your monthly statements and a scenario&apos;s assumptions in one
        grid spanning the actuals/forecast seam, so the forecast is driven by
        the same ledger the close produced, not a spreadsheet copied out of it.
        Scenarios are authored from your AI assistant over MCP.
      </>
    ),
  },
  {
    q: 'Are there things my AI assistant can do that the app cannot?',
    a: (
      <>
        Yes, deliberately. Most of what RoboLedger can write is an MCP tool the
        day it ships, while screens follow where they earn their place. Sharing
        or filing a report works the other way: a person does it, in the app.
        Authoring a forecast scenario and defining a new metric run from Claude,
        ChatGPT or any MCP client today without a dedicated form in the app. A
        new posting rule is written by your AI too, and waits in Posting Rules
        until a person approves it. Anything you drive that way lands in the
        same ledger and shows up on the same screens.
      </>
    ),
  },
  {
    q: 'I own several businesses with separate books. Can I see them all here?',
    a: (
      <>
        Yes. Each set of books gets its own isolated graph (a group keeps its
        companies together in one, and consolidates them), and you switch
        between them from one account. Your account starts with one graph; ask
        for more as you add companies. In your AI chat, add the RoboLedger
        connector once per graph and ask across all of them.
      </>
    ),
  },
  {
    q: 'How do I get started, and what does it cost?',
    a: (
      <>
        Create an account, then create a graph for your books. A graph is paid
        by card from the first month, from $99 a month on the managed platform,
        and a group&apos;s companies share one graph. Or run it yourself;
        it&apos;s open source with no outside investors, so you keep the code
        and the data whatever happens to us.{' '}
        <a
          href={`${ROBOSYSTEMS_URL}/pricing`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary-400 hover:text-primary-300 font-medium"
        >
          See plans
        </a>
      </>
    ),
  },
  {
    q: 'Who runs it day to day?',
    a: (
      <>
        Your own finance people. The controller or CFO who owns the numbers
        approves what the AI drafts, from the AI chat they already use. To put
        AI workflows on your books with your team,{' '}
        <a
          href={HARBINGER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary-400 hover:text-primary-300 font-medium"
        >
          Harbinger FinLab
        </a>
        &apos;s Finance AI Deployment sets it up on the deployment you choose in
        two to three weeks, at a fixed fee. Nobody from Harbinger keeps your
        books or posts an entry.
      </>
    ),
  },
  {
    q: "What isn't built yet?",
    a: (
      <>
        Revenue recognition under ASC 606, books in another currency, and the
        entity breakdown in the XBRL export. Only the group parent&apos;s
        QuickBooks company connects today.
      </>
    ),
  },
]

export default function FaqSection() {
  return (
    <section id="faq" className="relative bg-zinc-950 py-16 sm:py-24">
      <Dust />
      <div className="relative mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 text-center">
          <h2 className="font-heading mb-4 text-3xl font-bold text-white sm:text-4xl">
            Questions, answered
          </h2>
          <p className="text-base text-gray-400">
            The things finance teams ask before they connect their books.
          </p>
        </div>

        <div className="space-y-3">
          {faqs.map((f) => (
            <details
              key={f.q}
              className="group rounded-xl border border-gray-800 bg-linear-to-br from-zinc-900 to-black p-5 [&_svg]:open:rotate-45"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left">
                <span className="font-medium text-white">{f.q}</span>
                <svg
                  className="text-primary-400 h-5 w-5 shrink-0 transition-transform duration-200"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 4v16m8-8H4"
                  />
                </svg>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-gray-400">
                {f.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}
