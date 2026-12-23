import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { Logger } from '../../shared/logger.js';

interface SubscribedClient {
  ws: WebSocket;
  tripId: string;
}

export class JourneyWsGateway {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<SubscribedClient>>();

  constructor(server: HttpServer, logger: Logger) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      let currentSub: SubscribedClient | null = null;

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; tripId?: string };
          if (msg.type === 'trip:ping') {
            ws.send(JSON.stringify({ type: 'trip:pong', ts: Date.now() }));
            return;
          }
          if (msg.type === 'trip:subscribe' && typeof msg.tripId === 'string') {
            if (currentSub) this.unsubscribe(currentSub);
            currentSub = { ws, tripId: msg.tripId };
            const set = this.rooms.get(msg.tripId) ?? new Set();
            set.add(currentSub);
            this.rooms.set(msg.tripId, set);
            ws.send(JSON.stringify({ type: 'trip:subscribed', tripId: msg.tripId }));
          }
        } catch {
          // Ignore malformed WS frames cleanly
        }
      });

      ws.on('close', () => {
        if (currentSub) this.unsubscribe(currentSub);
      });
    });

    logger.info('WebSocket gateway attached at /ws');
  }

  private unsubscribe(sub: SubscribedClient): void {
    const set = this.rooms.get(sub.tripId);
    if (!set) return;
    set.delete(sub);
    if (set.size === 0) this.rooms.delete(sub.tripId);
  }

  broadcastToTrip(tripId: string, event: string, payload: unknown): void {
    const set = this.rooms.get(tripId);
    if (!set) return;
    const message = JSON.stringify({ type: event, tripId, payload, ts: Date.now() });
    for (const client of set) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(message);
      }
    }
  }

  close(): void {
    this.wss.close();
  }
}
