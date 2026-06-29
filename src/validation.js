import { HttpError } from "./errors.js";
import { PRIORITIES, PROCESSING_STATUSES } from "./taskStore.js";

export function validateCreateTask(input) {
  const body = assertObject(input);
  const title = validateTitle(body.title, true);

  // Normalize optional values at the API boundary so the store can stay simple.
  return {
    title,
    description: validateDescription(body.description),
    priority: validatePriority(body.priority),
    dueDate: validateDueDate(body.dueDate)
  };
}

export function validateUpdateTask(input) {
  const body = assertObject(input);
  const updates = {};

  // PATCH accepts partial updates, but each supplied field still uses create-time rules.
  if (Object.hasOwn(body, "title")) {
    updates.title = validateTitle(body.title, true);
  }

  if (Object.hasOwn(body, "description")) {
    updates.description = validateDescription(body.description);
  }

  if (Object.hasOwn(body, "priority")) {
    updates.priority = validatePriority(body.priority);
  }

  if (Object.hasOwn(body, "dueDate")) {
    updates.dueDate = validateDueDate(body.dueDate);
  }

  if (Object.hasOwn(body, "done")) {
    if (typeof body.done !== "boolean") {
      throw new HttpError(400, "done must be a boolean.", "VALIDATION_ERROR");
    }
    updates.done = body.done;
  }

  if (Object.keys(updates).length === 0) {
    throw new HttpError(400, "At least one task field must be provided.", "VALIDATION_ERROR");
  }

  return updates;
}

export function validateListFilters(searchParams) {
  const filters = {};
  const processingStatus = searchParams.get("processingStatus");
  const done = searchParams.get("done");

  // Query filters are optional, but invalid values should fail loudly instead of being ignored.
  if (processingStatus) {
    if (!PROCESSING_STATUSES.has(processingStatus)) {
      throw new HttpError(400, "processingStatus must be pending, running, completed, or failed.", "VALIDATION_ERROR");
    }
    filters.processingStatus = processingStatus;
  }

  if (done !== null) {
    if (done !== "true" && done !== "false") {
      throw new HttpError(400, "done must be true or false.", "VALIDATION_ERROR");
    }
    filters.done = done === "true";
  }

  return filters;
}

function assertObject(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Request body must be a JSON object.", "VALIDATION_ERROR");
  }

  return input;
}

function validateTitle(value, required = false) {
  if (value === undefined || value === null) {
    if (required) {
      throw new HttpError(400, "title is required.", "VALIDATION_ERROR");
    }
    return undefined;
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    throw new HttpError(400, "title must be a non-empty string.", "VALIDATION_ERROR");
  }

  const title = value.trim();
  if (title.length > 120) {
    throw new HttpError(400, "title must be 120 characters or fewer.", "VALIDATION_ERROR");
  }

  return title;
}

function validateDescription(value) {
  if (value === undefined || value === null) {
    return "";
  }

  if (typeof value !== "string") {
    throw new HttpError(400, "description must be a string.", "VALIDATION_ERROR");
  }

  const description = value.trim();
  if (description.length > 1000) {
    throw new HttpError(400, "description must be 1000 characters or fewer.", "VALIDATION_ERROR");
  }

  return description;
}

function validatePriority(value) {
  if (value === undefined || value === null) {
    return "medium";
  }

  if (typeof value !== "string" || !PRIORITIES.has(value)) {
    throw new HttpError(400, "priority must be low, medium, or high.", "VALIDATION_ERROR");
  }

  return value;
}

function validateDueDate(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new HttpError(400, "dueDate must be an ISO-8601 date string.", "VALIDATION_ERROR");
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "dueDate must be a valid ISO-8601 date string.", "VALIDATION_ERROR");
  }

  // Store dates consistently so clients do not need to handle multiple date formats.
  return date.toISOString();
}
