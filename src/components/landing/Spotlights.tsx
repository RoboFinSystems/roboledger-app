import { Dust, GraphGalaxies } from '@robosystems/core/graph-stage'
import { LiveDemo } from '@robosystems/core/ui-components'
import ProductShot from './ProductShot'

interface Spotlight {
  id: string
  label: string
  title: string
  description: string
  bullets: string[]
  caption: string
  /** Animated demo module under /public/demos. */
  demo: string
  /** What the demo shows, for screen readers. */
  demoLabel: string
}

// Ordered for the finance lead, not the bookkeeper: read the numbers, then the event
// ledger they come from (2026-11-24: the inbox moved up from last, because events before
// entries is what sets this ledger apart), the group's statements, question them, plan
// from them, ask in plain English; the period close follows them. Every bullet can be shown on the Driftline demo account.
const spotlights: Spotlight[] = [
  {
    id: 'reporting',
    label: 'Reporting & XBRL',
    title: 'Live statements, and every figure opens',
    description:
      'See the balance sheet and income statement straight from the ledger on any day of the month, no close required, for one company or the whole group. Click a figure to see the accounts it was summed from. When it is time to send, freeze it into a report and download it as a file you keep.',
    bullets: [
      "Drill from a statement, the trial balance or the journal into an account's register",
      'Income statement columns by department, class, location or project, and CSV on every statement',
      "Download a report as Excel, a DataBook, a holon (RDF), Tavi JSON or XBRL 2.1 and send it to anyone, or share it straight into an investor's own graph",
    ],
    caption: 'Ledger › Statements',
    demo: 'statements',
    demoLabel:
      'A balance sheet and income statement rendered live from the ledger, a report moving from draft to filed, then the report page’s download menu: Tavi, the holon, the holon with lineage, the DataBook and the XBRL 2.1 package.',
  },
  {
    id: 'inbox',
    label: 'Event-driven ledger',
    title: 'An inbox for your books',
    description:
      'Every QuickBooks transaction and bank line is kept as a typed business event. QuickBooks transactions are already booked there, so they post on sync. Bank lines wait here with a suggested account and where it came from; you set the rules, and the close posts what has been sorted.',
    bullets: [
      "Suggestions from an open bill or invoice, the counterparty's learned default or the bank's category, each labelled, and the learned ones approved in bulk",
      'Posting Rules: a rule your AI proposes books nothing until a person approves it',
      'Settle a bill from the line it paid, and see receivables and payables aged by days past due',
    ],
    caption: 'Ledger › Inbox',
    demo: 'inbox',
    demoLabel:
      'A customer payment arriving in the inbox, classified by AI, previewed as a balanced entry, and committed by a person.',
  },
  {
    id: 'groups',
    label: 'Groups & consolidation',
    title: "Consolidated statements, drafted from each company's books",
    description:
      "Add each company with the share the parent holds. Every month your AI drafts the consolidating entries from the books: the parent's investment against each subsidiary's capital, what the companies owe and bill each other, and an outside owner's share. A person posts them. The group's close waits on anything the books don't explain, and closing over a difference is a person's decision.",
    bullets: [
      'A worksheet with every company in its own column, then combined, the adjustments and consolidated',
      'Noncontrolling interest, the equity method, and a company bought, partly sold or sold out of the group mid-year',
      'Each company closes on its own calendar; what the books cannot explain is named for you, never plugged',
    ],
    caption: 'Ledger › Statements › Worksheet',
    demo: 'group',
    demoLabel:
      "Driftline's August consolidation worksheet filling company by company, the drafted adjustments explained one at a time, and a person closing the group's month.",
  },
  {
    id: 'explorer',
    label: 'Block Explorer',
    title: 'Open up any number and see how it was built',
    description:
      'When someone asks where a number came from, open it. Every statement, schedule, metric and disclosure opens the same way: the rendered figure and the facts behind it are one toggle apart.',
    bullets: [
      'Six views per block: rendered, chart, facts, elements, validation, and business rules',
      'Compute a metric for a new period on the spot and watch its time series extend',
      'A link that reopens the same view, and CSV export on every view',
    ],
    caption: 'Explorer',
    demo: 'explorer',
    demoLabel:
      'The Gross Margin block opened through its rendered, chart, facts and validation views.',
  },
  {
    id: 'plan',
    label: 'Planning & forecast',
    title: 'Plan forward from the books you just closed',
    description:
      'Your closed months and your forecast in one monthly grid. Switch to a scenario and see what it does to cash, with its levers sitting right beneath the statements they drive.',
    bullets: [
      'Income Statement, Balance Sheet, and Cash Flow month by month, with actuals and forward columns in the same row',
      'Switch scenarios in place; the assumption levers driving the forecast render in the same grid',
      'Trailing-window control, CSV export, and shareable scenario links',
    ],
    caption: 'Plan',
    demo: 'plan',
    demoLabel:
      'The plan grid rolling forward from actuals as one payment-terms assumption changes.',
  },
  {
    id: 'console',
    label: 'AI Console',
    title: 'Ask about your books, or have it do the work',
    description:
      'Get the answer yourself instead of waiting on a report, and hand off the routine work. Use the AI Console in the app, or connect Claude, ChatGPT or any MCP client and use the same tools from the chat you already use.',
    bullets: [
      'Ask in plain English; answers come from your ledger, with the generated query beside the result',
      'Start with /do to sort bank-feed lines, draft the month’s schedule entries, or build a metric, forecast, or draft report, on a stronger model than questions use, because a wrong change costs more than a wrong answer',
      'Nothing posts on its own: what it sorts or drafts waits for a person to commit, close or publish',
    ],
    caption: 'Console',
    demo: 'console',
    demoLabel:
      'The AI Console answering which customers owe the most, with the generated query and the result.',
  },
  {
    id: 'close',
    label: 'Period close',
    title: 'Close the period with guard rails',
    description:
      'The entries get drafted; you review and approve. A sequential close backed by a fiscal calendar, reconciliations and a rule engine, so no one locks an unbalanced, unreconciled or out-of-order month.',
    bullets: [
      'Bank reconciliations against the statement: its cycle, the lines the bank has not cleared, the roll-forward, and a sign-off',
      'Schedules for depreciation, prepaids, loans and custom curves, previewed month by month before they draft',
      'Blockers in plain words (sync stale, out of sequence, unmapped accounts), reopen with an audit reason, optional write-back to QuickBooks',
    ],
    caption: 'Ledger › Closing Book',
    demo: 'close',
    demoLabel:
      'Schedule entries drafting, every close check passing, and the period closing after a person approves.',
  },
]

