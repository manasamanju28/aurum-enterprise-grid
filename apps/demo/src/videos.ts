/**
 * Videos shown on the website. To add or replace one:
 *   1. Put the .mp4 (H.264 + AAC, "faststart") and a poster .jpg in apps/demo/public/media/
 *   2. Add an entry below. Chapters are optional; times are in seconds from the start.
 * Files in public/ are served from the site itself, so the Content-Security-Policy needs no change.
 * To host a large video elsewhere (a CDN), set VITE_PROMO_VIDEO_URL and add that origin to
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
  /** 'speech': a voiceover; 'music': no speech, everything is on screen and in the chapters. */
  audio: 'music' | 'speech';
  chapters: VideoChapter[];
}

const base = import.meta.env.BASE_URL;
const env = import.meta.env as Record<string, string | undefined>;

export const DEMO_VIDEO: SiteVideo = {
  id: 'every-feature',
  title: 'Every feature, in two minutes',
  summary: 'A voiced walk through all of Aurum Grid in the real product: filtering, editing, formulas, grouping, pivots, a million server-side rows, live data, charts, dashboards, Gantt, exports, AI and governance. Free and open source (MIT).',
  src: safeHttpsUrl(env.VITE_PROMO_VIDEO_URL) ?? `${base}media/aurum-grid-every-feature.mp4`,
  poster: `${base}media/aurum-grid-every-feature-poster.jpg`,
  duration: 130,
  recordedWith: '0.9',
  audio: 'speech',
  chapters: [
    { start: 0, title: 'Every feature, free', shows: ['Free and open source under the MIT licence'] },
    { start: 7.3, title: 'Filter, edit and calculate', shows: ['Filters on every column', 'Edit cells or whole rows', 'Spreadsheet formulas', 'Fill handle'] },
    { start: 23.06, title: 'Select, pin and arrange', shows: ['Range selection, copy and paste', 'Pin, move and span columns'] },
    { start: 31.37, title: 'Group, tree and master/detail', shows: ['Group rows with totals', 'Tree data', 'Master and detail grids'] },
    { start: 42.34, title: 'Pivot tables', shows: ['Pivot your data in a click'] },
    { start: 44.76, title: 'Big and live data', shows: ['One million rows on the server', 'Live prices across 50,000 rows'] },
    { start: 55.51, title: 'Charts and dashboards', shows: ['Integrated charts', 'Dashboards that cross-filter', 'Finance and HR examples'] },
    { start: 65.71, title: 'Gantt', shows: ['Project plans with the critical path'] },
    { start: 69.45, title: 'Export, views and notes', shows: ['Excel, CSV and PDF', 'Saved views', 'Find and cell notes'] },
    { start: 80.83, title: 'Understand the numbers', shows: ['Compare with a snapshot', 'Explain this number'] },
    { start: 87.74, title: 'AI', shows: ['Commands in plain English', 'AI Studio reports'] },
    { start: 96.52, title: 'Governance', shows: ['Masking by role', 'Tamper-evident audit trail', 'Four-eyes approval'] },
    { start: 103.61, title: 'Themes, accessibility, languages', shows: ['Your brand colours', 'Keyboard and screen readers', 'Right-to-left languages'] },
    { start: 112.13, title: 'Frameworks and licence', shows: ['React, Angular, Vue or JavaScript', 'MIT: no key, no trial, no watermark'] },
    { start: 121.15, title: 'Get it', shows: ['npm install aurum-grid', 'Star it on GitHub'] },
  ],
};

export const VIDEOS: SiteVideo[] = [DEMO_VIDEO];

/** Short silent clip of a Features example (public/media/clips/<id>.mp4), shown next to its guide. */
export const FEATURE_CLIPS = new Set(['filtering', 'editing', 'pinning', 'spanning', 'rtl', 'drag', 'infinite', 'a11y', 'formulas', 'find-notes', 'languages', 'grouping', 'pivot', 'ss-tree', 'ss-pivot', 'viewport', 'selection', 'fill', 'master', 'charts', 'ai-commands', 'ai-agent', 'exports', 'group-totals', 'views', 'tree', 'explain', 'compare']);
export const clipUrl = (id: string) => ({ src: `${base}media/clips/${id}.mp4`, poster: `${base}media/clips/${id}.jpg` });

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
