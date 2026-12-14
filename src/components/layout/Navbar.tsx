import { Bell, LogOut, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import type { AppNotification } from '../../types';
import { relativeTime } from '../../utils/helpers';

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  const navLinks = [
    { to: '/marketplace', label: 'Marketplace' },
    { to: '/my-activity', label: 'My Activity' },
    { to: '/notifications', label: 'Notifications' },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleNotificationClick = (n: AppNotification) => {
    setDropdownOpen(false);
    if (!n.isRead) {
      void markAsRead(n.id);
    }
    if (n.auctionId) {
      navigate(`/auction/${n.auctionId}`);
    } else {
      navigate('/notifications');
    }
  };

  const recentNotifications = notifications.slice(0, 5);
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <header className="sticky top-0 z-50 border-b border-surface-200 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 lg:px-8">
        {/* Logo */}
        <Link to="/marketplace" className="flex items-center gap-2.5 no-underline">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-500">
            <span className="text-lg font-extrabold text-white">C</span>
          </div>
          <span className="text-lg font-bold text-primary-500 hidden sm:inline">
            Campus Auction
          </span>
        </Link>

        {/* Nav links (desktop) */}
        <nav className="hidden md:flex items-center gap-1">
          {navLinks.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors no-underline ${
                location.pathname.startsWith(l.to)
                  ? 'bg-primary-50 text-primary-600'
                  : 'text-surface-600 hover:bg-surface-100 hover:text-surface-900'
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {/* Right icons */}
        <div className="flex items-center gap-3">
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={dropdownOpen}
              onClick={() => setDropdownOpen((open) => !open)}
              className="relative rounded-full p-2 text-surface-500 transition hover:bg-surface-100 hover:text-surface-700"
            >
              <Bell size={20} />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex min-w-4.5 h-4.5 items-center justify-center rounded-full bg-danger-500 px-1 text-[10px] font-bold text-white animate-pulse-badge">
                  {badgeText}
                </span>
              )}
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-xl z-50 animate-fade-in">
                <div className="flex items-center justify-between border-b border-surface-200 px-4 py-3">
                  <span className="text-sm font-semibold text-surface-900">Notifications</span>
                  <button
                    type="button"
                    disabled={unreadCount === 0}
                    onClick={() => void markAllAsRead()}
                    className="text-xs font-medium text-primary-600 transition hover:text-primary-700 disabled:cursor-not-allowed disabled:text-surface-300"
                  >
                    Mark all read
                  </button>
                </div>

                {recentNotifications.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-surface-400">
                    No notifications yet.
                  </div>
                ) : (
                  <div className="divide-y divide-surface-100 max-h-80 overflow-y-auto">
                    {recentNotifications.map((n) => (
                      <button
                        type="button"
                        key={n.id}
                        onClick={() => handleNotificationClick(n)}
                        className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-surface-50 ${
                          n.isRead ? 'bg-white' : 'bg-primary-50/40'
                        }`}
                      >
                        <span
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            n.isRead ? 'bg-transparent' : 'bg-primary-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="text-xs font-semibold text-surface-900 truncate">
                              {n.title}
                            </p>
                            <span className="shrink-0 text-[11px] text-surface-400">
                              {relativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-surface-500 line-clamp-2">
                            {n.message}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                <div className="border-t border-surface-200 bg-surface-50 px-4 py-2.5 text-center">
                  <Link
                    to="/notifications"
                    onClick={() => setDropdownOpen(false)}
                    className="text-xs font-semibold text-primary-600 hover:text-primary-700 no-underline"
                  >
                    View all
                  </Link>
                </div>
              </div>
            )}
          </div>

          <Link
            to="/seller-dashboard"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-500 text-white transition hover:bg-primary-600"
            title={user ? `${user.name}${user.campusId ? ` (${user.campusId} Hostel)` : ''}` : 'Profile'}
          >
            <User size={16} />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="rounded-full p-2 text-surface-500 transition hover:bg-danger-500/10 hover:text-danger-500"
            title="Logout"
          >
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}
