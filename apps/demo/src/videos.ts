/**
 * Videos shown on the website. To add or replace one:
 *   1. Put the .mp4 (H.264 + AAC, "faststart") and a poster .jpg in apps/demo/public/media/
 *   2. Add an entry below. Chapters are optional; times are in seconds from the start.
 * Files in public/ are served from the site itself, so the Content-Security-Policy needs no change.
 * To host a large video elsewhere (a CDN), set VITE_TOUR_VIDEO_URL and add that origin to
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

export const TOUR: SiteVideo = {
  id: 'product-tour',
  title: 'Aurum Grid product tour',
  summary: 'Six minutes, start to finish: speed, editing, imports, bank controls, charts, AI, MCP, Angular and dashboards.',
  src: safeHttpsUrl(env.VITE_TOUR_VIDEO_URL) ?? `${base}media/aurum-grid-tour.mp4`,
  poster: `${base}media/aurum-grid-tour-poster.jpg`,
  duration: 365,
  recordedWith: '0.6',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Introduction', shows: ['Aurum Grid — the enterprise data grid with AI built in', 'New in 0.6: Angular, right-click charts, AI & MCP guides, light theme, $20 a year', 'React · Angular · Vue · Vanilla JS · TypeScript'] },
    { start: 15.9, title: 'Speed, live prices, filters and search', shows: ['100,000 rows, zero lag', 'Live streaming prices', 'Excel-style filters', 'Search every column as you type'] },
    { start: 55.3, title: 'Editing cells and whole rows', shows: ['Edit cells like Excel', 'Choose how people edit', 'Edit a whole row at once', 'Review changes before saving'] },
    { start: 98.6, title: 'Import, edit and export spreadsheets', shows: ['Drop in any spreadsheet', 'Upload, edit, save', 'Download the edited file'] },
    { start: 136.1, title: 'Bank controls', shows: ['Sensitive data masked by role', 'The four-eyes rule (maker-checker), fully audited', 'Flag a wrong value on the cell', 'Tamper-evident audit trail', 'Block exports by role', 'AI spots unusual values'] },
    { start: 195.0, title: 'Integrated charts', shows: ['Tick rows — clicking a cell keeps your ticks', 'Right-click → Chart N selected rows', '29 chart types, one click away'] },
    { start: 222.2, title: 'Ask the grid (AI)', shows: ['Ask in plain English', 'Ready-made prompts', 'Type a sentence, get a chart'] },
    { start: 247.0, title: 'Dashboards', shows: ['Executive dashboards in minutes', 'Describe a widget and AI builds it'] },
    { start: 260.6, title: 'MCP server for AI assistants', shows: ['Three steps to set up', 'The settings to paste into your AI app', 'The real server answering in the page; unknown fields refused'] },
    { start: 277.1, title: 'AI agent and Angular', shows: ['An AI agent with your own model, every tool call checked', 'Native Angular component, plus React, Vue and JavaScript'] },
    { start: 292.0, title: 'Feedback and usage insights', shows: ['Hear from users inside the app', 'One-click "Was this helpful?"', 'See which features people really use'] },
    { start: 326.8, title: 'Themes', shows: ['8 built-in themes, all passing WCAG AA contrast — or build your own'] },
    { start: 337.5, title: 'Pricing and security', shows: ['$20 per developer per year, 30-day free trial', 'Bank-grade by design: strict CSP, Trusted Types, no eval, zero runtime dependencies'] },
    { start: 353.5, title: 'Wrap-up', shows: ['Start your 30-day free trial', 'npm install aurum-grid'] },
  ],
};

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