export default function Spotlights() {
  return (
    <section id="features" className="relative bg-black py-16 sm:py-24">
      <Dust />
      <GraphGalaxies count={5} />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-16 text-center">
          <div className="bg-primary-500/20 text-primary-400 mb-4 inline-block rounded-full px-4 py-1 text-sm font-semibold">
            Inside RoboLedger
          </div>
          <h2 className="font-heading mb-6 text-3xl font-bold text-white sm:text-4xl md:text-5xl">
            From the first question to the close
          </h2>
          <p className="mx-auto max-w-3xl text-base text-gray-300 sm:text-lg md:text-xl">
            Seven views of the same live books. Read the statements, see the
            events every entry came from, consolidate a whole group, open any
            number, plan forward and ask in plain English. The close runs on the
            same books.
          </p>
        </div>

        <div className="space-y-16 lg:space-y-24">
          {spotlights.map((s, idx) => (
            <div
              key={s.id}
              id={s.id}
              className={`grid scroll-mt-24 items-center gap-8 lg:grid-cols-2 lg:gap-14 ${
                idx % 2 === 1 ? 'lg:[&>figure]:order-first' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="bg-secondary-500/15 text-secondary-300 mb-4 inline-block rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase">
                  {s.label}
                </div>
                <h3 className="font-heading mb-4 text-2xl font-bold text-white sm:text-3xl">
                  {s.title}
                </h3>
                <p className="mb-6 text-base leading-relaxed text-gray-300">
                  {s.description}
                </p>
                <ul className="space-y-3">
                  {s.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-3">
                      <svg
                        className="text-primary-400 mt-0.5 h-5 w-5 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <span className="text-sm text-gray-300">{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <ProductShot alt={`RoboLedger: ${s.title}`} caption={s.caption}>
                <LiveDemo
                  name={s.demo}
                  aspect={1200 / 750}
                  phoneAspect={720 / 740}
                  label={s.demoLabel}
                />
              </ProductShot>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
