import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

type JsonRpcId = string | number;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export type RequestHandler = (params: unknown) => Promise<unknown> | unknown;
export type NotificationHandler = (params: unknown) => void;

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/**
 * Newline-delimited JSON-RPC 2.0 connection over a child process's stdio,
 * per the Agent Client Protocol (https://agentclientprotocol.com). Handles
 * both directions: requests we send (correlated by id) and requests/notifications
 * the agent sends us (e.g. session/update, session/request_permission).
 */
export class AcpConnection {
  private nextId = 1;
  private readonly pending = new Map<JsonRpcId, PendingRequest>();
  private readonly requestHandlers = new Map<string, RequestHandler>();
  private readonly notificationHandlers = new Map<string, NotificationHandler>();
  private readonly rl: ReturnType<typeof createInterface>;
  private closed = false;

  constructor(
    private readonly input: Writable,
    output: Readable,
  ) {
    this.rl = createInterface({ input: output });
    this.rl.on("line", (line) => this.handleLine(line));
  }

  onRequest(method: string, handler: RequestHandler): void {
    this.requestHandlers.set(method, handler);
  }

  onNotification(method: string, handler: NotificationHandler): void {
    this.notificationHandlers.set(method, handler);
  }

  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error("ACP connection is closed"));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params?: unknown): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  dispose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.rl.close();
    for (const { reject } of this.pending.values()) {
      reject(new Error("ACP connection closed"));
    }
    this.pending.clear();
  }

  private send(message: JsonRpcMessage): void {
    if (this.closed) {
      return;
    }
    this.input.write(`${JSON.stringify(message)}\n`);
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(trimmed);
    } catch {
      return;
    }

    if (message.method && message.id !== undefined) {
      void this.handleIncomingRequest(message.id, message.method, message.params);
    } else if (message.method) {
      this.notificationHandlers.get(message.method)?.(message.params);
    } else if (message.id !== undefined) {
      this.handleResponse(message);
    }
  }

  private handleResponse(message: JsonRpcMessage): void {
    const pending = this.pending.get(message.id as JsonRpcId);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id as JsonRpcId);
    if (message.error) {
      pending.reject(new Error(message.error.message));
    } else {
      pending.resolve(message.result);
    }
  }

  private async handleIncomingRequest(id: JsonRpcId, method: string, params: unknown): Promise<void> {
    const handler = this.requestHandlers.get(method);
    if (!handler) {
      this.send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
      return;
    }
    try {
      const result = await handler(params);
      this.send({ jsonrpc: "2.0", id, result });
    } catch (err) {
      this.send({ jsonrpc: "2.0", id, error: { code: -32000, message: (err as Error).message } });
    }
  }
}
