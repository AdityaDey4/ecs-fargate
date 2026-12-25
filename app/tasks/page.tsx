import TaskManager from "@/components/TaskManager";

export default function TasksPage() {
  return (
    <main>
      <h1>Task Manager v2</h1>
      <p className="muted">Board view with priorities and due dates</p>
      <TaskManager />
    </main>
  );
}
