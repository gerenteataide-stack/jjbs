import { and, asc, desc, eq, gte, notInArray } from "drizzle-orm";
import { getDb } from "../../../../db";
import { appointmentServices, appointments, clients, serviceCategories, services } from "../../../../db/schema";
import { requirePermission } from "../../../../lib/admin";
import { birthdayDates, listClientBirthdays } from "../../../../lib/client-birthdays";
import { permissionsForRole } from "../../../../lib/permissions";

const cancelledStatuses = ["cancelled", "cancelled_by_client", "cancelled_by_salon"];
const excludedAgendaStatuses = [...cancelledStatuses, "rescheduled"];

export async function GET(request: Request) {
  try {
    const admin = await requirePermission(request, "dashboard");
    if (!admin) return Response.json({ message: "Acesso restrito ao painel administrativo." }, { status: 403, headers: { "Cache-Control": "no-store" } });

    const db = await getDb();
    const dates = birthdayDates(new Date(), 7);
    const today = dates[0];
    const [agenda, clientRows, serviceRows, categoryRows, birthdays] = await Promise.all([
      db.select({
        id: appointments.id,
        professionalId: appointments.professionalId,
        serviceId: appointmentServices.serviceId,
        appointmentDate: appointments.appointmentDate,
        startTime: appointments.startTime,
        endTime: appointments.endTime,
        status: appointments.status,
        totalEstimatedCents: appointments.totalEstimatedCents,
        hairSize: appointments.hairSize,
        clientName: clients.name,
        clientPhone: clients.phone,
        serviceName: services.name,
      }).from(appointments)
        .innerJoin(clients, eq(clients.id, appointments.clientId))
        .leftJoin(appointmentServices, eq(appointmentServices.appointmentId, appointments.id))
        .leftJoin(services, eq(services.id, appointmentServices.serviceId))
        .where(and(
          gte(appointments.appointmentDate, today),
          notInArray(appointments.status, excludedAgendaStatuses),
        ))
        .orderBy(asc(appointments.appointmentDate), asc(appointments.startTime))
        .limit(80),
      db.select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, createdAt: clients.createdAt })
        .from(clients).where(eq(clients.active, true)).orderBy(desc(clients.createdAt)).limit(100),
      db.select({
        id: services.id,
        categoryId: services.categoryId,
        categoryName: serviceCategories.name,
        name: services.name,
        description: services.description,
        durationMinutes: services.durationMinutes,
        priceType: services.priceType,
        priceCents: services.priceCents,
        sizePrices: services.sizePrices,
        active: services.active,
      }).from(services)
        .leftJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
        .orderBy(asc(serviceCategories.displayOrder), asc(services.name)),
      db.select({ id: serviceCategories.id, name: serviceCategories.name, active: serviceCategories.active })
        .from(serviceCategories).where(eq(serviceCategories.active, true)).orderBy(asc(serviceCategories.displayOrder)),
      admin.role === "manager" ? listClientBirthdays(dates) : Promise.resolve([]),
    ]);

    const activeAgenda = agenda.filter((item) => !cancelledStatuses.includes(item.status) && item.status !== "rescheduled");
    const todayAgenda = activeAgenda.filter((item) => item.appointmentDate === today);
    const pending = activeAgenda.filter((item) => item.status === "pending_confirmation");
    const estimatedCents = todayAgenda.reduce((total, item) => total + (item.totalEstimatedCents ?? 0), 0);
    const permissions = permissionsForRole(admin.role);

    return Response.json({
      admin: { id: admin.id, name: admin.name, role: admin.role, permissions },
      today,
      birthdays,
      stats: { todayCount: todayAgenda.length, pendingCount: pending.length, clientsCount: clientRows.length, estimatedCents: permissions.includes("finance") ? estimatedCents : 0 },
      appointments: agenda,
      clients: clientRows,
      services: serviceRows,
      categories: categoryRows,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ message: "Não foi possível carregar o painel administrativo." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
