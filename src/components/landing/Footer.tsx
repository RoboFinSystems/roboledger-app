'use client'

import { PRODUCT_PAGES } from '@/lib/product-pages'
import { LandingFooter } from '@robosystems/core'
import ContactModal from './ContactModal'

export default function Footer() {
  return (
    <LandingFooter
      tagline="The general ledger built on RoboSystems, the open-source knowledge graph for finance."
      productLinks={[
        { label: 'How it works', href: '/#how-it-works' },
        { label: 'Consolidation', href: '/#groups' },
        { label: 'Features', href: '/#features' },
        { label: 'Platform', href: '/#platform' },
        { label: 'The Finance AI Deployment', href: '/#harbinger' },
        { label: 'FAQ', href: '/#faq' },
        { label: 'Docs', href: '/docs' },
        ...PRODUCT_PAGES.map((page) => ({
          label: page.navLabel,
          href: page.path,
        })),
      ]}
      // The Company column's Blog link goes to this site's own lane (core 0.8.8).
      blogHref="/blog"
      contactModal={ContactModal}
      // Sensiba's SOC 2 Type 2 badge, exactly as issued (white variant, dark
      // backgrounds only): the firm allows no change to its form, colour or
      // layout, and allows it for fifteen months from the report date, so it
      // comes off or is replaced by the next report's badge before 2028-03-22.
      attestation={{
        src: '/images/logos/sensiba-soc2-type2-white-h.png',
        width: 535,
        height: 250,
        alt: 'Sensiba SOC 2 Type 2 badge',
        caption: 'SOC 2 Type II report (Security criteria)',
        href: 'https://trust.robosystems.ai',
      }}
    />
  )
}
