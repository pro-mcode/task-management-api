# Task Management API

A small REST API for managing tasks. New tasks are accepted immediately and processed by an asynchronous in-memory worker queue, so request handling stays non-blocking while background work moves each task through `pending`, `running`, and `completed` processing states.

## Requirements

- Node.js 20 or newer

## Run

```bash
npm start
```

The API listens on `http://localhost:3000` by default. Set `PORT` to use another port.

## Test

```bash
npm test
```

## Endpoints

### `GET /health`

Returns service health and current queue size.

### `POST /tasks`

Creates a task and enqueues asynchronous processing.

```bash
curl -i http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -d '{"title":"Write project code","description":"Build task API","priority":"high"}'
```

Returns `202 Accepted` with a task whose `processingStatus` starts as `pending`.

### `GET /tasks`

Lists tasks.

Optional filters:

- `processingStatus=pending|running|completed|failed`
- `done=true|false`

### `GET /tasks/:id`

Returns one task by ID.

### `PATCH /tasks/:id`

Updates editable task fields: `title`, `description`, `priority`, `dueDate`, and `done`.

```bash
curl -i -X PATCH http://localhost:3000/tasks/TASK_ID \
  -H "Content-Type: application/json" \
  -d '{"done":true}'
```

### `DELETE /tasks/:id`

Deletes a task.

## Async Design

`POST /tasks` returns quickly with `202 Accepted`, then `AsyncTaskQueue` runs background work with bounded concurrency and retry support. This keeps the HTTP server responsive and gives clients a clear status model through `processingStatus`.
