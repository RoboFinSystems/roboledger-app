import { Dust, GraphOrb } from '@robosystems/core/graph-stage'
import { BOOK_PATH, HARBINGER_URL } from './constants'
import FindATime from './FindATime'

// Harbinger FinLab runs the Finance AI Deployment (renamed from "Pilot" on 2026-11-16, which
// read as both a proof of concept and a copilot): RoboSystems where the customer chooses, on
// their books, with three agent workflows, in two to three weeks, at a fixed fee. Hosting is
// always RoboSystems', never Harbinger's: the RoboSystems managed platform, a Dedicated
// Deployment RoboSystems runs, or the customer's own cloud, where their team deploys it with
// Joey on a screenshare they control. The workflows run on API keys they issue and can
// revoke; nobody from Harbinger signs in to or posts on their books (its MSA, 2.2 and 4.1).
// The wording follows the offer, fee and ledgers lines in the vault's
// gtm/content/positioning.md, which keep the offer speaker-neutral. The old offers
// (implementation and training, referrals to a practice) are listed in
// __tests__/retired-phrases.test.ts, which fails if they come back.
const points = [
  {
    title: 'The knowledge graph we build',
    body: 'Your ledger, mapped so every number traces to its entry, with workspaces beside the books where your agents add their own structure. One other source (a workbook, or numbers from another system) is captured beside the books in the same reporting concepts, and a further source, modelled from your own schema as a graph of its own, is a larger scope, quoted on a call.',
  },
  {
    title: 'Working workflows',
    body: 'Variance explanation and a close checklist, in your MCP client, every number traced to its source.',
  },
  {
    title: 'Your deployment, your keys',
    body: 'In your cloud, your team deploys it with Joey on a screenshare you control; on the managed platform or a Dedicated Deployment, RoboSystems runs it. Either way the workflows run on API keys you issue and can revoke.',
  },
  {
    title: 'Never the pen',
    body: 'Nobody from Harbinger posts, approves or closes a period on your books, or signs in to them. The AI drafts. Your people approve.',
  },
  {
    title: 'Proof',
    body: "Our own companies' books are kept on it.",
  },
  {
    title: 'You keep everything we build',
    body: 'Open source (Apache 2.0 and MIT). You keep the code and the data whatever happens to any vendor, including us.',
  },
]

export default function HarbingerSection() {
  return (
    <section
      id="harbinger"
      className="relative overflow-hidden bg-black py-16 sm:py-24"
    >
      <Dust />
      <GraphOrb side="right" count={1} />
      <div className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="node-card rounded-3xl border border-gray-800 bg-linear-to-br from-zinc-900 to-black p-8 sm:p-12">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <div>
              <div className="bg-secondary-500/15 text-secondary-300 mb-4 inline-block rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase">
                A forward-deployed engineer for finance
              </div>
              <h2 className="font-heading mb-4 text-3xl font-bold text-white sm:text-4xl">
                Your books as a knowledge graph your AI works from, in two to
                three weeks
              </h2>
              <p className="mb-4 text-base leading-relaxed text-gray-300">
                <strong className="text-white">Harbinger FinLab</strong> works
                beside your team as a forward-deployed engineer. The entry scope
                is the Finance AI Deployment: RoboSystems where you choose (the
                RoboSystems managed platform, a Dedicated Deployment RoboSystems
                runs, or your own cloud), on your books, with working agent
                workflows, in two to three weeks, at a fixed fee. It&apos;s for
                the person who owns the numbers (a CFO, a controller or an
                owner) and the person who wires AI to them. Built by a former
                Workiva principal financial knowledge engineer and inactive CPA.
              </p>
              <p className="mb-4 text-sm leading-relaxed text-gray-400">
                A fixed fee, quoted on a call: half up front, half at handover.
                Larger scopes are scoped on a call and quoted. Hosting is
                separate: from $99 a month on the managed platform, Dedicated
                quoted, or free to self-host.
              </p>
              <p className="mb-6 text-sm leading-relaxed text-gray-400">
                QuickBooks connects directly; any other ledger comes in through
                the API.
              </p>
              {/* A plain <a>: /book redirects to the scheduler on another site. */}
              <a
                href={BOOK_PATH}
                className="from-secondary-500 to-primary-500 shadow-secondary-500/25 hover:shadow-secondary-500/40 inline-flex items-center gap-2 rounded-lg bg-linear-to-r px-6 py-3 text-base font-medium text-white shadow-xl transition-all duration-300"
              >
                Book 20 minutes
                <svg
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M17 8l4 4m0 0l-4 4m4-4H3"
                  />
                </svg>
              </a>
              <FindATime className="mt-3" />
              <a
                href={HARBINGER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary-400 hover:text-primary-300 mt-4 inline-block text-sm font-medium"
              >
                About Harbinger FinLab
              </a>
            </div>

            <div className="space-y-3">
              {points.map((p) => (
                <div
                  key={p.title}
                  className="rounded-xl border border-gray-800 bg-zinc-900/50 p-4"
                >
                  <div className="flex items-start gap-3">
                    <svg
                      className="text-secondary-400 mt-0.5 h-5 w-5 shrink-0"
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
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {p.title}
                      </div>
                      <p className="mt-0.5 text-sm text-gray-400">{p.body}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
