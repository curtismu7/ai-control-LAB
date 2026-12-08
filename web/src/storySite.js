// Browser-owned presentation copy: the production Web build never imports server source.
export const STORY_SITE = {
  story: {
    header: 'AI Control: one PingAir day',
    lead: 'One personal assistant. Fourteen clear boundaries across one travel day.',
  },
};

// The pinned Story host calls its opening view "site". That is a host view name,
// not a landing page retained by this Console-only lab.
export function ConsoleStoryApi({ view, setView, onAsk, story, busy }) {
  return {
    view,
    setView: (next) => setView(next === 'details' ? 'details' : 'console'),
    sendPrompt: onAsk,
    answerHold: story?.answerHold,
    runHops: story?.runHops,
    busy,
    held: story?.held,
    mode: story?.mode,
    modeKnown: story?.modeKnown,
    open: () => {},
  };
}
