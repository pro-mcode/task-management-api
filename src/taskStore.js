import { randomUUID } from "node:crypto";

export const PROCESSING_STATUSES = new Set(["pending", "running", "completed", "failed"]);
export const PRIORITIES = new Set(["low", "medium", "high"]);

export class TaskStore {
  constructor({ now = () => new Date() } = {}) {
    this.tasks = new Map();
    this.now = now;
  }

  createTask(input) {
    const timestamp = this.timestamp();
    const task = {
      id: randomUUID(),
      title: input.title,
      description: input.description ?? "",
      priority: input.priority ?? "medium",
      dueDate: input.dueDate ?? null,
      done: false,
      processingStatus: "pending",
      processingError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      processedAt: null
    };

    // Tasks begin as pending because async processing is scheduled after creation.
    this.tasks.set(task.id, task);
    return this.clone(task);
  }

  listTasks(filters = {}) {
    const tasks = Array.from(this.tasks.values()).filter((task) => {
      if (filters.processingStatus && task.processingStatus !== filters.processingStatus) {
        return false;
      }

      if (typeof filters.done === "boolean" && task.done !== filters.done) {
        return false;
      }

      return true;
    });

    return tasks.map((task) => this.clone(task));
  }

  getTask(id) {
    const task = this.tasks.get(id);
    return task ? this.clone(task) : null;
  }

  updateTask(id, updates) {
    const task = this.tasks.get(id);
    if (!task) {
      return null;
    }

    // Only user-editable fields are patched; processing fields are controlled by the queue.
    const allowedFields = ["title", "description", "priority", "dueDate", "done"];
    for (const field of allowedFields) {
      if (Object.hasOwn(updates, field)) {
        task[field] = updates[field];
      }
    }

    task.updatedAt = this.timestamp();
    return this.clone(task);
  }

  setProcessingStatus(id, processingStatus, metadata = {}) {
    if (!PROCESSING_STATUSES.has(processingStatus)) {
      throw new Error(`Unsupported processing status: ${processingStatus}`);
    }

    const task = this.tasks.get(id);
    if (!task) {
      return null;
    }

    task.processingStatus = processingStatus;
    task.processingError = metadata.processingError ?? null;
    // Capture a finish timestamp only for terminal processing states.
    task.processedAt = processingStatus === "completed" || processingStatus === "failed"
      ? this.timestamp()
      : task.processedAt;
    task.updatedAt = this.timestamp();
    return this.clone(task);
  }

  deleteTask(id) {
    return this.tasks.delete(id);
  }

  timestamp() {
    return this.now().toISOString();
  }

  clone(task) {
    // Return copies so callers cannot mutate the store without going through store methods.
    return { ...task };
  }
}
