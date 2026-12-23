const format = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Warsaw",
  dateStyle: "short",
  timeStyle: "medium",
});

/** Czas lokalny w Polsce, `RRRR-MM-DDTgg:mm:ss`. */
export const warsawLocal = (date: Date) =>
  format.format(date).replace(" ", "T");

export const warsawDay = (date: Date) => warsawLocal(date).slice(0, 10);

/** Zamienia czas lokalny w Polsce (`RRRR-MM-DDTgg:mm`) na chwilę w czasie. */
export function fromWarsaw(local: string): Date {
  const utc = new Date(`${local.length === 16 ? `${local}:00` : local}Z`);
  if (Number.isNaN(utc.getTime())) throw new Error(`Zła data: ${local}`);
  let result = utc;
  for (let i = 0; i < 2; i++) {
    const shown = new Date(`${warsawLocal(result)}Z`);
    result = new Date(result.getTime() + utc.getTime() - shown.getTime());
  }
  return result;
}
