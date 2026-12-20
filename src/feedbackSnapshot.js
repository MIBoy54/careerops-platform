// Only aggregate totals may cross the PROD-to-DEMO boundary.
export const FEEDBACK_COUNTS = ['received','updated','verified','rejected','screening','assessment','interviews','unmatched','pending'];
export function protectFeedback(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) || !Number.isFinite(Date.parse(value.capturedAt))) return null;
  const counts = {};
  for (const key of FEEDBACK_COUNTS) {
    if (value.counts?.[key] == null) return null;
    const n = Number(value.counts[key]);
    if (!Number.isSafeInteger(n) || n < 0) return null;
    counts[key] = n;
  }
  return {day:value.day, capturedAt:value.capturedAt, counts};
}
export async function captureFeedback(pool, now = new Date()) {
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Chicago'}).format(now);
  const clauses = [
    'day_ct = ?',
    "day_ct = ? AND result = 'Updated'",
    "day_ct = ? AND result = 'Verified'",
    "day_ct = ? AND kind = 'Rejected'",
    "day_ct = ? AND kind = 'AI / Automated Screening'",
    "day_ct = ? AND kind = 'Technical Assessment'",
    "day_ct = ? AND kind LIKE '% Interview'",
    "day_ct = ? AND result = 'Unmatched Records'",
    "filed_at IS NULL OR result NOT IN ('Verified','Updated')"
  ];
  const sql = 'SELECT ' + clauses.map((condition,i) => `COALESCE(SUM(${condition}),0) AS ${FEEDBACK_COUNTS[i]}`).join(', ') + ' FROM employer_feedback';
  const [[counts]] = await pool.execute(sql, Array(8).fill(day));
  return protectFeedback({day, capturedAt:now.toISOString(), counts});
}
