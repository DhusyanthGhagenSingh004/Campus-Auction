import { Ban, Clock, Edit, Eye, Loader2, PlusCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import StatusBadge from '../../components/auction/StatusBadge';
import Sidebar from '../../components/layout/Sidebar';
import { ApiError, auctionsApi } from '../../lib/api';
import type { Auction } from '../../types';
import { formatCurrency, getCountdown } from '../../utils/helpers';

type Tab = 'listings' | 'pending' | 'closed';

export default function SellerDashboardPage() {
  const [tab, setTab] = useState<Tab>('listings');
  const [myListings, setMyListings] = useState<Auction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Cancel modal state
  const [cancellingAuction, setCancellingAuction] = useState<Auction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function fetchMine() {
      try {
        const data = await auctionsApi.mine();
        if (!cancelled) setMyListings(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load your listings');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchMine();

    return () => {
      cancelled = true;
    };
  }, []);

  const activeListings = myListings.filter(
    (a) => a.status === 'LIVE' || a.status === 'DRAFT' || a.status === 'RESERVED'
  );
  const pendingDecisions = myListings.filter(
    (a) => a.status === 'AWAITING_SELLER_DECISION' || a.status === 'ENDED'
  );
  const closedListings = myListings.filter((a) =>
    ['COMPLETED', 'UNSOLD', 'REJECTED', 'CANCELLED', 'FAILED_PICKUP'].includes(a.status)
  );

  const displayList =
    tab === 'listings'
      ? activeListings
      : tab === 'pending'
        ? pendingDecisions
        : closedListings;

  const openCancelDialog = (auction: Auction) => {
    setCancellingAuction(auction);
    setCancelReason('');
    setCancelError('');
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingAuction) return;
    const reason = cancelReason.trim();
    if (!reason) {
      setCancelError('Please provide a reason for cancelling.');
      return;
    }

    setCancelSubmitting(true);
    setCancelError('');
    try {
      const updated = await auctionsApi.cancel(cancellingAuction.id, reason);
      setMyListings((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setCancellingAuction(null);
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : 'Failed to cancel listing');
    } finally {
      setCancelSubmitting(false);
    }
  };

  return (
    <div className="flex flex-1">
      <Sidebar />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-8 lg:px-8">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-2xl font-bold text-surface-900">Seller Dashboard</h1>
            <Link
              to="/create-listing"
              className="flex items-center gap-1.5 rounded-xl bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-600 no-underline"
            >
              <PlusCircle size={16} />
              New Listing
            </Link>
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-1 rounded-xl bg-surface-100 p-1 mb-8 w-fit">
            <button
              onClick={() => setTab('listings')}
              className={`rounded-lg px-5 py-2.5 text-sm font-medium transition ${
                tab === 'listings'
                  ? 'bg-white text-primary-600 shadow-sm'
                  : 'text-surface-500 hover:text-surface-700'
              }`}
            >
              Active &amp; Drafts ({activeListings.length})
            </button>
            <button
              onClick={() => setTab('pending')}
              className={`rounded-lg px-5 py-2.5 text-sm font-medium transition ${
                tab === 'pending'
                  ? 'bg-white text-primary-600 shadow-sm'
                  : 'text-surface-500 hover:text-surface-700'
              }`}
            >
              Pending Decisions ({pendingDecisions.length})
            </button>
            <button
              onClick={() => setTab('closed')}
              className={`rounded-lg px-5 py-2.5 text-sm font-medium transition ${
                tab === 'closed'
                  ? 'bg-white text-primary-600 shadow-sm'
                  : 'text-surface-500 hover:text-surface-700'
              }`}
            >
              Closed &amp; Cancelled ({closedListings.length})
            </button>
          </div>

          {error && (
            <div className="mb-6 rounded-xl bg-danger-500/10 px-5 py-4 text-sm text-danger-600">
              {error}
            </div>
          )}

          {/* Listing cards */}
          {loading ? (
            <div className="flex items-center justify-center py-20 text-surface-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : (
            <div className="flex flex-col gap-4 stagger-children">
              {displayList.length === 0 && (
                <p className="text-center py-16 text-surface-400 text-sm">
                  No items in this section
                </p>
              )}

              {displayList.map((auction) => {
                const canModify = auction.status === 'LIVE' || auction.status === 'DRAFT';
                return (
                  <div
                    key={auction.id}
                    className="flex items-center gap-4 rounded-2xl border border-surface-200 bg-white p-4 shadow-sm transition hover:shadow-md"
                  >
                    {/* Thumbnail */}
                    <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl bg-surface-100">
                      {auction.images[0] ? (
                        <img
                          src={auction.images[0].imageUrl}
                          alt={auction.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-surface-400">
                          N/A
                        </div>
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="text-sm font-semibold text-surface-800 truncate">
                          {auction.title}
                        </h3>
                        <StatusBadge status={auction.status} />
                      </div>

                      <p className="text-xs text-surface-500 mb-1">
                        {auction.totalBids > 0 && auction.currentBid != null
                          ? `Current bid: ${formatCurrency(auction.currentBid)} (${auction.totalBids} bids)`
                          : `Starting at ${formatCurrency(auction.startingPrice)}`}
                      </p>

                      {auction.status === 'LIVE' && (
                        <div className="flex items-center gap-1 text-xs text-surface-500">
                          <Clock size={12} className="text-danger-500" />
                          Ends in {getCountdown(auction.closesAt)}
                        </div>
                      )}

                      {auction.status === 'CANCELLED' && auction.cancelReason && (
                        <p className="text-xs text-danger-500 truncate">
                          Reason: {auction.cancelReason}
                        </p>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {auction.status === 'AWAITING_SELLER_DECISION' && (
                        <Link
                          to={`/review/${auction.id}`}
                          className="rounded-lg bg-primary-50 px-3 py-1.5 text-xs font-medium text-primary-600 transition hover:bg-primary-100 no-underline"
                        >
                          Review
                        </Link>
                      )}
                      <Link
                        to={`/auction/${auction.id}`}
                        className="rounded-lg bg-surface-100 p-2 text-surface-500 transition hover:bg-surface-200 hover:text-surface-700 no-underline"
                        title="View listing"
                      >
                        <Eye size={16} />
                      </Link>
                      {canModify && (
                        <>
                          <Link
                            to={`/edit-listing/${auction.id}`}
                            className="rounded-lg bg-surface-100 p-2 text-surface-500 transition hover:bg-primary-50 hover:text-primary-600 no-underline"
                            title="Edit listing"
                          >
                            <Edit size={16} />
                          </Link>
                          <button
                            onClick={() => openCancelDialog(auction)}
                            className="rounded-lg bg-surface-100 p-2 text-surface-500 transition hover:bg-danger-500/10 hover:text-danger-600"
                            title="Cancel listing"
                          >
                            <Ban size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Cancel modal */}
      {cancellingAuction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-fade-in">
            <h2 className="text-lg font-bold text-surface-900 mb-1">Cancel Listing</h2>
            <p className="text-sm text-surface-500 mb-4">
              Cancel <span className="font-semibold text-surface-700">{cancellingAuction.title}</span>? A reason is required.
            </p>

            {cancelError && (
              <div className="mb-3 rounded-lg bg-danger-500/10 px-3 py-2 text-xs text-danger-600">
                {cancelError}
              </div>
            )}

            <form onSubmit={handleConfirmCancel} className="flex flex-col gap-4">
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation (e.g., Item no longer available)..."
                rows={3}
                className="w-full resize-none rounded-xl border border-surface-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancellingAuction(null)}
                  disabled={cancelSubmitting}
                  className="rounded-xl px-4 py-2 text-sm font-medium text-surface-600 hover:bg-surface-100"
                >
                  Keep Listing
                </button>
                <button
                  type="submit"
                  disabled={cancelSubmitting}
                  className="flex items-center gap-2 rounded-xl bg-danger-500 px-4 py-2 text-sm font-semibold text-white hover:bg-danger-600 disabled:opacity-60"
                >
                  {cancelSubmitting && <Loader2 size={14} className="animate-spin" />}
                  Confirm Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
