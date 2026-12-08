import { DEFINITIONS } from './definitions.js';
export { STORY_SITE } from '../../../web/src/storySite.js';

export const CHAPTER_PROMPTS = Object.fromEntries(DEFINITIONS.map((chapter) => [chapter.id, chapter.prompt.text]));
export const PROMPTS = DEFINITIONS.map((chapter) => ({
  id: chapter.id,
  text: chapter.prompt.text,
  title: chapter.title,
  outcome: ['c5', 'c6', 'c7', 'c8', 'c13'].includes(chapter.id) ? 'narrowed'
    : ['c2', 'c4', 'c9', 'c10'].includes(chapter.id) ? 'refused' : 'allowed',
}));
const groups = [
  ['Tool & policy', ['c1', 'c2']],
  ['Identity & intent', ['c3', 'c4', 'c5']],
  ['Model protection', ['c6', 'c7', 'c8', 'c9', 'c10', 'c11']],
  ['Agent deployment & approval', ['c12', 'c13', 'c14']],
];
export const PROMPT_GROUPS = groups.map(([label, ids]) => ({
  label,
  items: ids.map((id) => ({ ...PROMPTS.find((prompt) => prompt.id === id), category: label })),
}));
