import {
  Bell,
  CheckCircle2,
  Gavel,
  Trophy,
  X,
} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, mapNotification, notificationsApi, type RawNotification } from '../lib/api';
import { socket } from '../lib/socket';
import type { AppNotification, NotificationType } from '../types';
import { useAuth } from './AuthContext';

interface NotificationContextType {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | null>(null);

const TOAST_TTL_MS = 5_000;

function ToastIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case 'OUTBID':
      return <Gavel size={16} className="text-amber-600" />;
    case 'AUCTION_WON':
      return <Trophy size={16} className="text-emerald-600" />;
    case 'AUCTION_SOLD':
      return <CheckCircle2 size={16} className="text-blue-600" />;
    case 'AUCTION_UNSOLD':
      return <Bell size={16} className="text-surface-500" />;
  }
}

function toastAccentBg(type: NotificationType): string {
  switch (type) {
    case 'OUTBID':
      return 'bg-amber-100';
    case 'AUCTION_WON':
      return 'bg-emerald-100';
    case 'AUCTION_SOLD':
      return 'bg-blue-100';
    case 'AUCTION_UNSOLD':
      return 'bg-surface-100';
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState<AppNotification[]>([]);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastSocketUserIdRef = useRef<string | null>(null);

  const clearToastTimers = useCallback(() => {
    for (const timer of toastTimersRef.current.values()) {
      clearTimeout(timer);
    }
    toastTimersRef.current.clear();
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const enqueueToast = useCallback(
    (item: AppNotification) => {
      setToasts((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]));
      const existingTimer = toastTimersRef.current.get(item.id);
      if (existingTimer) clearTimeout(existingTimer);
      const timer = setTimeout(() => {
        dismissToast(item.id);
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(item.id, timer);
    },
    [dismissToast]
  );

  const refreshNotifications = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const data = await notificationsApi.list();
      seenIdsRef.current = new Set(data.notifications.map((n) => n.id));
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      lastSocketUserIdRef.current = null;
      seenIdsRef.current.clear();
      clearToastTimers();
      let resetCancelled = false;
      void Promise.resolve().then(() => {
        if (resetCancelled) return;
        setNotifications([]);
        setUnreadCount(0);
        setToasts([]);
        setError('');
        setLoading(false);
      });
      return () => {
        resetCancelled = true;
      };
    }

    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError('');
    });

    notificationsApi
      .list()
      .then((data) => {
        if (cancelled) return;
        seenIdsRef.current = new Set(data.notifications.map((n) => n.id));
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load notifications');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Reconnect once per login so Socket.IO sends the auth cookie on handshake
    if (lastSocketUserIdRef.current !== userId) {
      lastSocketUserIdRef.current = userId;
      if (socket.connected) {
        socket.disconnect();
      }
      socket.connect();
    }

    const handleNotification = (raw: RawNotification) => {
      if (!raw?.id) return;
      const mapped = mapNotification(raw);
      if (seenIdsRef.current.has(mapped.id)) return;
      seenIdsRef.current.add(mapped.id);

      setNotifications((prev) =>
        prev.some((n) => n.id === mapped.id) ? prev : [mapped, ...prev]
      );
      if (!mapped.isRead) {
        setUnreadCount((c) => c + 1);
      }
      enqueueToast(mapped);
    };

    socket.on('notification', handleNotification);

    return () => {
      cancelled = true;
      socket.off('notification', handleNotification);
    };
  }, [user?.id, clearToastTimers, enqueueToast]);

  useEffect(() => {
    return () => {
      clearToastTimers();
    };
  }, [clearToastTimers]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      const updated = await notificationsApi.markAsRead(id);
      let decremented = false;
      setNotifications((prev) =>
        prev.map((n) => {
          if (n.id !== id) return n;
          if (!n.isRead) decremented = true;
          return updated;
        })
      );
      if (decremented) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    try {
      await notificationsApi.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore transient error
    }
  }, []);

  const handleToastClick = (toast: AppNotification) => {
    dismissToast(toast.id);
    if (!toast.isRead) {
      void markAsRead(toast.id);
    }
    if (toast.auctionId) {
      navigate(`/auction/${toast.auctionId}`);
    }
  };

  const exposedNotifications = user?.id ? notifications : [];
  const exposedUnreadCount = user?.id ? unreadCount : 0;
  const exposedLoading = user?.id ? loading : false;
  const exposedError = user?.id ? error : '';
  const exposedToasts = user?.id ? toasts : [];

  return (
    <NotificationContext.Provider
      value={{
        notifications: exposedNotifications,
        unreadCount: exposedUnreadCount,
        loading: exposedLoading,
        error: exposedError,
        refreshNotifications,
        markAsRead,
        markAllAsRead,
      }}
    >
      {children}

      {/* Floating Toast Stack */}
      {exposedToasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
        >
          {exposedToasts.map((toast) => (
            <div
              key={toast.id}
              role="button"
              tabIndex={0}
              onClick={() => handleToastClick(toast)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToastClick(toast);
                }
              }}
              className="pointer-events-auto flex cursor-pointer items-start gap-3 rounded-2xl border border-surface-200 bg-white p-4 shadow-xl transition hover:border-primary-300 animate-fade-in"
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${toastAccentBg(
                  toast.type
                )}`}
              >
                <ToastIcon type={toast.type} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-surface-900">{toast.title}</p>
                <p className="mt-0.5 text-xs text-surface-600 line-clamp-2">{toast.message}</p>
              </div>

              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissToast(toast.id);
                }}
                className="shrink-0 rounded-lg p-1 text-surface-400 transition hover:bg-surface-100 hover:text-surface-600"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}
