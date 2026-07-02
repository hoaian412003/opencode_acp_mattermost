import { createServer, type Server } from "node:http";
import { logger } from "./logger.js";
import { metrics } from "./metrics.js";
import type { SessionRegistry } from "./sessionRegistry.js";

export function startHealthServer(registry: SessionRegistry, port: number): Server {
  const server = createServer((req, res) => {
    if (req.method !== "GET") {
      res.writeHead(404).end();
      return;
    }

    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", uptimeSeconds: process.uptime() }));
      return;
    }

    if (req.url === "/metrics") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          activeSessions: registry.size,
          messagesProcessed: metrics.messagesProcessed,
          errors: metrics.errors,
          errorRate: metrics.messagesProcessed > 0 ? metrics.errors / metrics.messagesProcessed : 0,
        }),
      );
      return;
    }

    res.writeHead(404).end();
  });

  server.listen(port, () => {
    logger.info({ port }, "health/metrics server listening");
  });

  return server;
}
