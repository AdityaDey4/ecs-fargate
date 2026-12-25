// The ALB target group calls this path. 200 = healthy, anything else = task gets replaced.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" });
}
