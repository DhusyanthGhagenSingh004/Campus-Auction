import {
  Bell,
  CheckCircle2,
  Clock,
  Gavel,
  Loader2,
  Trophy,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../../components/layout/Sidebar';
import { useNotifications } from '../../context/NotificationContext';
import type { AppNotification, NotificationType } from '../../types';
import { formatDateTime, relativeTime } from '../../utils/helpers';

const iconMap: Record<NotificationType, ReactNode> = {
  OUTBID: <Gavel size={18} className="text-amber-600" />,
  AUCTION_WON: <Trophy size={18} className="text-emerald-600" />,
  AUCTION_SOLD: <CheckCircle2 size={18} className="text-blue-600" />,
  AUCTION_UNSOLD: <Clock size={18} className="text-surface-500" />,
};

const bgMap: Record<NotificationType, string> = {
  OUTBID: 'bg-amber-100',
  AUCTION_WON: 'bg-emerald-100',
  AUCTION_SOLD: 'bg-blue-100',
  AUCTION_UNSOLD: 'bg-surface-200',
};

export default function NotificationsPage() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    loading,
    error,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotifications();

  const handleItemClick = (n: AppNotification) => {
    if (!n.isRead) {
      void markAsRead(n.id);
    }
    if (n.auctionId) {
      navigate(`/auction/${n.auctionId}`);
    }
  };

  return (
    <div className="flex flex-1">
      <Sidebar />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 lg:px-8">
          {/* Header */}
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-surface-900">Notifications</h1>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-semibold text-primary-700">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={() => void markAllAsRead()}
              className="rounded-lg border border-surface-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-primary-600 transition hover:border-primary-300 hover:bg-primary-50 disabled:cursor-not-allowed disabled:border-surface-200 disabled:bg-surface-50 disabled:text-surface-400"
            >
              Mark all as read
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-surface-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-danger-500/20 bg-danger-500/5 p-6 text-center">
              <p className="text-sm text-danger-600 mb-3">{error}</p>
              <button
                type="button"
                onClick={() => void refreshNotifications()}
                className="rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary-600"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 stagger-children">
              {notifications.length === 0 && (
                <div className="flex flex-col items-center rounded-2xl border border-surface-200 bg-white py-20 text-surface-400">
                  <Bell size={44} className="mb-3 opacity-40" />
                  <p className="text-base font-medium text-surface-600">No notifications yet</p>
                  <p className="mt-1 text-xs text-surface-400">
                    You&apos;ll see outbid alerts and auction results here in real time.
                  </p>
                </div>
              )}

              {notifications.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  onClick={() => handleItemClick(n)}
                  className={`flex w-full items-start gap-4 rounded-2xl border p-4 text-left transition hover:shadow-sm ${
                    n.isRead
                      ? 'border-surface-200 bg-white'
                      : 'border-primary-200 bg-primary-50/40'
                  } ${n.auctionId ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {/* Icon */}
                  <div
                    className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${bgMap[n.type]}`}
                  >
                    {iconMap[n.type]}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {!n.isRead && (
                        <span
                          aria-label="Unread"
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary-500"
                        />
                      )}
                      <p className="text-sm font-semibold text-surface-900">{n.title}</p>
                    </div>
                    <p className="text-sm text-surface-600 mt-0.5 leading-relaxed">
                      {n.message}
                    </p>
                  </div>

                  {/* Time */}
                  <span
                    title={formatDateTime(n.createdAt)}
                    className="flex-shrink-0 text-xs text-surface-400 whitespace-nowrap"
                  >
                    {relativeTime(n.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
