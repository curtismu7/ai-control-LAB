import { DEFINITIONS, CHAPTER_BY_PROMPT } from './definitions.js';
import { mockChapter } from './mock.js';
import { realChapter, missingSettings } from './real.js';
export { DEFINITIONS };
export const CHAPTERS = DEFINITIONS;
export const REAL_SETTING_NAMES = [...new Set(DEFINITIONS.flatMap((chapter) => chapter.settings))];
export const chapterMetadata = (env = {}) => DEFINITIONS.map(({ id, title, sourceLab, goDeeper, realObject, blocked }) => ({ id, title, sourceLab, goDeeper, realObject, blocked, realMissing: missingSettings(id, env), realAvailable: missingSettings(id, env).length === 0 && !blocked }));
export function matchPrompt(prompt) {
  const normalized = String(prompt || '').trim().toLowerCase();
  const id = CHAPTER_BY_PROMPT.get(normalized) || DEFINITIONS.find((chapter) => normalized.startsWith(`${chapter.id} `))?.id;
  return id ? DEFINITIONS.find((chapter) => chapter.id === id) : null;
}
export { mockChapter, realChapter, missingSettings };
