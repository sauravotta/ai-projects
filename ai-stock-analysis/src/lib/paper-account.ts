export const INITIAL_PAPER_BALANCE = 100_000;

export function isNewPaperAccount(cash: number, equity: number, positionCount: number): boolean {
  return Math.abs(cash - INITIAL_PAPER_BALANCE) <= 0.01 &&
    Math.abs(equity - INITIAL_PAPER_BALANCE) <= 0.01 && positionCount === 0;
}
