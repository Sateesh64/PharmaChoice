/** Adds amounts such as "277.50" in whole paise, because decimals such as 0.1 + 0.2 are not exact in JavaScript. */
export function sumMoney(amounts: string[]): string {
  const paise = amounts.reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0);
  return (paise / 100).toFixed(2);
}
