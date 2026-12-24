import { defineConfig } from 'vitepress';

// Build-time overrides (home LAN copy, staging). Defaults are production.
const APP_URL = (process.env.DOCS_APP_URL || 'https://app.apiglimpse.com').replace(/\/$/, '');
const MARKETING_URL = (process.env.DOCS_MARKETING_URL || 'https://apiglimpse.com').replace(/\/$/, '');

export default defineConfig({
  title: 'API Glimpse',
  description:
    'Developer docs for API Glimpse — add a connector, then see endpoints and schemas in the dashboard.',
  lang: 'en-US',
  cleanUrls: true,
  // Needs git history; off for container builds (DOCS_LAST_UPDATED=false).
  lastUpdated: process.env.DOCS_LAST_UPDATED !== 'false',

  head: [
    [
      'link',
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: '/favicon.svg',
      },
    ],
    [
      'link',
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    ],
    [
      'link',
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
    ],
    [
      'link',
      {
        href: 'https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Syne:wght@600;700;800&display=swap',
        rel: 'stylesheet',
      },
    ],
  ],

  themeConfig: {
    logo: { src: '/favicon.svg', alt: 'API Glimpse' },
    siteTitle: 'API Glimpse',
    nav: [
      { text: 'Guide', link: '/introduction' },
      { text: 'Use cases', link: '/use-cases' },
      { text: 'Connect', link: '/integrating' },
      {
        text: 'Dashboard',
        link: APP_URL,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      {
        text: 'Homepage',
        link: MARKETING_URL,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
    ],

    sidebar: [
      {
        text: 'Getting started',
        items: [
          { text: 'Introduction', link: '/introduction' },
          { text: 'Quick start', link: '/quick-start' },
          { text: 'Connect your app', link: '/integrating' },
          { text: 'Use cases', link: '/use-cases' },
          { text: 'Sales demo (Acme)', link: '/sales-demo' },
        ],
      },
      {
        text: 'Understand',
        items: [
          { text: 'Architecture', link: '/architecture' },
          { text: 'Concepts', link: '/concepts' },
        ],
      },
    ],

    search: {
      provider: 'local',
    },

    socialLinks: [],

    footer: {
      message: 'Signup open on the dashboard · app.apiglimpse.com',
      copyright: 'API Glimpse · apiglimpse.com',
    },

    editLink: false,
  },
});
