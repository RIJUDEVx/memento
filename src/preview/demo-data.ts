import type { Category, Post, SyncMeta } from "@/lib/types";

function svgDataUrl(label: string, from: string, to: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><text x="50%" y="50%" fill="rgba(255,255,255,.9)" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="600" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function avatar(label: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="${bg}"/><text x="50%" y="52%" fill="white" font-family="Inter, system-ui, sans-serif" font-size="38" font-weight="700" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const hour = 3_600_000;
const now = Date.now();

const authors = {
  mira: {
    id: "u1",
    name: "Mira Chen",
    handle: "mirachen",
    avatarUrl: avatar("M", "#6d5efc"),
    verified: true,
  },
  theo: {
    id: "u2",
    name: "Theo Park",
    handle: "theopark",
    avatarUrl: avatar("T", "#e5484d"),
    verified: false,
  },
  june: {
    id: "u3",
    name: "June Okafor",
    handle: "juneokafor",
    avatarUrl: avatar("J", "#0e9f6e"),
    verified: true,
  },
  ivan: {
    id: "u4",
    name: "Ivan Petrov",
    handle: "ivanbuilds",
    avatarUrl: avatar("I", "#f59e0b"),
    verified: false,
  },
  noor: {
    id: "u5",
    name: "Noor Ahmed",
    handle: "noorwrites",
    avatarUrl: avatar("N", "#0ea5e9"),
    verified: false,
  },
};

export const demoPosts: Post[] = [
  {
    id: "1001",
    author: authors.mira,
    text: "Design engineering tip:\n\nIn a ⌘K menu, the highlight should move, not the list. `scrollIntoView({ block: 'nearest' })` keeps the row under your eye while the list stays still.\n\nSmall detail, huge difference in how fast the menu feels.",
    createdAt: now - 3 * hour,
    lang: "en",
    media: [
      {
        id: "m1",
        kind: "video",
        url: svgDataUrl("Menu animation · 0:08", "#3b2f8f", "#c084fc"),
        alt: "Screen recording of a command menu",
        width: 1280,
        height: 720,
        videoUrl: "https://example.com/menu-demo.mp4",
        durationMs: 8000,
      },
    ],
    links: [],
    quoted: null,
    metrics: { likes: 1840, replies: 42, reposts: 213, bookmarks: 604, views: 122_000 },
    sources: {
      bookmarks: { firstSeenAt: now - 2 * hour, lastSeenAt: now - 2 * hour, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 2 * hour,
    lastSeenAt: now - 2 * hour,
    updatedAt: now - 2 * hour,
  },
  {
    id: "1002",
    author: authors.theo,
    text: "The best onboarding is a product that already works on the first click. Empty states are a design decision, not an afterthought.",
    createdAt: now - 7 * hour,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 420, replies: 18, reposts: 51, bookmarks: 96, views: 31_000 },
    sources: {
      likes: { firstSeenAt: now - 6 * hour, lastSeenAt: now - 6 * hour, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 6 * hour,
    lastSeenAt: now - 6 * hour,
    updatedAt: now - 6 * hour,
  },
  {
    id: "1003",
    author: authors.june,
    text: "We replaced our search servers with two static files on R2.\n\n1.15M live jobs. 222 MB total. 2 ms searches. $0 overage on a $5 Workers plan.\n\nRepo below — MIT licensed.",
    createdAt: now - 26 * hour,
    lang: "en",
    media: [],
    links: [
      {
        url: "https://github.com/example/static-search",
        display: "github.com/example/static-search",
        short: "https://t.co/abc",
      },
    ],
    quoted: null,
    metrics: { likes: 3120, replies: 88, reposts: 402, bookmarks: 911, views: 410_000 },
    sources: {
      bookmarks: { firstSeenAt: now - 25 * hour, lastSeenAt: now - hour, removedAt: null },
      likes: { firstSeenAt: now - 25 * hour, lastSeenAt: now - hour, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 25 * hour,
    lastSeenAt: now - hour,
    updatedAt: now - hour,
  },
  {
    id: "1004",
    author: authors.ivan,
    text: "Typography cheat sheet for dashboards:\n\n• one family, two weights\n• tabular numerals for every metric\n• 1.25 ratio for type scale\n• line height 1.45 for dense tables\n\nThat's it. Restraint reads as confidence.",
    createdAt: now - 2 * 24 * hour - 4 * hour,
    lang: "en",
    media: [
      {
        id: "m2",
        kind: "photo",
        url: svgDataUrl("Type scale", "#0f766e", "#5eead4"),
        alt: "A chart of dashboard type sizes",
        width: 1200,
        height: 800,
        videoUrl: null,
        durationMs: null,
      },
    ],
    links: [],
    quoted: null,
    metrics: { likes: 980, replies: 31, reposts: 140, bookmarks: 388, views: 74_000 },
    sources: {
      bookmarks: {
        firstSeenAt: now - 2 * 24 * hour,
        lastSeenAt: now - 2 * 24 * hour,
        removedAt: now - 20 * hour,
      },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 2 * 24 * hour,
    lastSeenAt: now - 2 * 24 * hour,
    updatedAt: now - 20 * hour,
  },
  {
    id: "1005",
    author: authors.noor,
    text: 'Prompt I keep coming back to when evaluating a new AI coding tool:\n\n"Find all of the implicit state machines in this app. Show me the transitions that can get stuck, then write one regression test for the riskiest one."\n\nIt separates tools that pattern-match from tools that reason.',
    createdAt: now - 3 * 24 * hour,
    lang: "en",
    media: [],
    links: [],
    quoted: {
      id: "q200",
      author: authors.mira,
      text: "State machines are the cheapest architecture you can add to a messy frontend. One boolean is not a state machine, but three booleans pretending to be one is where bugs live.",
      createdAt: now - 3 * 24 * hour - 2 * hour,
      media: [],
      links: [],
    },
    metrics: { likes: 1560, replies: 64, reposts: 190, bookmarks: 720, views: 96_000 },
    sources: {
      likes: { firstSeenAt: now - 3 * 24 * hour, lastSeenAt: now - 3 * 24 * hour, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 3 * 24 * hour,
    lastSeenAt: now - 3 * 24 * hour,
    updatedAt: now - 3 * 24 * hour,
  },
  {
    id: "1006",
    author: authors.mira,
    text: "Shipping a local-first notes app this week. Everything is a file on your disk, search is instant, and there is no account screen. The entire settings page fits on one card.\n\nLaunch thread below.",
    createdAt: now - 5 * 24 * hour,
    lang: "en",
    media: [
      {
        id: "m3",
        kind: "photo",
        url: svgDataUrl("Local-first notes", "#7c2d12", "#fdba74"),
        alt: "Notes app home screen",
        width: 1200,
        height: 800,
        videoUrl: null,
        durationMs: null,
      },
      {
        id: "m4",
        kind: "photo",
        url: svgDataUrl("Search palette", "#1e3a8a", "#93c5fd"),
        alt: "Search palette overlay",
        width: 1200,
        height: 800,
        videoUrl: null,
        durationMs: null,
      },
    ],
    links: [],
    quoted: null,
    metrics: { likes: 2410, replies: 97, reposts: 322, bookmarks: 1020, views: 210_000 },
    sources: {
      bookmarks: {
        firstSeenAt: now - 5 * 24 * hour + hour,
        lastSeenAt: now - 5 * 24 * hour + hour,
        removedAt: null,
      },
    },
    manualCategories: ["cat-design"],
    hiddenCategories: [],
    firstSeenAt: now - 5 * 24 * hour + hour,
    lastSeenAt: now - 5 * 24 * hour + hour,
    updatedAt: now - 5 * 24 * hour + hour,
  },
  {
    id: "1007",
    author: authors.theo,
    text: "Reminder that a changelog is a product surface. Write it for the person deciding whether to upgrade, not for the person who wrote the PR.",
    createdAt: now - 9 * 24 * hour,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 760, replies: 22, reposts: 89, bookmarks: 205, views: 52_000 },
    sources: {
      bookmarks: {
        firstSeenAt: now - 9 * 24 * hour,
        lastSeenAt: now - 9 * 24 * hour,
        removedAt: now - 8 * 24 * hour,
      },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 9 * 24 * hour,
    lastSeenAt: now - 9 * 24 * hour,
    updatedAt: now - 8 * 24 * hour,
  },
  {
    id: "1008",
    author: authors.june,
    text: 'A small SQL trick I use for every audit table: store the actor and the reason on the same row as the change. When someone asks "who changed this and why" eighteen months later, the answer is already next to the data.',
    createdAt: now - 14 * 24 * hour,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 1130, replies: 39, reposts: 176, bookmarks: 540, views: 68_000 },
    sources: {
      likes: {
        firstSeenAt: now - 14 * 24 * hour,
        lastSeenAt: now - 14 * 24 * hour,
        removedAt: null,
      },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: now - 14 * 24 * hour,
    lastSeenAt: now - 14 * 24 * hour,
    updatedAt: now - 14 * 24 * hour,
  },
];

export const demoCategories: Category[] = [
  {
    id: "cat-design",
    name: "Design",
    color: "violet",
    keywords: ["design", "typography", "menu", "empty state"],
    authors: ["mirachen"],
    domains: ["figma.com"],
    createdAt: 1,
  },
  {
    id: "cat-engineering",
    name: "Engineering",
    color: "sky",
    keywords: ["sql", "search", "workers", "state machine"],
    authors: ["juneokafor"],
    domains: ["github.com"],
    createdAt: 2,
  },
  {
    id: "cat-ai",
    name: "AI",
    color: "emerald",
    keywords: ["ai", "prompt", "model"],
    authors: [],
    domains: [],
    createdAt: 3,
  },
];

export const demoMeta: SyncMeta = {
  bookmarks: {
    lastAttemptAt: now - 12 * 60_000,
    lastSuccessAt: now - 12 * 60_000,
    complete: true,
    lastError: null,
  },
  likes: {
    lastAttemptAt: now - 12 * 60_000,
    lastSuccessAt: now - 12 * 60_000,
    complete: true,
    lastError: null,
  },
};
