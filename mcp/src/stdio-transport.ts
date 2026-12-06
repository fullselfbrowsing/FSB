import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { JSONRPCRequest, RequestId } from '@modelcontextprotocol/sdk/types.js';

/** Serve discovery immediately while the bridge obtains its initial browser roster. */
export class BrowserStdioTransport extends StdioServerTransport {
  private resumeBrowserRequests?: () => void;

  override start(): Promise<void> {
    const receive = this.onmessage;
    if (receive) {
      const waiting = new Map<RequestId, JSONRPCRequest>();
      this.onmessage = (message) => {
        if ('method' in message) {
          if ('id' in message && (message.method === 'tools/call' || message.method === 'resources/read')) {
            waiting.set(message.id, message);
            return;
          }
          if (message.method === 'notifications/cancelled') {
            const id = message.params?.requestId;
            if ((typeof id === 'number' || typeof id === 'string') && waiting.delete(id)) return;
          }
        }
        receive(message);
      };
      this.resumeBrowserRequests = () => {
        this.onmessage = receive;
        for (const request of waiting.values()) receive(request);
        waiting.clear();
      };
    }
    return super.start();
  }

  finishBridgeStartup(): void {
    this.resumeBrowserRequests?.();
    this.resumeBrowserRequests = undefined;
  }

  override close(): Promise<void> {
    this.resumeBrowserRequests = undefined;
    this.onmessage = undefined;
    return super.close();
  }
}
