import { createApp } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const server = createApp();

server.listen(port, () => {
  console.log(`Task Management API listening on http://localhost:${port}`);
});

function shutdown(signal) {
  // Stop accepting new connections before the process exits.
  console.log(`Received ${signal}; shutting down.`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
