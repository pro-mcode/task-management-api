import assert from "node:assert/strict";
import test from "node:test";
import { AsyncTaskQueue } from "../src/asyncTaskQueue.js";
import { createApp } from "../src/app.js";

test("POST /tasks creates a task and completes async processing", async () => {
  const app = await startTestServer({ processingDelayMs: 5 });

  try {
    const createResponse = await fetch(`${app.baseUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Write API tests",
        description: "Cover async status transitions",
        priority: "high"
      })
    });

    assert.equal(createResponse.status, 202);
    const created = await createResponse.json();
    assert.equal(created.task.processingStatus, "pending");
    assert.equal(created.task.done, false);
    assert.match(createResponse.headers.get("location"), /^\/tasks\//);

    // The API returns before processing finishes, so tests wait for the queue explicitly.
    await app.queue.waitForIdle();

    const getResponse = await fetch(`${app.baseUrl}/tasks/${created.task.id}`);
    assert.equal(getResponse.status, 200);
    const fetched = await getResponse.json();
    assert.equal(fetched.task.processingStatus, "completed");
    assert.equal(fetched.task.title, "Write API tests");
  } finally {
    await app.close();
  }
});

test("PATCH /tasks/:id updates task fields", async () => {
  const app = await startTestServer({ processingDelayMs: 1 });

  try {
    const task = await createTask(app.baseUrl, { title: "Draft docs" });
    await app.queue.waitForIdle();

    const updateResponse = await fetch(`${app.baseUrl}/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Publish docs",
        priority: "low",
        done: true
      })
    });

    assert.equal(updateResponse.status, 200);
    const updated = await updateResponse.json();
    assert.equal(updated.task.title, "Publish docs");
    assert.equal(updated.task.priority, "low");
    assert.equal(updated.task.done, true);

    const listResponse = await fetch(`${app.baseUrl}/tasks?done=true&processingStatus=completed`);
    const list = await listResponse.json();
    assert.equal(list.count, 1);
    assert.equal(list.tasks[0].id, task.id);
  } finally {
    await app.close();
  }
});

test("POST /tasks rejects invalid task input", async () => {
  const app = await startTestServer();

  try {
    const response = await fetch(`${app.baseUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "" })
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.equal(payload.error.code, "VALIDATION_ERROR");
  } finally {
    await app.close();
  }
});

test("AsyncTaskQueue retries failed work before calling onFailure", async () => {
  let attempts = 0;
  const failures = [];
  const queue = new AsyncTaskQueue({
    maxAttempts: 2,
    retryDelayMs: 1,
    worker: async () => {
      attempts += 1;
      throw new Error("temporary failure");
    },
    onFailure: async (job, error) => {
      failures.push({ job, error });
    }
  });

  queue.enqueue({ taskId: "task-1" });
  await queue.waitForIdle();

  assert.equal(attempts, 2);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].job.taskId, "task-1");
  assert.equal(failures[0].error.message, "temporary failure");
});

async function createTask(baseUrl, body) {
  const response = await fetch(`${baseUrl}/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json();
  return payload.task;
}

async function startTestServer(options = {}) {
  const server = createApp(options);

  // Port 0 lets the OS pick an available port so tests can run in parallel safely.
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    queue: server.locals.queue,
    store: server.locals.store,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    })
  };
}
