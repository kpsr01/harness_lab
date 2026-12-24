/** Minimal CDP transport using Node's native secure WebSocket. No local browser
 * binary, browser SDK, or provider code-execution service is required. */
type CdpMessage = {id?: number; sessionId?: string; method?: string; params?: any; result?: any; error?: unknown};

export class AnchorCdp {
  private nextId = 0;
  private pending = new Map<number, {resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>}>();
  private listeners = new Set<(event: CdpMessage) => void>();
  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", event => {
      let msg: CdpMessage;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (typeof msg.id === "number") {
        const p = this.pending.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error("CDP command failed"));
        else p.resolve(msg.result);
      } else {
        for (const listener of this.listeners) listener(msg);
      }
    });
    const stop = () => {
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error("CDP connection closed"));
      }
      this.pending.clear();
    };
    socket.addEventListener("error", stop);
    socket.addEventListener("close", stop);
  }
  static async connect(endpoint: string): Promise<AnchorCdp> {
    const socket = new WebSocket(endpoint);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("CDP connection timed out")), 20_000);
        socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, {once:true});
        socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP connection failed")); }, {once:true});
        socket.addEventListener("close", () => { clearTimeout(timer); reject(new Error("CDP connection closed")); }, {once:true});
      });
      return new AnchorCdp(socket);
    } catch (error) {
      try { socket.close(); } catch {}
      throw error;
    }
  }
  subscribe(listener: (event: CdpMessage) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  call<T = any>(method: string, params: object = {}, sessionId?: string, timeout = 12_000): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(new Error("CDP command timed out"));
      }, timeout);
      this.pending.set(id, {resolve, reject, timer});
      try { this.socket.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})})); }
      catch { clearTimeout(timer); this.pending.delete(id); reject(new Error("CDP send failed")); }
    });
  }
  close() {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error("CDP closed")); }
    this.pending.clear();
    this.listeners.clear();
    try { this.socket.close(); } catch {}
  }
}
