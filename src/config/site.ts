/**
 * Site-wide branding and metadata.
 *
 * PlayWithDocs is an original brand: the mark is a stacked-pages glyph whose
 * top sheet folds into a play triangle. No third-party logos, icons, or layouts
 * are used anywhere in this project.
 */

export const siteConfig = {
  name: 'PlayWithDocs',
  tagline: 'Every PDF tool. One place. Just ask.',
  description:
    'A fast, private PDF toolkit — merge, split, compress, convert, sign and more. Or just tell the assistant what you need and it does it for you.',
  url: process.env.APP_URL ?? 'http://localhost:3000',
  // No accounts, no plans, no billing. Everything is free and runs on your box.
  auth: false,
  links: {
    github: 'https://github.com/playwithdocs/playwithdocs',
  },
  nav: [
    { title: 'Tools', href: '/tools' },
    { title: 'Workspace', href: '/workspace' },
    { title: 'Help', href: '/help' },
    { title: 'FAQ', href: '/faq' },
    { title: 'Contact', href: '/contact' },
  ],
} as const;

export type SiteConfig = typeof siteConfig;
