export type OnboardingStatus = "new" | "in_progress" | "completed" | "skipped" | "legacy";
export type OnboardingStep = "connect" | "editor" | "assistant" | "preview" | "publish" | "library";
export interface OnboardingState { status: OnboardingStatus; step: OnboardingStep }
export const NEW_ONBOARDING: OnboardingState = {status:"new",step:"connect"};
const statuses = ["new","in_progress","completed","skipped","legacy"];
const steps = ["connect","editor","assistant","preview","publish","library"];
export function onboardingSteps(canCorrect: boolean): OnboardingStep[] {
  return ["connect","editor",...(canCorrect ? ["assistant" as const] : []),"preview","publish","library"];
}
export function stepIndex(step: OnboardingStep, canCorrect: boolean): number {
  return Math.max(0,onboardingSteps(canCorrect).indexOf(step === "assistant" && !canCorrect ? "preview" : step));
}
export function terminal(state: OnboardingState): boolean {
  return ["completed","skipped","legacy"].includes(state.status);
}
export function parseOnboarding(raw: string | null): OnboardingState {
  // The old application stored one "done" marker for both completion and skip.
  if (raw === "done") return {status:"legacy",step:"connect"};
  try {
    const value = JSON.parse(raw || "null");
    if (value && statuses.includes(value.status) && steps.includes(value.step) &&
        (value.status !== "completed" || value.step === "library"))
      return {status:value.status,step:value.step};
  } catch { /* malformed legacy data */ }
  return {...NEW_ONBOARDING};
}
export function reconcileOnboarding(remote: OnboardingState, local: OnboardingState): OnboardingState | null {
  if (remote.status === "completed") return null;
  if (local.status === "completed") return local;
  if (terminal(remote)) return null;
  if (terminal(local) || (remote.status === "new" && local.status === "in_progress")) return local;
  return null;
}
