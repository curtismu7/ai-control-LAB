// Browser-owned Story data and view adapter. The production Web build never imports server source.
export const STORY_SITE = {
  story: {
    header: 'AI Control: one PingAir day',
    lead: 'One personal assistant. Fourteen clear boundaries across one travel day.',
  },
};

// Published ConsoleViews deliberately leaves Story outside its two destinations. The pinned
// Story host calls Console "site"; Details keeps its existing walking-surface name.
export function ConsoleStoryApi({ view, setView, onAsk, story, busy }) {
  return {
    view,
    setView: (next) => setView(next === 'details' ? 'details' : 'console'),
    sendPrompt: onAsk,
    answerHold: (approve) => story?.answerHold?.(approve),
    runHops: story?.runHops,
    busy,
    held: story?.held,
    mode: story?.mode,
    modeKnown: story?.modeKnown,
    open: () => {},
  };
}
