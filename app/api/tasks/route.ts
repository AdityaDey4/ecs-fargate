import { prisma } from "@/lib/prisma";
import { isPriority, isStatus, parseDueDate } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const tasks = await prisma.task.findMany({ orderBy: { createdAt: "desc" } });
  return Response.json(tasks);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title) return Response.json({ error: "title is required" }, { status: 400 });
  if (body.status !== undefined && !isStatus(body.status)) {
    return Response.json({ error: "invalid status" }, { status: 400 });
  }

  if (body.priority !== undefined && !isPriority(body.priority)) {
    return Response.json({ error: "invalid priority" }, { status: 400 });
  }
  const dueDate = parseDueDate(body.dueDate ?? null);
  if (dueDate === undefined) return Response.json({ error: "invalid dueDate" }, { status: 400 });

  const task = await prisma.task.create({
    data: {
      title,
      description: typeof body.description === "string" ? body.description : null,
      status: body.status,
      priority: body.priority,
      dueDate,
    },
  });
  return Response.json(task, { status: 201 });
}
