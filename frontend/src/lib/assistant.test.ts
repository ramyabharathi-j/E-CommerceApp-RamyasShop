// Tests for the assistant's stream reader: events split across network chunks, keep-alive comments, and CRLF line endings.
import { readEvents, type ChatEvent } from './assistant';

/** A response body that arrives in the given pieces, like a slow network would deliver it. */
function streamOf(...pieces: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      pieces.forEach((p) => controller.enqueue(encoder.encode(p)));
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const e of readEvents(body)) events.push(e);
  return events;
}

describe('reading the assistant stream', () => {
  it('parses events, even when a network chunk ends in the middle of one', async () => {
    const events = await collect(
      streamOf(
        'event: conversation\ndata: {"type":"conversation","id":"c1"}\n\n',
        'event: text\ndata: {"type":"text","del',
        'ta":"Hallo "}\n\nevent: text\ndata: {"type":"text","delta":"Welt"}\n\n',
        'event: done\ndata: {"type":"done"}\n\n',
      ),
    );
    expect(events).toEqual([
      { type: 'conversation', id: 'c1' },
      { type: 'text', delta: 'Hallo ' },
      { type: 'text', delta: 'Welt' },
      { type: 'done' },
    ]);
  });

  it('ignores keep-alive comments and accepts CRLF line endings', async () => {
    const events = await collect(streamOf(': keep-alive\n\n', 'event: done\r\ndata: {"type":"done"}\r\n\r\n'));
    expect(events).toEqual([{ type: 'done' }]);
  });
});
