// Bahasa Melayu rows for the homepage calendar section (W27 P2-f). A pure mapping: every decision (register, enquire, full or
// closed; confirmed fee; venue; link) comes from the shared session policy passed in as `view` (describeSession in
// lib/session-display.ts, unchanged). Only its fixed English labels are replaced, by state; recorded data is never rewritten.
export function malaySessionLabels(view, text) {
  const [short, full] = text.actions[view.state];
  return {
    venueText: view.venueConfirmed ? view.venueText : text.venuePending,
    feeShort: view.feeAmount ?? text.feePending,
    feeUnit: text.feeUnit,
    actionText: short,
    actionLabel: full,
  };
}

/** "2 Days" from the catalogue as "2 hari"; null stays null. */
export const malayDuration = (duration, days) => (duration ? `${parseInt(duration, 10)} ${days}` : null);
