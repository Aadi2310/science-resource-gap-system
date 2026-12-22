/** ISO calendar dates sort lexically, so this compares dates without timezone conversion. */
export function isEarlierAssessmentDate(proposedDate: string, latestDate: string): boolean {
  return proposedDate < latestDate;
}
