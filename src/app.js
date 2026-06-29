import http from "node:http";
import { AsyncTaskQueue } from "./asyncTaskQueue.js";
import { HttpError, isHttpError } from "./errors.js";
import { TaskStore } from "./taskStore.js";
import { validateCreateTask, validateListFilters, validateUpdateTask } from "./validation.js";

const MAX_BODY_BYTES = 1_000_000;

export function createApp({
  store = new TaskStore(),
  processingDelayMs = 75,
  queue = null
} = {}) {
  // The HTTP server accepts work quickly; this queue owns the slower async processing.
  const taskQueue = queue ?? new AsyncTaskQueue({
    worker: createTaskWorker(store, { processingDelayMs }),
    onFailure: async (job, error) => {
      store.setProcessingStatus(job.taskId, "failed", {
        processingError: error.message
      });
    }
  });

  const server = http.createServer(async (req, res) => {
    try {
      // Keep request handling centralized so every route shares the same error format.
      await handleRequest(req, res, { store, queue: taskQueue });
    } catch (error) {
      sendError(res, error);
    }
  });

  server.locals = { store, queue: taskQueue };
  return server;
}

export function createTaskWorker(store, { processingDelayMs = 75 } = {}) {
  return async (job) => {
    // A queued job moves the visible task state from pending to running to completed.
    const task = store.setProcessingStatus(job.taskId, "running");
    if (!task) {
      return;
    }

    await delay(processingDelayMs);
    store.setProcessingStatus(job.taskId, "completed");
  };
}

async function handleRequest(req, res, context) {
  const url = new URL(req.url, "http://localhost");
  const segments = url.pathname.split("/").filter(Boolean);

  // Browsers may send preflight requests when this API is called from a frontend.
  if (req.method === "OPTIONS") {
    sendEmpty(res, 204);
    return;
  }

  if (req.method === "GET" && url.pathname === "/health") {
    sendJson(res, 200, {
      status: "ok",
      queueSize: context.queue.size()
    });
    return;
  }

  if (segments[0] !== "tasks") {
    throw new HttpError(404, "Route not found.", "NOT_FOUND");
  }

  if (segments.length === 1) {
    await handleTaskCollection(req, res, url, context);
    return;
  }

  if (segments.length === 2) {
    await handleTaskResource(req, res, segments[1], context);
    return;
  }

  throw new HttpError(404, "Route not found.", "NOT_FOUND");
}

async function handleTaskCollection(req, res, url, { store, queue }) {
  if (req.method === "GET") {
    const filters = validateListFilters(url.searchParams);
    const tasks = store.listTasks(filters);
    sendJson(res, 200, { count: tasks.length, tasks });
    return;
  }

  if (req.method === "POST") {
    const body = await readJson(req);
    const input = validateCreateTask(body);
    const task = store.createTask(input);
    // Return 202 immediately, then let the worker complete processing in the background.
    queue.enqueue({ taskId: task.id });

    sendJson(res, 202, { task }, {
      Location: `/tasks/${task.id}`
    });
    return;
  }

  throw new HttpError(405, "Method not allowed.", "METHOD_NOT_ALLOWED");
}

async function handleTaskResource(req, res, taskId, { store }) {
  if (req.method === "GET") {
    const task = store.getTask(taskId);
    if (!task) {
      throw new HttpError(404, "Task not found.", "NOT_FOUND");
    }

    sendJson(res, 200, { task });
    return;
  }

  if (req.method === "PATCH") {
    const body = await readJson(req);
    const updates = validateUpdateTask(body);
    const task = store.updateTask(taskId, updates);
    if (!task) {
      throw new HttpError(404, "Task not found.", "NOT_FOUND");
    }

    sendJson(res, 200, { task });
    return;
  }

  if (req.method === "DELETE") {
    const deleted = store.deleteTask(taskId);
    if (!deleted) {
      throw new HttpError(404, "Task not found.", "NOT_FOUND");
    }

    sendEmpty(res, 204);
    return;
  }

  throw new HttpError(405, "Method not allowed.", "METHOD_NOT_ALLOWED");
}

async function readJson(req) {
  const chunks = [];
  let bytes = 0;

  // Stream the body so large requests can be rejected before fully buffering them.
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      throw new HttpError(413, "Request body is too large.", "BODY_TOO_LARGE");
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(rawBody);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.", "INVALID_JSON");
  }
}

function sendJson(res, statusCode, payload, headers = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...headers
  });
  res.end(body);
}

function sendEmpty(res, statusCode) {
  res.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end();
}

function sendError(res, error) {
  if (isHttpError(error)) {
    // Expected client errors keep their route-specific status code and machine-readable code.
    sendJson(res, error.statusCode, {
      error: {
        code: error.code,
        message: error.message
      }
    });
    return;
  }

  sendJson(res, 500, {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred."
    }
  });
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
