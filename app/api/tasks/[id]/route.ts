import { prisma } from "@/lib/prisma";
import { isPriority, isStatus, parseDueDate, parseId, type Priority, type Status } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return Response.json({ error: "invalid id" }, { status: 400 });

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(task);
}

export async function PATCH(req: Request, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return Response.json({ error: "invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!body) return Response.json({ error: "invalid body" }, { status: 400 });

  const data: { title?: string; description?: string | null; status?: Status; priority?: Priority; dueDate?: Date | null } = {};
  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return Response.json({ error: "title must be a non-empty string" }, { status: 400 });
    }
    data.title = body.title.trim();
  }
  if (body.description !== undefined) data.description = body.description === null ? null : String(body.description);
  if (body.status !== undefined) {
    if (!isStatus(body.status)) return Response.json({ error: "invalid status" }, { status: 400 });
    data.status = body.status;
  }

  if (body.priority !== undefined) {
    if (!isPriority(body.priority)) return Response.json({ error: "invalid priority" }, { status: 400 });
    data.priority = body.priority;
  }
  if (body.dueDate !== undefined) {
    const dueDate = parseDueDate(body.dueDate);
    if (dueDate === undefined) return Response.json({ error: "invalid dueDate" }, { status: 400 });
    data.dueDate = dueDate;
  }

  try {
    const task = await prisma.task.update({ where: { id }, data });
    return Response.json(task);
  } catch {
    return Response.json({ error: "not found" }, { status: 404 });
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return Response.json({ error: "invalid id" }, { status: 400 });

  try {
    await prisma.task.delete({ where: { id } });
    return new Response(null, { status: 204 });
  } catch {
    return Response.json({ error: "not found" }, { status: 404 });
  }
}
