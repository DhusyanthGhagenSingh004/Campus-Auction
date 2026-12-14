import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { emitNewBid } from '../socket.js';
import { sendNotification } from '../utils/notifications.js';
import { isValidUuid } from '../utils/uuid.js';
import { fetchAuctionById } from './auctions.js';

const router = Router({ mergeParams: true });

const MAX_NUMERIC_10_2 = 99999999.99;

/** Validate and normalize a bid amount against NUMERIC(10, 2) constraints. */
function parseBidAmount(rawAmount) {
  if (
    rawAmount === undefined ||
    rawAmount === null ||
    rawAmount === '' ||
    typeof rawAmount === 'boolean'
  ) {
    return { amount: null, error: 'Bid amount must be a positive number' };
  }

  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { amount: null, error: 'Bid amount must be a positive number' };
  }
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-9) {
    return { amount: null, error: 'Bid amount can have at most 2 decimal places' };
  }
  if (amount > MAX_NUMERIC_10_2) {
    return { amount: null, error: 'Bid amount exceeds maximum allowed value' };
  }

  return { amount: Math.round(amount * 100) / 100, error: null };
}

/** Normalize a raw DB bid row (joined with bidder info) into JSON. */
function formatBidRow(row) {
  return {
    id: Number(row.id),
    auction_id: row.auction_id,
    bidder_id: row.bidder_id,
    bidder_name: row.bidder_name ?? null,
    bidder_campus_id: row.bidder_campus_id ?? null,
    amount: Number(row.amount),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

// ── POST /api/auctions/:id/bids — Place a bid (transactional + row lock) ──
router.post('/', requireAuth, async (req, res, next) => {
  const auctionId = req.params.id;
  if (!isValidUuid(auctionId)) {
    return res.status(400).json({ error: 'Invalid auction ID' });
  }

  const { amount, error: amountError } = parseBidAmount(req.body?.amount);
  if (amountError) {
    return res.status(400).json({ error: amountError });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the auction row so concurrent bids for this auction serialize cleanly
    const { rows: auctionRows } = await client.query(
      'SELECT * FROM auctions WHERE id = $1 FOR UPDATE',
      [auctionId]
    );

    if (auctionRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Auction not found' });
    }

    const auctionRow = auctionRows[0];

    if (auctionRow.status !== 'LIVE') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Auction is not open for bidding (status: ${auctionRow.status})`,
      });
    }

    if (new Date(auctionRow.closes_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Auction has already closed' });
    }

    if (String(auctionRow.seller_id) === String(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot bid on your own auction' });
    }

    const { rows: statsRows } = await client.query(
      `SELECT MAX(amount) AS current_bid, COUNT(*)::int AS total_bids
       FROM bids
       WHERE auction_id = $1`,
      [auctionId]
    );

    const stats = statsRows[0];
    const totalBids = stats?.total_bids ?? 0;

    if (totalBids === 0) {
      const minFirstBid = Number(auctionRow.starting_price);
      if (amount < minFirstBid) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `First bid must be at least ${minFirstBid.toFixed(2)}`,
        });
      }
    } else {
      const currentBid = Number(stats.current_bid);
      const minIncrement = Number(auctionRow.min_increment);
      const minNextBid = Math.round((currentBid + minIncrement) * 100) / 100;
      if (amount < minNextBid) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Bid must be at least ${minNextBid.toFixed(2)}`,
        });
      }
    }

    const { rows: topBidRows } = await client.query(
      `SELECT bidder_id
       FROM bids
       WHERE auction_id = $1
       ORDER BY amount DESC, created_at ASC, id ASC
       LIMIT 1`,
      [auctionId]
    );
    const previousBidderId = topBidRows[0]?.bidder_id ?? null;

    const { rows: insertedRows } = await client.query(
      `INSERT INTO bids (auction_id, bidder_id, amount)
       VALUES ($1, $2, $3)
       RETURNING id, auction_id, bidder_id, amount, created_at`,
      [auctionId, req.user.id, amount.toFixed(2)]
    );

    const bid = formatBidRow({
      ...insertedRows[0],
      bidder_name: req.user.name,
      bidder_campus_id: req.user.campus_id,
    });

    const updatedAuction = await fetchAuctionById(auctionId, client);

    await client.query('COMMIT');
    emitNewBid(auctionId, { bid, auction: updatedAuction });

    if (previousBidderId && String(previousBidderId) !== String(req.user.id)) {
      try {
        await sendNotification({
          userId: previousBidderId,
          auctionId,
          type: 'OUTBID',
          title: 'You have been outbid!',
          message: `A higher bid of ₹${Number(bid.amount).toLocaleString('en-IN')} was placed on "${auctionRow.title}".`,
        });
      } catch (notifyErr) {
        console.error('[bids] Failed to send outbid notification:', notifyErr.message);
      }
    }

    return res.status(201).json({ bid, auction: updatedAuction });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// ── GET /api/auctions/:id/bids — Public bid history (newest first) ────────
router.get('/', async (req, res, next) => {
  const auctionId = req.params.id;
  if (!isValidUuid(auctionId)) {
    return res.status(400).json({ error: 'Invalid auction ID' });
  }

  try {
    const { rows: auctionRows } = await pool.query(
      'SELECT id FROM auctions WHERE id = $1',
      [auctionId]
    );
    if (auctionRows.length === 0) {
      return res.status(404).json({ error: 'Auction not found' });
    }

    const { rows } = await pool.query(
      `SELECT
         b.id,
         b.auction_id,
         b.bidder_id,
         b.amount,
         b.created_at,
         u.name AS bidder_name,
         u.campus_id AS bidder_campus_id
       FROM bids b
       JOIN users u ON u.id = b.bidder_id
       WHERE b.auction_id = $1
       ORDER BY b.created_at DESC, b.id DESC`,
      [auctionId]
    );

    return res.json({ bids: rows.map(formatBidRow) });
  } catch (err) {
    return next(err);
  }
});

// ── Standalone /api/bids router ─────────────────────────────────────────
export const myBidsRouter = Router();

// ── GET /api/bids/my — Auctions the authenticated user has bid on ──────
myBidsRouter.get('/my', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { rows } = await pool.query(
      `WITH user_bids AS (
         SELECT
           b.auction_id,
           MAX(b.amount) AS my_highest_bid,
           MAX(b.created_at) AS my_last_bid_at,
           COUNT(*)::int AS my_bid_count
         FROM bids b
         WHERE b.bidder_id = $1
         GROUP BY b.auction_id
       ),
       top_bids AS (
         SELECT DISTINCT ON (b.auction_id)
           b.auction_id,
           b.bidder_id AS top_bidder_id,
           b.amount AS current_bid
         FROM bids b
         WHERE b.auction_id IN (SELECT auction_id FROM user_bids)
         ORDER BY b.auction_id, b.amount DESC, b.created_at ASC, b.id ASC
       )
       SELECT
         ub.auction_id,
         ub.my_highest_bid,
         ub.my_last_bid_at,
         ub.my_bid_count,
         tb.top_bidder_id,
         tb.current_bid,
         a.title,
         a.category,
         a.condition,
         a.starting_price,
         a.min_increment,
         a.closes_at,
         a.status,
         a.winner_id,
         a.seller_id,
         u.name AS seller_name,
         u.campus_id AS seller_campus_id,
         (SELECT COUNT(*)::int FROM bids b2 WHERE b2.auction_id = a.id) AS total_bids,
         (
           SELECT ai.image_url
           FROM auction_images ai
           WHERE ai.auction_id = a.id
           ORDER BY ai.id
           LIMIT 1
         ) AS image_url
       FROM user_bids ub
       JOIN auctions a ON a.id = ub.auction_id
       JOIN users u ON u.id = a.seller_id
       LEFT JOIN top_bids tb ON tb.auction_id = a.id
       ORDER BY ub.my_last_bid_at DESC`,
      [userId]
    );

    const bids = rows.map((row) => {
      let bidStatus;
      if (row.status === 'LIVE') {
        bidStatus = String(row.top_bidder_id) === String(userId) ? 'WINNING' : 'OUTBID';
      } else {
        bidStatus =
          row.winner_id && String(row.winner_id) === String(userId) ? 'WON' : 'LOST';
      }

      return {
        auction_id: row.auction_id,
        title: row.title,
        category: row.category,
        condition: row.condition,
        starting_price: Number(row.starting_price),
        min_increment: Number(row.min_increment),
        current_bid: row.current_bid != null ? Number(row.current_bid) : null,
        total_bids: Number(row.total_bids ?? 0),
        closes_at: row.closes_at instanceof Date ? row.closes_at.toISOString() : row.closes_at,
        status: row.status,
        winner_id: row.winner_id ?? null,
        seller_id: row.seller_id,
        seller_name: row.seller_name ?? null,
        seller_campus_id: row.seller_campus_id ?? null,
        image_url: row.image_url ?? null,
        my_highest_bid: Number(row.my_highest_bid),
        my_bid_count: Number(row.my_bid_count ?? 0),
        my_last_bid_at:
          row.my_last_bid_at instanceof Date
            ? row.my_last_bid_at.toISOString()
            : row.my_last_bid_at,
        bid_status: bidStatus,
      };
    });

    return res.json({ bids });
  } catch (err) {
    return next(err);
  }
});

export default router;
