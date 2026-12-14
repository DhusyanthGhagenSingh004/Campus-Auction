import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  Gavel,
  Loader2,
  Mail,
  MapPin,
  Tag,
  Trophy,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import StatusBadge from '../../components/auction/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import {
  ApiError,
  auctionsApi,
  bidsApi,
  mapAuction,
  mapBid,
  type RawAuction,
  type RawBid,
} from '../../lib/api';
import { socket } from '../../lib/socket';
import type { Auction, Bid } from '../../types';
import {
  formatCurrency,
  formatDateTime,
  getDetailedCountdown,
  relativeTime,
} from '../../utils/helpers';

interface NewBidEventPayload {
  bid: RawBid;
  auction: RawAuction;
}

interface AuctionEndedEventPayload {
  auction: RawAuction;
}

function computeMinNext(auction: Auction): number {
  const hasBids = auction.totalBids > 0 && auction.currentBid != null;
  if (!hasBids) return auction.startingPrice;
  return Math.round((auction.currentBid! + auction.minIncrement) * 100) / 100;
}

function upsertBid(prev: Bid[], incoming: Bid): Bid[] {
  if (prev.some((b) => b.id === incoming.id)) return prev;
  return [incoming, ...prev];
}

export default function AuctionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();

  const [auction, setAuction] = useState<Auction | null>(null);
  const [auctionBids, setAuctionBids] = useState<Bid[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [currentImg, setCurrentImg] = useState(0);
  const [bidAmount, setBidAmount] = useState('');
  const [, setCountdownTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [bidSuccess, setBidSuccess] = useState('');
  const [bidError, setBidError] = useState('');

  // ── 1. Initial load: auction detail + bid history ──────────────────────
  useEffect(() => {
    if (!id) return;
    const auctionId = id;
    let cancelled = false;

    async function fetchDetail() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError('');
      setBidError('');
      setBidSuccess('');

      try {
        const [auctionData, bidsData] = await Promise.all([
          auctionsApi.getById(auctionId),
          bidsApi.list(auctionId),
        ]);
        if (!cancelled) {
          setAuction(auctionData);
          setAuctionBids(bidsData);
          setCurrentImg(0);
          setBidAmount(String(computeMinNext(auctionData)));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load auction');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchDetail();

    return () => {
      cancelled = true;
    };
  }, [id]);

  // ── 2. Real-time Socket.IO subscription ────────────────────────────────
  useEffect(() => {
    if (!id) return;
    const auctionId = id;

    const joinRoom = () => {
      socket.emit('join_auction', auctionId);
    };

    const handleNewBid = (payload: NewBidEventPayload) => {
      if (!payload?.auction || !payload?.bid) return;
      const nextAuction = mapAuction(payload.auction);
      if (nextAuction.id !== auctionId) return;

      const nextBid = mapBid(payload.bid);
      const nextMin = computeMinNext(nextAuction);

      setAuction(nextAuction);
      setAuctionBids((prev) => upsertBid(prev, nextBid));
      setBidAmount((prev) => {
        const parsed = Number(prev);
        if (!prev || Number.isNaN(parsed) || parsed < nextMin) {
          return String(nextMin);
        }
        return prev;
      });
    };

    const handleAuctionEnded = (payload: AuctionEndedEventPayload) => {
      if (!payload?.auction) return;
      const nextAuction = mapAuction(payload.auction);
      if (nextAuction.id !== auctionId) return;
      setAuction(nextAuction);
    };

    socket.on('new_bid', handleNewBid);
    socket.on('auction_ended', handleAuctionEnded);
    socket.io.on('reconnect', joinRoom);

    if (!socket.connected) {
      socket.connect();
    }
    joinRoom();

    return () => {
      socket.off('new_bid', handleNewBid);
      socket.off('auction_ended', handleAuctionEnded);
      socket.io.off('reconnect', joinRoom);
      socket.emit('leave_auction', auctionId);
    };
  }, [id]);

  // ── 3. Live 1-second countdown ticker ──────────────────────────────────
  useEffect(() => {
    if (!auction || auction.status !== 'LIVE') return;
    const timer = setInterval(() => {
      setCountdownTick((t) => t + 1);
    }, 1_000);
    return () => clearInterval(timer);
  }, [auction]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20 text-surface-400">
        <Loader2 size={28} className="animate-spin" />
      </div>
    );
  }

  if (error || !auction) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20">
        <p className="text-surface-500 text-lg">{error || 'Auction not found'}</p>
        <Link to="/marketplace" className="text-sm font-medium text-primary-500 hover:underline">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  const hasBids = auction.totalBids > 0 && auction.currentBid != null;
  const currentBid = hasBids ? auction.currentBid! : auction.startingPrice;
  const minNext = computeMinNext(auction);
  const isOwner = Boolean(user?.id && auction?.sellerId && user.id === auction.sellerId);
  const isWinner = Boolean(user?.id && auction.winnerId && user.id === auction.winnerId);
  const isLive = auction.status === 'LIVE';
  const countdown = getDetailedCountdown(auction.closesAt);
  const isClosed = !isLive || countdown.ended;
  const canEdit = isOwner && (auction.status === 'LIVE' || auction.status === 'DRAFT');

  const handleQuickIncrement = (delta: number) => {
    setBidError('');
    setBidSuccess('');
    const parsed = Number(bidAmount);
    const base = !bidAmount || Number.isNaN(parsed) || parsed < minNext ? minNext : parsed;
    const next = Math.round((base + delta) * 100) / 100;
    setBidAmount(String(next));
  };

  const handleBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setBidError('');
    setBidSuccess('');

    if (!user) {
      setBidError('Please log in to place a bid.');
      return;
    }
    if (isOwner) {
      setBidError('You cannot bid on your own listing.');
      return;
    }
    if (isClosed) {
      setBidError('Bidding is closed for this auction.');
      return;
    }

    const amt = Number(bidAmount);
    if (!bidAmount.trim() || !Number.isFinite(amt) || amt <= 0) {
      setBidError('Please enter a valid bid amount.');
      return;
    }
    if (Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-9) {
      setBidError('Bid amount can have at most 2 decimal places.');
      return;
    }
    if (amt < minNext) {
      setBidError(`Minimum bid is ${formatCurrency(minNext)}`);
      return;
    }

    setSubmitting(true);
    try {
      const { bid: createdBid, auction: updatedAuction } = await bidsApi.place(auction.id, amt);
      setAuction(updatedAuction);
      setAuctionBids((prev) => upsertBid(prev, createdBid));
      setBidAmount(String(computeMinNext(updatedAuction)));
      setBidSuccess(`Bid of ${formatCurrency(createdBid.amount)} placed!`);
    } catch (err) {
      setBidError(err instanceof ApiError ? err.message : 'Failed to place bid');
    } finally {
      setSubmitting(false);
    }
  };

  const prevImg = () => setCurrentImg((i) => (i > 0 ? i - 1 : auction.images.length - 1));
  const nextImg = () => setCurrentImg((i) => (i < auction.images.length - 1 ? i + 1 : 0));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 py-6 lg:px-8">
        {/* Back + countdown header */}
        <div className="flex items-center justify-between mb-6">
          <Link
            to="/marketplace"
            className="flex items-center gap-1.5 text-sm font-medium text-surface-600 hover:text-primary-500 transition no-underline"
          >
            <ArrowLeft size={16} />
            Back
          </Link>
          <div className="flex items-center gap-3">
            {canEdit && (
              <Link
                to={`/edit-listing/${auction.id}`}
                className="flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:border-primary-300 hover:text-primary-600 transition no-underline"
              >
                <Edit size={14} />
                Edit Listing
              </Link>
            )}
            {isLive && (
              <div
                className={`flex items-center gap-2 rounded-full border px-4 py-2 shadow-sm ${
                  countdown.ended
                    ? 'border-danger-500/30 bg-danger-500/10 text-danger-600'
                    : 'border-surface-200 bg-white text-surface-800'
                }`}
              >
                <Clock size={14} className="text-danger-500" />
                <span className="text-sm font-semibold tabular-nums">{countdown.label}</span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 animate-fade-in">
          {/* Left column — images */}
          <div className="lg:col-span-2">
            <div className="relative aspect-square overflow-hidden rounded-2xl bg-surface-100 border border-surface-200">
              {auction.images.length > 0 ? (
                <img
                  src={auction.images[currentImg]?.imageUrl}
                  alt={auction.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-surface-400">
                  No image
                </div>
              )}

              {auction.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={prevImg}
                    className="absolute left-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition hover:bg-black/60"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={nextImg}
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition hover:bg-black/60"
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              )}
            </div>

            {/* Thumbnails */}
            {auction.images.length > 1 && (
              <div className="mt-3 flex gap-2">
                {auction.images.map((img, i) => (
                  <button
                    type="button"
                    key={img.id}
                    onClick={() => setCurrentImg(i)}
                    className={`h-16 w-16 overflow-hidden rounded-lg border-2 transition ${
                      i === currentImg
                        ? 'border-primary-500 shadow-md'
                        : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={img.imageUrl} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right column — info + bid */}
          <div className="lg:col-span-3 flex flex-col gap-6">
            {/* Title & meta */}
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h1 className="text-2xl font-bold text-surface-900">{auction.title}</h1>
                <StatusBadge status={auction.status} />
              </div>
              <div className="flex items-center gap-4 text-sm text-surface-500">
                <span className="flex items-center gap-1">
                  <User size={14} />
                  By {auction.sellerName}
                  {auction.sellerCampusId ? ` (${auction.sellerCampusId} Hostel)` : ''}
                </span>
                <span className="flex items-center gap-1">
                  <Tag size={14} />
                  {auction.condition}
                </span>
              </div>
            </div>

            {/* Category + Condition pills */}
            <div className="flex gap-2">
              <span className="rounded-full border border-surface-200 bg-surface-50 px-3 py-1 text-xs font-medium text-surface-600">
                {auction.category}
              </span>
              <span className="rounded-full border border-surface-200 bg-surface-50 px-3 py-1 text-xs font-medium text-surface-600">
                {auction.condition}
              </span>
            </div>

            {/* Description */}
            <p className="text-sm leading-relaxed text-surface-600 whitespace-pre-line">
              {auction.description}
            </p>

            {auction.status === 'CANCELLED' && auction.cancelReason && (
              <div className="rounded-xl border border-danger-500/20 bg-danger-500/10 px-4 py-3 text-sm text-danger-600">
                <span className="font-semibold">Cancelled:</span> {auction.cancelReason}
              </div>
            )}

            {/* Winner / Ended Banner */}
            {auction.status === 'ENDED' && (
              isWinner ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-emerald-800">
                      <Trophy size={20} className="text-emerald-600 shrink-0" />
                      <div>
                        <h2 className="text-base font-bold">You Won!</h2>
                        <p className="text-sm text-emerald-700">
                          Winning bid:{' '}
                          <span className="font-bold">{formatCurrency(currentBid)}</span>
                        </p>
                      </div>
                    </div>
                    <Link
                      to="/my-activity?tab=won"
                      className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 no-underline"
                    >
                      View Won Items
                    </Link>
                  </div>

                  <div className="mt-4 rounded-xl border border-emerald-200/80 bg-white/80 p-3.5 text-sm text-surface-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 mb-2">
                      Seller Handover Details
                    </p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                      <span className="flex items-center gap-1.5 font-medium text-surface-800">
                        <User size={14} className="text-emerald-600" />
                        {auction.sellerName}
                      </span>
                      {auction.sellerCampusId && (
                        <span className="flex items-center gap-1.5 text-surface-600">
                          <MapPin size={14} className="text-emerald-600" />
                          {auction.sellerCampusId} Hostel
                        </span>
                      )}
                      {auction.sellerEmail && (
                        <a
                          href={`mailto:${auction.sellerEmail}`}
                          className="flex items-center gap-1.5 text-emerald-700 hover:underline no-underline"
                        >
                          <Mail size={14} />
                          {auction.sellerEmail}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ) : isOwner ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
                  <div className="flex items-center gap-2.5 text-emerald-800">
                    <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                    <div>
                      <h2 className="text-base font-bold">Sold!</h2>
                      <p className="text-sm text-emerald-700">
                        Won by <span className="font-semibold">{auction.winnerName ?? 'Winner'}</span>
                        {auction.winnerCampusId ? ` (${auction.winnerCampusId} Hostel)` : ''} for{' '}
                        <span className="font-bold">{formatCurrency(currentBid)}</span>.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-surface-200 bg-surface-100 p-4 text-sm text-surface-700">
                  <span className="font-bold text-surface-900">Auction Ended</span> — Won by{' '}
                  <span className="font-semibold text-surface-800">
                    {auction.winnerName ?? 'Winning Bidder'}
                  </span>{' '}
                  for <span className="font-bold text-primary-600">{formatCurrency(currentBid)}</span>.
                </div>
              )
            )}

            {auction.status === 'UNSOLD' && (
              <div className="rounded-2xl border border-surface-200 bg-surface-100 p-4 text-sm font-medium text-surface-600">
                Auction Ended — Unsold (No Bids)
              </div>
            )}

            {/* Bid info card */}
            <div className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
              <div className="grid grid-cols-2 gap-4 mb-5">
                <div>
                  <p className="text-xs text-surface-400 mb-1">
                    {hasBids ? 'Current Bid' : 'Starting Price'}
                  </p>
                  <p className="text-2xl font-bold text-primary-600">{formatCurrency(currentBid)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-surface-400 mb-1">
                    {auction.totalBids} {auction.totalBids === 1 ? 'bid' : 'bids'}
                  </p>
                  <p className="text-sm text-surface-500">
                    {hasBids ? 'Minimum next bid:' : 'Minimum first bid:'}{' '}
                    <span className="font-semibold text-surface-700">{formatCurrency(minNext)}</span>
                  </p>
                </div>
              </div>

              {!user ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600">
                  <span>Sign in to place a bid on this auction.</span>
                  <Link
                    to="/login"
                    className="shrink-0 rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary-600 no-underline"
                  >
                    Log In
                  </Link>
                </div>
              ) : isOwner ? (
                <div className="rounded-xl border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600">
                  You cannot bid on your own listing.
                </div>
              ) : isClosed ? (
                <div className="rounded-xl border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600">
                  {countdown.ended || auction.status === 'ENDED'
                    ? 'Auction Ended — bidding is closed.'
                    : `Bidding is closed (status: ${auction.status.replace(/_/g, ' ')}).`}
                </div>
              ) : (
                <form onSubmit={handleBid} className="flex flex-col gap-3">
                  <div className="flex gap-3">
                    <input
                      id="bid-amount-input"
                      type="number"
                      step="0.01"
                      value={bidAmount}
                      onChange={(e) => {
                        setBidAmount(e.target.value);
                        if (bidError) setBidError('');
                      }}
                      placeholder={`Enter ${formatCurrency(minNext)} or more`}
                      min={minNext}
                      disabled={submitting}
                      className="flex-1 rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex items-center justify-center gap-2 rounded-xl bg-primary-500 px-8 py-3 text-sm font-semibold text-white shadow-lg shadow-primary-500/25 transition hover:bg-primary-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting && <Loader2 size={16} className="animate-spin" />}
                      {submitting ? 'Placing...' : 'Place Bid'}
                    </button>
                  </div>

                  {/* Quick-increment buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-surface-400">Quick add:</span>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setBidError('');
                        setBidSuccess('');
                        setBidAmount(String(minNext));
                      }}
                      className="rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs font-medium text-surface-600 transition hover:border-primary-300 hover:text-primary-600 disabled:opacity-50"
                    >
                      Min ({formatCurrency(minNext)})
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickIncrement(auction.minIncrement)}
                      className="rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs font-medium text-surface-700 transition hover:border-primary-300 hover:bg-primary-50 hover:text-primary-600 disabled:opacity-50"
                    >
                      +{formatCurrency(auction.minIncrement)}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickIncrement(auction.minIncrement * 2)}
                      className="rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs font-medium text-surface-700 transition hover:border-primary-300 hover:bg-primary-50 hover:text-primary-600 disabled:opacity-50"
                    >
                      +{formatCurrency(auction.minIncrement * 2)}
                    </button>
                  </div>
                </form>
              )}

              {bidError && <p className="mt-3 text-sm text-danger-500">{bidError}</p>}
              {bidSuccess && <p className="mt-3 text-sm text-success-600">{bidSuccess}</p>}
            </div>

            {/* Bid History */}
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-surface-800 mb-4">
                <Gavel size={16} />
                Bid History ({auctionBids.length})
              </h2>

              {auctionBids.length === 0 ? (
                <div className="rounded-xl border border-surface-200 bg-white px-4 py-8 text-center text-sm text-surface-400">
                  No bids placed yet.
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-surface-200 bg-white">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-surface-200 bg-surface-50">
                        <th className="px-4 py-3 text-left font-medium text-surface-500">#</th>
                        <th className="px-4 py-3 text-left font-medium text-surface-500">Bidder</th>
                        <th className="px-4 py-3 text-left font-medium text-surface-500">Amount</th>
                        <th className="px-4 py-3 text-left font-medium text-surface-500">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auctionBids.map((b, i) => {
                        const isTopBid = i === 0;
                        const isCurrentUser = Boolean(
                          user && String(b.bidderId) === String(user.id)
                        );
                        return (
                          <tr
                            key={b.id}
                            className={`border-b border-surface-100 last:border-b-0 transition hover:bg-surface-50 ${
                              isTopBid ? 'bg-primary-50/50' : ''
                            }`}
                          >
                            <td className="px-4 py-3 text-surface-400">
                              {auctionBids.length - i}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-surface-700">
                                  {b.bidderName}
                                  {isCurrentUser && (
                                    <span className="ml-1 text-xs font-semibold text-primary-600">
                                      (You)
                                    </span>
                                  )}
                                </span>
                                {b.bidderCampusId && (
                                  <span className="rounded-full border border-surface-200 bg-surface-100 px-2 py-0.5 text-[11px] font-medium text-surface-600">
                                    {b.bidderCampusId}
                                  </span>
                                )}
                                {isTopBid && (
                                  <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-semibold text-primary-700">
                                    Top Bid
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className={`px-4 py-3 font-semibold ${
                                isTopBid ? 'text-primary-600' : 'text-surface-700'
                              }`}
                            >
                              {formatCurrency(b.amount)}
                            </td>
                            <td
                              className="px-4 py-3 text-surface-400"
                              title={formatDateTime(b.createdAt)}
                            >
                              {relativeTime(b.createdAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
