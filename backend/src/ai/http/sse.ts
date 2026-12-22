// Server-sent events (SSE): streams the chat answer to the browser piece by piece.
import type { Response } from 'express';
import type { ChatEvent } from '../runtime/events.js';

/** Proxies close idle connections (frontend/nginx/default.conf sets proxy_read_timeout to 30 s): a comment line every 15 s keeps the stream open. */
const HEARTBEAT_MS = 15_000;

export interface EventStream {
  send(event: ChatEvent): void;
  end(): void;
}

/** Turns the response into a server-sent event stream: one `event:`/`data:` pair per ChatEvent. */
export function openEventStream(res: Response): EventStream {
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx would otherwise buffer the stream and deliver the answer in one piece.
    'X-Accel-Buffering': 'no',
  });
  // Send the headers now, so the browser starts reading the stream before the first event.
  res.flushHeaders();

  const write = (chunk: string) => {
    if (!res.writableEnded && !res.destroyed) res.write(chunk);
  };
  // A line starting with ":" is a comment in SSE; the browser ignores it, but it keeps the connection busy.
  const heartbeat = setInterval(() => write(': keep-alive\n\n'), HEARTBEAT_MS);
  // unref(): the timer alone does not keep the server process running.
  heartbeat.unref();

  return {
    send: (event) => write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
    end() {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    },
  };
}
