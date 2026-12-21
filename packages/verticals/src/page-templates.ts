// Starting points for a new page in the Editor's Add page dialog. Like the rest of this
// package, a template only NAMES section types; the Editor fills each from its schema
// defaults (seedSection) and lays the `settings` here on top.
//
// Hero and Gallery are left out on purpose: their slides and photos are store-wide
// (stores.settings), so on a second page they would repeat Home's.
import type { SeedSection } from './index'

export type PageTemplateId = 'blank' | 'about' | 'contact' | 'faq' | 'landing'

export interface PageTemplate {
  id: PageTemplateId
  name: string
  /** One line in the dialog. */
  description: string
  /** The new page's title, which the merchant can change before creating it. */
  title: string
  sections: SeedSection[]
}

export const PAGE_TEMPLATES: readonly PageTemplate[] = [
  {
    id: 'blank',
    name: 'Blank',
    description: 'One text section to start from.',
    title: 'New page',
    sections: [{ type: 'story', settings: { eyebrow: '', heading: 'A new page' } }],
  },
  {
    id: 'about',
    name: 'About',
    description: 'Your story, what makes you different, and what customers say.',
    title: 'About us',
    sections: [
      { type: 'story' },
      { type: 'columns', settings: { heading: 'What makes us different' } },
      { type: 'testimonials' },
    ],
  },
  {
    id: 'contact',
    name: 'Contact',
    description: 'How to reach you, and where to find you.',
    title: 'Contact',
    sections: [
      { type: 'contact', settings: { heading: 'Get in touch' } },
      { type: 'location' },
    ],
  },
  {
    id: 'faq',
    name: 'FAQ',
    description: 'Answers to what customers ask most, and a way to ask more.',
    title: 'FAQ',
    sections: [
      { type: 'faq', settings: { heading: 'Frequently asked questions' } },
      { type: 'contact', settings: { heading: 'Still have a question?' } },
    ],
  },
  {
    id: 'landing',
    name: 'Landing page',
    description: 'For a sale or a launch: an offer, the products, and a signup.',
    title: 'Special offer',
    sections: [
      { type: 'promo' },
      { type: 'featured' },
      { type: 'signup' },
    ],
  },
]
