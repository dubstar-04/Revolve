import THREAD_DATA from "../data/thread-dimensions.json" with { type: "json" };

export const THREAD_STANDARDS = THREAD_DATA.standards;
const threadSizes = (standard) => THREAD_STANDARDS[standard]?.sizes ?? {};
const threadPitches = ({ threadStandard, threadSize }) => threadSizes(threadStandard)[threadSize]?.pitches ?? {};
const threadRecord = (operation) => threadPitches(operation)[operation.thread];
const sizeDiameter = ({ pitches }) => Math.max(...Object.values(pitches)
  .flatMap(({ fits }) => Object.values(fits).map(({ major_mm: [, max] }) => max)));
const choiceOf = (choices, value) => (choices.some(([choice]) => choice === value) ? value : choices[0]?.[0] ?? "");

export const threadSizeChoices = ({ threadStandard }) => Object.keys(threadSizes(threadStandard))
  .map((size) => [size, size]);
export const threadPitchChoices = (operation) => Object.entries(threadPitches(operation))
  .map(([name, { pitch_mm: pitch, tpi }]) => [name, tpi ? `${tpi} TPI` : `${pitch} mm`]);
export const threadFitChoices = (operation) => Object.keys(threadRecord(operation)?.fits ?? {})
  .map((fit) => [fit, `${THREAD_STANDARDS[operation.threadStandard].fits[fit]} (${fit})`]);

// Cascade a thread selection change and derive pitch plus root/crest radii from the fit's midpoints.
export function selectThread(operation, changes) {
  const next = { ...operation, ...changes };
  if (next.threadStandard === "custom") return { ...changes, threadSize: "", thread: "", threadFit: "" };
  if ("threadStandard" in changes) {
    const diameter = 2 * (operation.area?.outer ?? 0);
    const sizes = Object.entries(threadSizes(next.threadStandard));
    [next.threadSize] = sizes.reduce((best, entry) => (
      Math.abs(sizeDiameter(entry[1]) - diameter) < Math.abs(sizeDiameter(best[1]) - diameter) ? entry : best));
  }
  next.thread = choiceOf(threadPitchChoices(next), next.thread);
  const fits = threadFitChoices(next);
  next.threadFit = fits.some(([fit]) => fit === next.threadFit)
    ? next.threadFit : choiceOf(fits, THREAD_STANDARDS[next.threadStandard].default_fit);
  const { pitch_mm: pitch, fits: { [next.threadFit]: fit } } = threadRecord(next);
  const middle = ([min, max]) => Number(((min + max) / 4).toFixed(6));
  return {
    threadStandard: next.threadStandard, threadSize: next.threadSize, thread: next.thread, threadFit: next.threadFit,
    pitch, area: { ...operation.area, inner: middle(fit.minor_mm), outer: middle(fit.major_mm) },
  };
}
