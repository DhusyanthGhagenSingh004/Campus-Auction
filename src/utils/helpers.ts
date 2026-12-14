/**
 * Format a number as Indian Rupees: ₹1,200
 */
export function formatCurrency(amount: number): string {
  return '₹' + amount.toLocaleString('en-IN');
}

/**
 * Countdown string from now until `target`.
 * Returns e.g. "2h 14m" or "Ended".
 */
export function getCountdown(target: string): string {
  const diff = new Date(target).getTime() - Date.now();
  if (diff <= 0) return 'Ended';
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1_000);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/**
 * Detailed second-by-second countdown for the auction detail page.
 * Returns e.g. "2d 04h 12m 30s", "12m 30s", or "Auction Ended".
 */
export function getDetailedCountdown(target: string): { label: string; ended: boolean } {
  const diff = new Date(target).getTime() - Date.now();
  if (diff <= 0 || Number.isNaN(diff)) {
    return { label: 'Auction Ended', ended: true };
  }

  const totalSeconds = Math.floor(diff / 1_000);
  const d = Math.floor(totalSeconds / 86_400);
  const h = Math.floor((totalSeconds % 86_400) / 3_600);
  const m = Math.floor((totalSeconds % 3_600) / 60);
  const s = totalSeconds % 60;

  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');

  if (d > 0) return { label: `${d}d ${hh}h ${mm}m ${ss}s`, ended: false };
  if (h > 0) return { label: `${hh}h ${mm}m ${ss}s`, ended: false };
  if (m > 0) return { label: `${mm}m ${ss}s`, ended: false };
  return { label: `${ss}s`, ended: false };
}

/**
 * Relative time string, e.g. "Today, 10:24 AM" or "Yesterday".
 */
export function relativeTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);

  const timeStr = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (diffDays === 0) return `Today, ${timeStr}`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/**
 * Format a date for display: "31 Oct 2026, 06:00 PM"
 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }) + ', ' + d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Generate a simple unique ID.
 */
export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}
