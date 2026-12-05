const SESSION_KEY = 'bod-session-id';

export function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return `sess-${Date.now()}`;
  }
}

export interface ReachabilityPayload {
  buildTime: string;
  serverTime: number;
  sessionCount: number;
  activeSessionCount: number;
  uniqueIpCount: number;
  sessions: Array<{
    sessionId: string;
    ip: string;
    firstSeen: number;
    lastSeen: number;
    hits: number;
    active: boolean;
  }>;
  sourceIps: Array<{
    ip: string;
    accessLogHits: number;
    pingHits: number;
    sessionCount: number;
    lastSeen: number | null;
  }>;
}

export async function pingSession(): Promise<void> {
  try {
    const res = await fetch('/api/ping', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: getOrCreateSessionId() }),
      keepalive: true,
    });
    if (res.status === 401) {
      window.location.assign('/login');
    }
  } catch {
    // Offline / non-Docker local vite — ignore
  }
}

export async function fetchReachability(): Promise<ReachabilityPayload | null> {
  try {
    const res = await fetch('/api/reachability', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.status === 401) {
      window.location.assign('/login');
      return null;
    }
    if (!res.ok) return null;
    return (await res.json()) as ReachabilityPayload;
  } catch {
    return null;
  }
}
