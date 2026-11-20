/**
 * Videos shown on the website. To add or replace one:
 *   1. Put the .mp4 (H.264 + AAC, "faststart") and a poster .jpg in apps/demo/public/media/
 *   2. Add an entry below. Chapters are optional; times are in seconds from the start.
 * Files in public/ are served from the site itself, so the Content-Security-Policy needs no change.
 * To host a large video elsewhere (a CDN), set VITE_PROMO_VIDEO_URL / VITE_COMMUNITY_VIDEO_URL / VITE_ENTERPRISE_VIDEO_URL and add that origin to
 * `media-src` in netlify.toml.
 */
import { safeHttpsUrl } from './site-config';

export interface VideoChapter {
  start: number;
  title: string;
  /** On-screen headlines in this part — also used as the text alternative (transcript). */
  shows: string[];
}

export interface SiteVideo {
  id: string;
  title: string;
  summary: string;
  src: string;
  poster: string;
  /** Length in seconds (shown before the video loads). */
  duration: number;
  /** Product version the video was recorded with. */
  recordedWith: string;
  /** The soundtrack has no speech; all information is shown on screen and in the chapters. */
  audio: 'music' | 'speech';
  chapters: VideoChapter[];
}

const base = import.meta.env.BASE_URL;
const env = import.meta.env as Record<string, string | undefined>;

export const PROMO_VIDEO: SiteVideo = {
  id: 'overview',
  title: 'Aurum Grid in 80 seconds',
  summary: 'What Aurum Grid does: the free Community grid, Enterprise features, formulas, Excel and PDF export, integrated charts, AI, the MCP server, switching from AG Grid and pricing.',
  src: safeHttpsUrl(env.VITE_PROMO_VIDEO_URL) ?? `${base}media/aurum-grid-promo.mp4`,
  poster: `${base}media/aurum-grid-promo-poster.jpg`,
  duration: 77.4,
  recordedWith: '0.7',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Aurum Grid', shows: ['Aurum Grid — the data grid for serious apps', 'Free grid. Enterprise power. React · Angular · Vue · JavaScript'] },
    { start: 7.27, title: 'Free in Community', shows: ['Filter as you type', 'Paste straight from Excel', 'Right-to-left, built in'] },
    { start: 17.84, title: 'Enterprise', shows: ['Group and total in one drag', 'Excel-style fill handle', 'Spreadsheet formulas, built in (free)', 'Export to Excel and PDF', 'Server-side tree data', 'Live data on 50,000 rows', 'Chart any selection, any type'] },
    { start: 46.79, title: 'AI and MCP', shows: ['Ask in plain English', 'Connect your own AI model', 'Let AI assistants query your data with the MCP server'] },
    { start: 59.93, title: 'Scale and switching', shows: ['1,000,000 rows on the server-side model', 'WCAG 2.2 AA · Right-to-left · Live data · 29 runnable examples', 'Coming from AG Grid? Same options. One command: npx @aurum-grid/migrate --write --prompt', 'All 1,119 AG Grid 36.3 options, API methods and events'] },
    { start: 68.67, title: 'Pricing', shows: ['Community: free, MIT licence', 'Enterprise: $200 per developer per year', '30-day free trial · unlimited end users · no sales call', 'npm install @aurum-grid/core'] },
  ],
};

export const COMMUNITY_VIDEO: SiteVideo = {
  id: 'community',
  title: 'Community, step by step',
  summary: 'How to use the free, MIT-licensed grid: install, your framework, the code playground, filtering, editing and pasting from Excel, layout, formulas, find and languages, export, big lists, keyboard use and migrating from AG Grid.',
  src: safeHttpsUrl(env.VITE_COMMUNITY_VIDEO_URL) ?? `${base}media/aurum-grid-community-guide.mp4`,
  poster: `${base}media/aurum-grid-community-guide-poster.jpg`,
  duration: 229.3,
  recordedWith: '0.7',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Introduction', shows: ['How to use Aurum Grid Community — the free, MIT-licensed data grid, step by step'] },
    { start: 11.1, title: 'Install and your framework', shows: ['Step 1: npm install @aurum-grid/core — no licence key, no watermark, no dependencies', 'Step 2: the same options in React, Angular, Vue, the web component and plain JavaScript'] },
    { start: 29.7, title: 'The code playground', shows: ['Every feature has runnable code: edit it in the browser, press Run, then copy it into your app', 'Changing the formula recalculates the totals'] },
    { start: 42.2, title: 'Filtering and editing', shows: ['Filter as you type in the boxes under the headers', 'Edit like a spreadsheet; validators explain what is wrong', 'Ctrl+Z undoes, Ctrl+Y redoes', 'Paste a block from Excel or Sheets; values are checked like typed edits'] },
    { start: 80.0, title: 'Layout', shows: ['Pinned columns and column groups', 'Merge equal cells with spanRows', 'Right-to-left with enableRtl', 'Reorder rows by dragging, or with Alt+Shift+↑/↓'] },
    { start: 127.0, title: 'Formulas, find and languages', shows: ['Spreadsheet formulas: column formulas by field name, cell formulas with A1 references', 'Find across every cell; notes on any cell', 'Every built-in text translated: English, German, French, Spanish'] },
    { start: 175.3, title: 'Export, big lists and keyboard', shows: ['CSV, JSON and XML export are free', '50,000 rows loaded in blocks with the infinite row model', 'Everything works from the keyboard; tested to WCAG 2.2 AA'] },
    { start: 203.9, title: 'Migrating from AG Grid', shows: ['Same option names; npx @aurum-grid/migrate converts the code', '--prompt writes the rest of the job for your AI coding assistant'] },
    { start: 218.2, title: 'Wrap-up', shows: ['npm install @aurum-grid/core — free, MIT licence', 'Every feature has a live preview, steps and code'] },
  ],
};

