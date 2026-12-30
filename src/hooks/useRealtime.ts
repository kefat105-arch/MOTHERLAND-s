import { useCallback, useEffect, useRef, useState } from 'react';
import { isMotherlandServerAvailable } from '../services/offlineVideoEngine';

export interface RealtimeEvent {
  type:
    | 'connected'
    | 'ws:ready'
    | 'chat:message'
    | 'chat:read'
    | 'chat:typing'
    | 'chat:message_update'
    | 'chat:message_delete'
    | 'conv:update'
    | 'call:signal'
    | 'friend:update'
    | 'notification:new'
    | 'presence:update'
    | 'spy:state'
    | 'spy:secret'
    | 'spy:chat'
    | 'spy:webrtc_signal'
    | 'spy:left'
    | 'spy:error'
    | 'world:joined'
    | 'world:state'
    | 'world:player_moved'
    | 'world:player_left'
    | 'world:chat'
    | 'world:action'
    | 'world:voice_state'
    | 'world:voice_signal'
    | 'world:error'
    | 'gamehub:state'
    | 'gamehub:chat'
    | 'gamehub:left'
    | 'gamehub:error'
    | 'gamehub:invite'
    | 'gamehub:draw_stroke'
    | 'gamehub:draw_clear'
    | 'gamehub:draw_sync'
    | 'gamehub:reaction'
    | 'gamehub:webrtc_signal'
    | 'voice:state'
    | 'voice:chat'
    | 'voice:left'
    | 'voice:error'
    | 'voice:invite'
    | 'voice:webrtc_signal'
    | 'gamechat:state'
    | 'gamechat:message'
    | 'gamechat:error'
    | 'meta:messenger:message';
  [key: string]: any;
}

export function useRealtime(token: string, onEvent: (event: RealtimeEvent) => void): {
  sendEvent: (event: string, payload: Record<string, any>) => boolean;
  isConnected: boolean;
} {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const wsRef = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const sendEvent = useCallback((event: string, payload: Record<string, any>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify({ event, payload }));
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (!token || !isMotherlandServerAvailable()) {
      setIsConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let backoffMs = 1500;
    let stopped = false;
    let hasConnectedOnce = false;

    const connect = () => {
      if (stopped) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url =
        token === '__cookie__'
          ? `${protocol}//${window.location.host}/ws`
          : `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      try {
        ws = new WebSocket(url);
        wsRef.current = ws;
      } catch {
        if (hasConnectedOnce) scheduleReconnect();
        else stopped = true;
        return;
      }

      ws.onopen = () => {
        hasConnectedOnce = true;
        backoffMs = 1500;
        setIsConnected(true);
        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        heartbeatTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ event: 'ping', payload: { ts: Date.now() } }));
            } catch {
              // ignore
            }
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        try {
          const raw = JSON.parse(String(evt.data || '{}')) as Record<string, any>;
          if (!raw) return;
          const eventType = raw.event || raw.type;
          if (!eventType || eventType === 'pong') return;
          const payload = raw.payload && typeof raw.payload === 'object' ? raw.payload : raw;
          const normalized: RealtimeEvent = {
            ...payload,
            type: eventType,
            payloadType: payload !== raw ? payload.type : undefined,
          };
          if (eventType === 'notification:new' && !normalized.notification && payload.id && payload.title) {
            normalized.notification = payload;
          }
          onEventRef.current(normalized);
        } catch {
          // ignore malformed event frames
        }
      };

      ws.onclose = () => {
        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        if (wsRef.current === ws) wsRef.current = null;
        setIsConnected(false);
        if (!stopped && hasConnectedOnce) {
          scheduleReconnect();
        } else {
          stopped = true;
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const scheduleReconnect = () => {
      if (stopped || !hasConnectedOnce) return;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => {
        backoffMs = Math.min(15000, Math.round(backoffMs * 1.6));
        connect();
      }, backoffMs);
    };

    connect();

    return () => {
      stopped = true;
      setIsConnected(false);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [token]);

  return { sendEvent, isConnected };
}
