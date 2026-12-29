// The AI workflow diary (`docs/process/ai-workflow/`): one append-only file per month.

const DIARY_MONTH_RE = /^docs\/process\/ai-workflow\/\d{4}-\d{2}\.md$/;

/** Whether a repo-relative path is a month of the diary. */
export function isDiaryMonth(path: string): boolean {
  return DIARY_MONTH_RE.test(path);
}
