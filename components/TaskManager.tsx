"use client";

import { useCallback, useEffect, useState } from "react";
import { PRIORITIES, STATUSES, type Priority, type Status } from "@/lib/validation";

type Task = {
  id: number;
  title: string;
  description: string | null;
  status: Status;
  priority: Priority;
  dueDate: string | null;
};

const LABELS: Record<Status, string> = { TODO: "To do", IN_PROGRESS: "In progress", COMPLETED: "Completed" };
const COLORS: Record<Priority, string> = { LOW: "#64748b", MEDIUM: "#f59e0b", HIGH: "#ef4444" };
const RANK: Record<Priority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const EMPTY = { title: "", description: "", priority: "MEDIUM" as Priority, dueDate: "" };

const day = (iso: string) => iso.slice(0, 10);
const isOverdue = (t: Task) =>
  !!t.dueDate && t.status !== "COMPLETED" && day(t.dueDate) < new Date().toLocaleDateString("en-CA");

export default function TaskManager() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState<Priority | "ALL">("ALL");
  const [sort, setSort] = useState<"newest" | "priority" | "due">("newest");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/tasks");
    if (!res.ok) return setError("Failed to load tasks (is the database running?)");
    setError("");
    setTasks(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(url: string, method: string, body?: object) {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? "Request failed");
      return false;
    }
    await load();
    return true;
  }

  function reset() {
    setForm(EMPTY);
    setEditing(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const ok = await send(editing ? `/api/tasks/${editing}` : "/api/tasks", editing ? "PATCH" : "POST", form);
    if (ok) reset();
  }

  function startEdit(t: Task) {
    setEditing(t.id);
    setForm({
      title: t.title,
      description: t.description ?? "",
      priority: t.priority,
      dueDate: t.dueDate ? day(t.dueDate) : "",
    });
  }

  const q = search.toLowerCase();
  const visible = tasks
    .filter((t) => priority === "ALL" || t.priority === priority)
    .filter((t) => `${t.title} ${t.description ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => {
      if (sort === "priority") return RANK[a.priority] - RANK[b.priority];
      if (sort === "due") return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
      return 0; // the API already returns newest first
    });

  const done = tasks.filter((t) => t.status === "COMPLETED").length;
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{tasks.length}</b>Total</div>
        <div className="stat"><b>{tasks.filter((t) => t.status === "IN_PROGRESS").length}</b>In progress</div>
        <div className="stat"><b>{tasks.filter(isOverdue).length}</b>Overdue</div>
        <div className="stat"><b>{percent}%</b>Completed</div>
      </div>
      <div className="progress"><div style={{ width: `${percent}%` }} /></div>

      <form className="form" onSubmit={save}>
        <input placeholder="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <select aria-label="Priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <input aria-label="Due date" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="primary" type="submit">{editing ? "Update" : "Add task"}</button>
          {editing && <button type="button" onClick={reset}>Cancel</button>}
        </div>
      </form>

      <div className="toolbar">
        <input placeholder="Search tasks..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority | "ALL")}>
          <option value="ALL">All priorities</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="newest">Newest first</option>
          <option value="priority">By priority</option>
          <option value="due">By due date</option>
        </select>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="board">
        {STATUSES.map((status, i) => {
          const column = visible.filter((t) => t.status === status);
          return (
            <section className="column" key={status}>
              <h2><span>{LABELS[status]}</span><span>{column.length}</span></h2>
              {column.map((t) => (
                <article className="card" key={t.id} style={{ borderLeftColor: COLORS[t.priority] }}>
                  <strong>{t.title}</strong>
                  {t.description && <p>{t.description}</p>}
                  <div style={{ marginTop: 6 }}>
                    <span className="badge">{t.priority}</span>
                    {t.dueDate && (
                      <span className={isOverdue(t) ? "badge overdue" : "badge"}>
                        {isOverdue(t) ? "Overdue " : "Due "}{day(t.dueDate)}
                      </span>
                    )}
                  </div>
                  <div className="actions">
                    {i > 0 && (
                      <button title="Move left" onClick={() => send(`/api/tasks/${t.id}`, "PATCH", { status: STATUSES[i - 1] })}>←</button>
                    )}
                    {i < STATUSES.length - 1 && (
                      <button title="Move right" onClick={() => send(`/api/tasks/${t.id}`, "PATCH", { status: STATUSES[i + 1] })}>→</button>
                    )}
                    <button onClick={() => startEdit(t)}>Edit</button>
                    <button
                      className="danger"
                      onClick={() => confirm(`Delete "${t.title}"?`) && send(`/api/tasks/${t.id}`, "DELETE")}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
              {column.length === 0 && <p className="muted">Nothing here.</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}
