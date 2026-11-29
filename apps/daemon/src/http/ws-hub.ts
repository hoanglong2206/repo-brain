import type { DaemonWsEvent } from '@repo-brain/contracts';

export interface WsClientSocket {
  readyState: number;
  send(data: string): void;
}

export class WsProgressHub {
  private readonly clients = new Set<WsClientSocket>();

  register(socket: WsClientSocket): void {
    this.clients.add(socket);
  }

  unregister(socket: WsClientSocket): void {
    this.clients.delete(socket);
  }

  broadcast(event: DaemonWsEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      // WebSocket.OPEN === 1
      if (client.readyState === 1) {
        try {
          client.send(payload);
        } catch {
          this.clients.delete(client);
        }
      }
    }
  }
}
