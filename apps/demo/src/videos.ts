/**
 * Videos shown on the website. To add or replace one:
 *   1. Put the .mp4 (H.264 + AAC, "faststart") and a poster .jpg in apps/demo/public/media/
 *   2. Add an entry below. Chapters are optional; times are in seconds from the start.
 * Files in public/ are served from the site itself, so the Content-Security-Policy needs no change.
 * To host a large video elsewhere (a CDN), set VITE_COMMUNITY_VIDEO_URL / VITE_ENTERPRISE_VIDEO_URL and add that origin to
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

export const COMMUNITY_VIDEO: SiteVideo = {
  id: 'community',
  title: 'Aurum Grid Community',
  summary: 'The free, MIT-licensed grid in two minutes: speed, sorting, search, editing, getting started, migrating from AG Grid and accessibility.',
  src: safeHttpsUrl(env.VITE_COMMUNITY_VIDEO_URL) ?? `${base}media/aurum-grid-community.mp4`,
  poster: `${base}media/aurum-grid-community-poster.jpg`,
  duration: 116.5,
  recordedWith: '0.6',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Introduction', shows: ['Aurum Grid Community — a fast, accessible data grid, free and open source', 'MIT licence, on npm. No key, no watermark, free forever', 'React · Angular · Vue · web component · plain JavaScript'] },
    { start: 15.5, title: 'Speed, live data, sorting and search', shows: ['100,000 rows with smooth scrolling', 'Real-time updates with flashing cells', 'Click a header to sort', 'Search every column as you type'] },
    { start: 44.9, title: 'Editing', shows: ['Edit cells like a spreadsheet', 'Edit a whole row at once', 'Review changes before saving'] },
    { start: 72.4, title: 'Getting started', shows: ['npm install @aurum-grid/core', 'The same options in React, Angular, Vue and the web component'] },
    { start: 90.8, title: 'Migrating and accessibility', shows: ['npx @aurum-grid/migrate converts AG Grid code', 'Tested to WCAG 2.2 AA on every release'] },
    { start: 105.5, title: 'Wrap-up', shows: ['Free and open source, MIT licence: npm install @aurum-grid/core', 'Need more? Aurum Grid Enterprise, 30-day free trial, same code'] },
  ],
};

export const ENTERPRISE_VIDEO: SiteVideo = {
  id: 'enterprise',
  title: 'Aurum Grid Enterprise',
  summary: 'Enterprise in two minutes: a million rows on the server-side row model, grouping, charts, AI, bulk update, four-eyes approvals and the audit trail.',
  src: safeHttpsUrl(env.VITE_ENTERPRISE_VIDEO_URL) ?? `${base}media/aurum-grid-enterprise.mp4`,
  poster: `${base}media/aurum-grid-enterprise-poster.jpg`,
  duration: 120.8,
  recordedWith: '0.6',
  audio: 'music',
  chapters: [
    { start: 0, title: 'Introduction', shows: ['Aurum Grid Enterprise — everything in Community, plus what large teams need', 'Server-side rows, grouping and pivoting, Excel, bulk update, approvals, audit trail, charts, AI'] },
    { start: 11.2, title: 'One million rows, server-side', shows: ['One million rows, loaded on demand', 'Only the opened group is fetched', 'Sort a 100,000-row group on the server', 'Regroup by any column', 'Sankey chart of where the value sits'] },
    { start: 39.2, title: 'Grouping, charts and AI', shows: ['Group and total in one click', 'Select rows, right-click, chart', 'Type a sentence, get a chart'] },
    { start: 73.0, title: 'Governance', shows: ['Bulk update of many rows at once', 'Four-eyes approval turns bulk changes into drafts', 'Sensitive data masked by role', 'Tamper-evident audit trail'] },
    { start: 96.9, title: 'Trial and pricing', shows: ['30-day free trial: npm install @aurum-grid/enterprise, then registerEnterprise()', '$200 per developer per year; licence key by email'] },
    { start: 109.4, title: 'Wrap-up', shows: ['Start your 30-day free trial: npm install @aurum-grid/enterprise', '$200 per developer per year'] },
  ],
};

export const VIDEOS: SiteVideo[] = [COMMUNITY_VIDEO, ENTERPRISE_VIDEO];

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
