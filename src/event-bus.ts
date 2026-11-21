import { WizlitErrorListener, WizlitProblemDetail } from './types';

export const WIZLIT_PROBLEM_EVENT = 'wizlit:problem-error';

const DEDUP_WINDOW_MS = 2000;
const recentEmissionMap = new Map<string, number>();

function buildDedupKey(problem: WizlitProblemDetail): string {
  // traceId는 요청마다 달라지므로 제외하고 (status, code, detail) 기준으로 중복 폭탄을 억제
  return `${problem.status}|${problem.code || ''}|${problem.detail || ''}`;
}

export const wizlitErrorBus = {
  emit(problem: WizlitProblemDetail): void {
    if (typeof window === 'undefined' || !problem) return;

    const now = Date.now();
    const dedupKey = buildDedupKey(problem);
    const lastTime = recentEmissionMap.get(dedupKey);
    if (lastTime !== undefined && now - lastTime < DEDUP_WINDOW_MS) {
      return;
    }

    recentEmissionMap.set(dedupKey, now);
    if (recentEmissionMap.size > 50) {
      for (const [k, t] of recentEmissionMap.entries()) {
        if (now - t > DEDUP_WINDOW_MS * 2) {
          recentEmissionMap.delete(k);
        }
      }
    }

    window.dispatchEvent(new CustomEvent<WizlitProblemDetail>(WIZLIT_PROBLEM_EVENT, { detail: problem }));
  },

  subscribe(handler: WizlitErrorListener): () => void {
    if (typeof window === 'undefined' || typeof handler !== 'function') return () => {};
    const listener = (e: Event) => {
      const customEvent = e as CustomEvent<WizlitProblemDetail>;
      if (customEvent?.detail) {
        handler(customEvent.detail);
      }
    };
    window.addEventListener(WIZLIT_PROBLEM_EVENT, listener);
    return () => window.removeEventListener(WIZLIT_PROBLEM_EVENT, listener);
  },

  clearRecent(): void {
    recentEmissionMap.clear();
  },
};