export const ENTERPRISE_VIDEO: SiteVideo = {
  id: 'enterprise',
  title: 'Enterprise, step by step',
  summary: 'How to use every Enterprise feature: setup, grouping and pivoting, integrated charts, server-side tree data, transactions and pivoting, the viewport model, cell ranges, the fill handle, master/detail, subtotals, tree data, saved views, Excel and PDF export, Ask the grid, your own AI model, the MCP server, AI Studio, governance and pricing.',
  src: safeHttpsUrl(env.VITE_ENTERPRISE_VIDEO_URL) ?? `${base}media/aurum-grid-enterprise-guide.mp4`,
  poster: `${base}media/aurum-grid-enterprise-guide-poster.jpg`,
  duration: 337.6,
  recordedWith: '0.7',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Introduction', shows: ['How to use Aurum Grid Enterprise — everything in Community, plus what data-heavy teams need'] },
    { start: 11.4, title: 'Set up', shows: ['Install, then registerEnterprise(); without a key it runs as a 30-day trial'] },
    { start: 21.5, title: 'Group, pivot and integrated charts', shows: ['Group and total by any column: drag a header into the bar', 'Pivot: regions across, desks down', 'Tick rows and the chart follows', 'Right-click → Chart: every chart type on the rows you picked', 'Chart window: switch type, set up, customise; download PNG or SVG'] },
    { start: 79.3, title: 'Server-side and live data', shows: ['Server-side tree data: each folder loads when it is opened', 'Server-side transactions: live changes, no reload', 'Server-side pivoting: your server aggregates', 'Viewport row model: live prices on 50,000 rows'] },
    { start: 131.1, title: 'Ranges, fill handle and details', shows: ['Select a range and see the totals', 'Drag the corner to continue a series; Alt copies; one Ctrl+Z undoes it', 'Master/detail: open a row to see its details'] },
    { start: 165.8, title: 'Reporting: subtotals, tree data, views, Excel and PDF', shows: ['A subtotal under every group, month groups and a grand total', 'Tree data from paths; sizes roll up', 'Save a view and share it with a link', 'CSV, styled Excel and a real PDF'] },
    { start: 210.3, title: 'Ask AI and your own model', shows: ['Ask the grid: type what you want to see; built-in rules, nothing leaves the page', 'Connect any model (OpenAI-compatible, Azure, local) as an agent; every tool call is checked and logged'] },
    { start: 250.8, title: 'MCP server', shows: ['Let AI assistants such as Claude Desktop, Cursor and VS Code query your data', 'Add one entry to the AI app\'s settings', 'Ask for total P&L by desk: the exact reply the assistant receives', 'Unknown fields are refused, with the reason'] },
    { start: 271.8, title: 'AI Studio', shows: ['Build reports by asking: questions, charts and KPIs from a sentence', 'Every step the agent took is shown'] },
    { start: 295.1, title: 'Governance', shows: ['Bulk update', 'Four-eyes approval', 'Masking by role', 'Tamper-evident audit trail'] },
    { start: 318.9, title: 'Pricing and wrap-up', shows: ['$200 per developer per year; unlimited end users; licence key by email', 'Start your 30-day free trial: npm install @aurum-grid/enterprise'] },
  ],
};

