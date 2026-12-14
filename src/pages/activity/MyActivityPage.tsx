import { Clock, Gavel, Loader2, Mail, MapPin, Trophy, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Sidebar from '../../components/layout/Sidebar';
import { ApiError, auctionsApi, bidsApi, type MyBidItem, type MyBidStatus } from '../../lib/api';
import type { Auction } from '../../types';
import { formatCurrency, formatDateTime, getCountdown } from '../../utils/helpers';

type Tab = 'bids' | 'won';

const BID_STATUS_STYLES: Record<MyBidStatus, string> = {
  WINNING: 'border-green-200 bg-green-100 text-green-700',
  OUTBID: 'border-amber-200 bg-amber-100 text-amber-800',
  WON: 'border-emerald-200 bg-emerald-100 text-emerald-800',
  LOST: 'border-surface-200 bg-surface-100 text-surface-600',
};

export default function MyActivityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: Tab = tabParam === 'won' || tabParam === 'sales' ? 'won' : 'bids';

  const [myBids, setMyBids] = useState<MyBidItem[]>([]);
  const [wonAuctions, setWonAuctions] = useState<Auction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [, setCountdownTick] = useState(0);

  const loadActivity = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    setError('');
    try {
      const [bidsData, wonData] = await Promise.all([
        bidsApi.getMyBids(),
        auctionsApi.getWon(),
      ]);
      if (isCancelled?.()) return;
      setMyBids(bidsData);
      setWonAuctions(wonData);
    } catch (err) {
      if (isCancelled?.()) return;
      setError(err instanceof ApiError ? err.message : 'Failed to load your activity');
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadActivity(() => cancelled);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadActivity]);

  const hasLiveBids = myBids.some((b) => b.status === 'LIVE');
  useEffect(() => {
    if (!hasLiveBids) return;
    const timer = setInterval(() => {
      setCountdownTick((t) => t + 1);
    }, 1_000);
    return () => clearInterval(timer);
  }, [hasLiveBids]);

  const switchTab = (next: Tab) => {
    setSearchParams({ tab: next });
  };

  return (
    <div className="flex flex-1">
      <Sidebar />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-8 lg:px-8">
          <h1 className="text-2xl font-bold text-surface-900 mb-6">My Activity</h1>

          {/* Tabs */}
          <div className="flex border-b border-surface-200 mb-8">
            <button
              type="button"
              onClick={() => switchTab('bids')}
              className={`relative px-5 py-3 text-sm font-medium transition ${
                activeTab === 'bids'
                  ? 'text-primary-600'
                  : 'text-surface-500 hover:text-surface-700'
              }`}
            >
              My Bids ({myBids.length})
              {activeTab === 'bids' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary-500 rounded-full" />
              )}
            </button>
            <button
              type="button"
              onClick={() => switchTab('won')}
              className={`relative px-5 py-3 text-sm font-medium transition ${
                activeTab === 'won'
                  ? 'text-primary-600'
                  : 'text-surface-500 hover:text-surface-700'
              }`}
            >
              Won Auctions ({wonAuctions.length})
              {activeTab === 'won' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary-500 rounded-full" />
              )}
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
                onClick={() => void loadActivity()}
                className="rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary-600"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-4 stagger-children">
              {activeTab === 'bids' &&
                myBids.map((item) => {
                  const isLive = item.status === 'LIVE';
                  const currentOrFinal = item.currentBid ?? item.startingPrice;
                  return (
                    <div
                      key={item.auctionId}
                      className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-surface-200 bg-white p-4 shadow-sm transition hover:shadow-md"
                    >
                      {/* Thumbnail */}
                      <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl bg-surface-100">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-surface-400">
                            No Image
                          </div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-surface-800 truncate">
                            {item.title}
                          </h3>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              BID_STATUS_STYLES[item.bidStatus]
                            }`}
                          >
                            {item.bidStatus}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-surface-500">
                          <span>
                            Your highest:{' '}
                            <strong className="text-surface-800">
                              {formatCurrency(item.myHighestBid)}
                            </strong>
                          </span>
                          <span>
                            {isLive ? 'Current bid:' : 'Final price:'}{' '}
                            <strong className="text-primary-600">
                              {formatCurrency(currentOrFinal)}
                            </strong>
                          </span>
                        </div>

                        <p className="text-xs text-surface-400 mt-1 flex items-center gap-1">
                          <Clock size={12} />
                          {isLive
                            ? `Ends in ${getCountdown(item.closesAt)}`
                            : `Ended ${formatDateTime(item.closesAt)}`}
                        </p>
                      </div>

                      {/* Action */}
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <Link
                          to={`/auction/${item.auctionId}`}
                          className="rounded-lg bg-surface-100 px-3.5 py-2 text-xs font-semibold text-surface-700 transition hover:bg-primary-50 hover:text-primary-600 no-underline"
                        >
                          View Auction
                        </Link>
                      </div>
                    </div>
                  );
                })}

              {activeTab === 'won' &&
                wonAuctions.map((auction) => {
                  const finalPrice = auction.currentBid ?? auction.startingPrice;
                  const heroImg = auction.images[0]?.imageUrl;
                  return (
                    <div
                      key={auction.id}
                      className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm transition hover:shadow-md"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl bg-surface-100">
                          {heroImg ? (
                            <img
                              src={heroImg}
                              alt={auction.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-surface-400">
                              No Image
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-surface-900 truncate">
                              {auction.title}
                            </h3>
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                              <Trophy size={11} />
                              WON
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-surface-500">
                            <span>
                              Final price:{' '}
                              <strong className="text-emerald-700 text-sm">
                                {formatCurrency(finalPrice)}
                              </strong>
                            </span>
                            <span>Closed {formatDateTime(auction.closesAt)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 flex-shrink-0">
                          <Link
                            to={`/auction/${auction.id}`}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 no-underline"
                          >
                            View Auction
                          </Link>
                        </div>
                      </div>

                      {/* Seller Handover Info */}
                      <div className="mt-3 rounded-xl border border-surface-200 bg-surface-50 px-3.5 py-2.5 text-xs text-surface-600">
                        <span className="font-semibold text-surface-700 mr-3">
                          Seller Handover Info:
                        </span>
                        <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="inline-flex items-center gap-1 font-medium text-surface-800">
                            <User size={12} className="text-emerald-600" />
                            {auction.sellerName}
                          </span>
                          {auction.sellerCampusId && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="text-emerald-600" />
                              {auction.sellerCampusId} Hostel
                            </span>
                          )}
                          {auction.sellerEmail && (
                            <a
                              href={`mailto:${auction.sellerEmail}`}
                              className="inline-flex items-center gap-1 text-primary-600 hover:underline no-underline"
                            >
                              <Mail size={12} />
                              {auction.sellerEmail}
                            </a>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}

              {activeTab === 'bids' && myBids.length === 0 && (
                <div className="rounded-2xl border border-surface-200 bg-white py-16 px-4 text-center">
                  <Gavel size={28} className="mx-auto mb-3 text-surface-300" />
                  <p className="text-sm font-medium text-surface-600 mb-1">
                    You haven&apos;t placed any bids yet
                  </p>
                  <p className="text-xs text-surface-400 mb-4">
                    Explore live campus listings and place your first bid.
                  </p>
                  <Link
                    to="/marketplace"
                    className="inline-block rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary-600 no-underline"
                  >
                    Browse Marketplace
                  </Link>
                </div>
              )}

              {activeTab === 'won' && wonAuctions.length === 0 && (
                <div className="rounded-2xl border border-surface-200 bg-white py-16 px-4 text-center">
                  <Trophy size={28} className="mx-auto mb-3 text-surface-300" />
                  <p className="text-sm font-medium text-surface-600 mb-1">
                    You haven&apos;t won any auctions yet
                  </p>
                  <p className="text-xs text-surface-400 mb-4">
                    When you hold the highest bid at closing time, your won items and seller handover info will appear here.
                  </p>
                  <Link
                    to="/marketplace"
                    className="inline-block rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary-600 no-underline"
                  >
                    Browse Marketplace
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
