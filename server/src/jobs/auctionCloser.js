import pool from '../config/db.js';
import { fetchAuctionById } from '../routes/auctions.js';
import { emitAuctionEnded } from '../socket.js';
import { sendNotification } from '../utils/notifications.js';

const BATCH_LIMIT = 50;

let closerTimer = null;
let inFlight = false;

/**
 * Close a single expired LIVE auction inside a dedicated transaction,
 * resolve its highest bidder (if any), and emit `auction_ended` strictly after COMMIT.
 */
async function closeSingleAuction(auctionId) {
  const client = await pool.connect();
  let updatedAuction = null;

  try {
    await client.query('BEGIN');

    const { rows: lockedRows } = await client.query(
      `SELECT id
       FROM auctions
       WHERE id = $1
         AND status = 'LIVE'
         AND closes_at <= NOW()
       FOR UPDATE SKIP LOCKED`,
      [auctionId]
    );

    if (lockedRows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const { rows: topBidRows } = await client.query(
      `SELECT id, bidder_id, amount, created_at
       FROM bids
       WHERE auction_id = $1
       ORDER BY amount DESC, created_at ASC, id ASC
       LIMIT 1`,
      [auctionId]
    );

    const topBid = topBidRows[0] ?? null;
    const nextStatus = topBid ? 'ENDED' : 'UNSOLD';
    const winnerId = topBid ? topBid.bidder_id : null;

    await client.query(
      `UPDATE auctions
       SET status = $1,
           winner_id = $2
       WHERE id = $3`,
      [nextStatus, winnerId, auctionId]
    );

    updatedAuction = await fetchAuctionById(auctionId, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (updatedAuction) {
    emitAuctionEnded(auctionId, { auction: updatedAuction });

    if (updatedAuction.status === 'ENDED' && updatedAuction.winner_id) {
      const finalPrice = Number(
        updatedAuction.current_bid ?? updatedAuction.starting_price
      ).toLocaleString('en-IN');

      try {
        await sendNotification({
          userId: updatedAuction.winner_id,
          auctionId,
          type: 'AUCTION_WON',
          title: 'You won an auction!',
          message: `Congratulations! You won "${updatedAuction.title}" for ₹${finalPrice}.`,
        });
      } catch (err) {
        console.error(`[auctionCloser] Failed to notify winner for ${auctionId}:`, err.message);
      }

      try {
        await sendNotification({
          userId: updatedAuction.seller_id,
          auctionId,
          type: 'AUCTION_SOLD',
          title: 'Your item sold!',
          message: `"${updatedAuction.title}" sold to ${updatedAuction.winner_name ?? 'a bidder'} for ₹${finalPrice}.`,
        });
      } catch (err) {
        console.error(`[auctionCloser] Failed to notify seller for ${auctionId}:`, err.message);
      }
    } else if (updatedAuction.status === 'UNSOLD') {
      try {
        await sendNotification({
          userId: updatedAuction.seller_id,
          auctionId,
          type: 'AUCTION_UNSOLD',
          title: 'Auction ended with no bids',
          message: `"${updatedAuction.title}" ended without any bids.`,
        });
      } catch (err) {
        console.error(
          `[auctionCloser] Failed to notify seller (unsold) for ${auctionId}:`,
          err.message
        );
      }
    }
  }

  return updatedAuction;
}

/**
 * Find expired LIVE auctions (up to BATCH_LIMIT) and close each one atomically.
 * Returns summary counts of inspected and closed auctions.
 */
export async function closeExpiredAuctions() {
  const { rows: expiredRows } = await pool.query(
    `SELECT id
     FROM auctions
     WHERE status = 'LIVE'
       AND closes_at <= NOW()
     ORDER BY closes_at ASC
     LIMIT $1`,
    [BATCH_LIMIT]
  );

  const closed = [];
  for (const row of expiredRows) {
    try {
      const updated = await closeSingleAuction(row.id);
      if (updated) {
        closed.push(updated);
      }
    } catch (err) {
      console.error(`[auctionCloser] Failed to close auction ${row.id}:`, err.message);
    }
  }

  return {
    scanned: expiredRows.length,
    closedCount: closed.length,
    closed,
  };
}

/**
 * Start the periodic auction closer job.
 * Runs immediately on startup and guards against overlapping interval runs.
 */
export function startAuctionCloser(intervalMs = 15_000) {
  if (closerTimer) return;

  const runSafely = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const result = await closeExpiredAuctions();
      if (result.closedCount > 0) {
        console.log(`[auctionCloser] Closed ${result.closedCount} expired auction(s).`);
      }
    } catch (err) {
      console.error('[auctionCloser] Cycle error:', err.message);
    } finally {
      inFlight = false;
    }
  };

  void runSafely();
  closerTimer = setInterval(runSafely, intervalMs);
}

/** Stop the periodic auction closer interval cleanly. */
export function stopAuctionCloser() {
  if (closerTimer) {
    clearInterval(closerTimer);
    closerTimer = null;
  }
}