export const BEYOND_VIDEO: SiteVideo = {
  id: 'beyond',
  title: 'What you get beyond AG Grid',
  summary: 'Side by side with AG Grid Enterprise: the same grid API, plus an MCP server for your data, plain-English control without an AI account, AI Studio, governance, Gantt, import studio and dashboards, all in one licence.',
  src: `${base}media/aurum-grid-beyond-ag-grid.mp4`,
  poster: `${base}media/aurum-grid-beyond-ag-grid-poster.jpg`,
  duration: 75.7,
  recordedWith: '0.7',
  audio: 'music',
  chapters: [
    { start: 0, title: "Coming from AG Grid?", shows: ["Every option, API method and event: 1,119 of 1,119", "npx @aurum-grid/migrate --write"] },
    { start: 7.8, title: "What is different", shows: ["Plain-English control: AG Grid AI Toolkit needs your own LLM; Aurum has built-in rules or your own model", "MCP server: AG Grid's helps you write code; Aurum's lets AI assistants query your data", "Dashboards: AG Studio is a separate product; Aurum AI Studio is included", "Gantt: Bryntum Gantt is a separate product; Aurum Gantt is included"] },
    { start: 18.33, title: "Extras, shown working", shows: ["An MCP server that queries your data", "Ask the grid with no AI account", "Or connect your own model", "AI Studio: reports from a sentence", "Masking, four-eyes approval, audit trail", "Gantt on the same grid", "CSV and Excel import studio", "Dashboards you can rearrange", "Switch from AG Grid with one command"] },
    { start: 65.1, title: "Price", shows: ["AG Grid Enterprise: from $999 per developer, perpetual, 1 year of updates (ag-grid.com, 20 Nov 2026)", "Aurum Grid Enterprise: $200 per developer per year, all of the above", "30-day free trial: npm install @aurum-grid/enterprise"] },
  ],
};

export const EVERY_FEATURE_VIDEO: SiteVideo = {
  id: 'every-feature',
  title: 'Every feature',
  summary: 'All 29 grid features and the apps included with Enterprise, each labelled Free or Enterprise.',
  src: `${base}media/aurum-grid-every-feature.mp4`,
  poster: `${base}media/aurum-grid-every-feature-poster.jpg`,
  duration: 219.0,
  recordedWith: '0.7',
  audio: 'music',
  chapters: [
    { start: 0.0, title: "Introduction", shows: ["Aurum Grid: every feature, in under four minutes"] },
    { start: 7.43, title: "Community (free)", shows: ["Filter as you type", "Edit, undo and paste from Excel", "Spreadsheet formulas", "Find, notes and a toolbar", "Every text translated, any theme", "Pinned columns and column groups", "Merge cells with row spanning", "Wrapped text and auto row height", "Right-to-left, built in", "Reorder rows by dragging", "Your own cell components", "50,000 rows, loaded in blocks", "Full keyboard use · WCAG 2.2 AA", "Export to CSV, Excel and PDF"] },
    { start: 82.53, title: "Enterprise", shows: ["Group and total in one drag", "Subtotals and grand totals", "Pivot tables", "Tree data from paths", "Server-side tree data", "Server-side pivoting", "Live data on 50,000 rows", "1,000,000 rows, grouped on the server", "Cell ranges with live totals", "Excel-style fill handle", "Master / detail rows", "Save and share views", "Chart any selection, any type"] },
    { start: 153.07, title: "AI in the grid", shows: ["Ask in plain English", "Connect your own AI model", "Let AI assistants query your data"] },
    { start: 171.53, title: "Apps included with Enterprise", shows: ["AI Studio: reports from a sentence", "Masking, approvals, audit trail", "Gantt on the same grid", "CSV and Excel import studio", "Dashboards you can rearrange", "Ready-made HR and finance dashboards", "Themes: brand, dark, high contrast"] },
    { start: 211.37, title: "Pricing", shows: ["Community: free, MIT licence", "Enterprise: $200 per developer per year; 30-day free trial; unlimited end users"] },
  ],
};

export const VIDEOS: SiteVideo[] = [PROMO_VIDEO, BEYOND_VIDEO, EVERY_FEATURE_VIDEO, COMMUNITY_VIDEO, ENTERPRISE_VIDEO];

/** Short silent clip of a Features example (public/media/clips/<id>.mp4), shown next to its guide. */
export const FEATURE_CLIPS = new Set(['filtering', 'editing', 'pinning', 'spanning', 'rtl', 'drag', 'infinite', 'a11y', 'formulas', 'find-notes', 'languages', 'grouping', 'pivot', 'ss-tree', 'ss-pivot', 'viewport', 'selection', 'fill', 'master', 'charts', 'ai-commands', 'ai-agent', 'exports', 'group-totals', 'views', 'tree']);
export const clipUrl = (id: string) => ({ src: `${base}media/clips/${id}.mp4`, poster: `${base}media/clips/${id}.jpg` });

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
