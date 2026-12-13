import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db";
import { clients } from "../db/schema";

export function birthdayDates(now: Date, days: number) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const firstDay = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: days }, (_, offset) => {
    const date = new Date(firstDay);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
}

export async function listClientBirthdays(dates: string[]) {
  const db = await getDb();
  const monthDay = sql<string>`substring(${clients.birthDate} from 6 for 5)`;
  const rows = await db
    .select({ id: clients.id, name: clients.name, monthDay })
    .from(clients)
    .where(and(eq(clients.active, true), inArray(monthDay, dates.map((date) => date.slice(5)))))
    .orderBy(asc(clients.name));

  return dates.flatMap((date) => rows
    .filter((client) => client.monthDay === date.slice(5))
    .map(({ id, name }) => ({ id, name, date })));
}
