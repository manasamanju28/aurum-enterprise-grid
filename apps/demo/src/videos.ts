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

export const LAUNCH_VIDEO: SiteVideo = {
  id: 'open-source',
  title: 'Aurum Grid is now open source',
  summary: 'In 40 seconds: every Aurum Grid feature is now free under the MIT licence. Grouping, pivot tables, charts and live data, shown in the real product, for React, Angular, Vue and plain JavaScript.',
  src: safeHttpsUrl(env.VITE_PROMO_VIDEO_URL) ?? `${base}media/aurum-grid-open-source.mp4`,
  poster: `${base}media/aurum-grid-open-source-poster.jpg`,
  duration: 39,
  recordedWith: '0.9',
  audio: 'speech',
  chapters: [
    { start: 0, title: 'Free?', shows: ['What if every enterprise data grid feature was free?'] },
    { start: 3.55, title: 'Now open source', shows: ['Aurum Grid is now fully open source', 'MIT licence · no licence key · no trial · no watermark'] },
    { start: 11.47, title: 'Group and total', shows: ['Group and total your data in one drag'] },
    { start: 14.32, title: 'Pivot tables', shows: ['Turn it into a pivot table in a click'] },
    { start: 17.17, title: 'Charts', shows: ['Chart any rows you select'] },
    { start: 19.35, title: 'Live data', shows: ['Stream live prices across 50,000 rows'] },
    { start: 22.94, title: 'Your framework', shows: ['React, Angular, Vue or plain JavaScript'] },
    { start: 27.22, title: 'Install', shows: ['One command: npm install aurum-grid'] },
    { start: 30.77, title: 'Your turn', shows: ['What would you build with it? Tell us in the comments', 'Star it on GitHub so other developers can find it'] },
  ],
};

export const VIDEOS: SiteVideo[] = [LAUNCH_VIDEO];

/** Short silent clip of a Features example (public/media/clips/<id>.mp4), shown next to its guide. */
export const FEATURE_CLIPS = new Set(['filtering', 'editing', 'pinning', 'spanning', 'rtl', 'drag', 'infinite', 'a11y', 'formulas', 'find-notes', 'languages', 'grouping', 'pivot', 'ss-tree', 'ss-pivot', 'viewport', 'selection', 'fill', 'master', 'charts', 'ai-commands', 'ai-agent', 'exports', 'group-totals', 'views', 'tree', 'explain', 'compare']);
export const clipUrl = (id: string) => ({ src: `${base}media/clips/${id}.mp4`, poster: `${base}media/clips/${id}.jpg` });

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
