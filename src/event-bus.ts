import { WizlitProblemDetail } from './types';

const EVENT_NAME = 'wizlit:problem-error';

export const wizlitErrorBus = {
  emit(problem: WizlitProblemDetail): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent<WizlitProblemDetail>(EVENT_NAME, { detail: problem }));
  },

  subscribe(handler: (problem: WizlitProblemDetail) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const listener = (e: Event) => handler((e as CustomEvent<WizlitProblemDetail>).detail);
    window.addEventListener(EVENT_NAME, listener);
    return () => window.removeEventListener(EVENT_NAME, listener);
  }
};
