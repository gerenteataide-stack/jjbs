import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { notifications, users } from "../../../../db/schema";
import { birthdayDates, listClientBirthdays } from "../../../../lib/client-birthdays";
import { sendPushToUsersDetailed } from "../../../../lib/firebase-push";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }

  const now = new Date();
  const dates = birthdayDates(now, 1);
  const birthdays = await listClientBirthdays(dates);
  if (!birthdays.length) return Response.json({ reminders: 0 });

  const db = await getDb();
  const managers = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.role, "manager"), eq(users.status, "active")));
  if (!managers.length) return Response.json({ reminders: 0 });

  const title = "Aniversariantes de hoje";
  const count = birthdays.length;
  const body = count === 1
    ? "Uma cliente faz aniversário hoje. Confira no painel."
    : `${count} clientes fazem aniversário hoje. Confira no painel.`;
  const created = await db.insert(notifications).values(managers.map(({ id }) => ({
    id: `client-birthdays:${dates[0]}:${id}`,
    userId: id,
    title,
    message: body,
    type: "birthday",
    channel: "in_app",
    status: "sent",
    sentAt: now,
  }))).onConflictDoNothing({ target: notifications.id }).returning({ userId: notifications.userId });

  const recipients = created.flatMap(({ userId }) => userId ? [userId] : []);
  if (recipients.length) {
    try {
      const result = await sendPushToUsersDetailed(recipients, { title, body, url: "/admin#aniversariantes" });
      if (result.reason || result.failedCodes.length) {
        console.warn("[client birthdays] push incomplete", { reason: result.reason, failedCodes: result.failedCodes });
      }
    } catch {
      console.error("[client birthdays] push delivery failed");
    }
  }

  return Response.json({ reminders: recipients.length });
}
