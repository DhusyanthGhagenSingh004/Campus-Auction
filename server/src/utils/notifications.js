import pool from '../config/db.js';
import { emitNotification } from '../socket.js';

/** Normalize a raw DB notification row into consistent JSON. */
export function formatNotificationRow(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    auction_id: row.auction_id ?? null,
    type: row.type,
    title: row.title,
    message: row.message,
    is_read: Boolean(row.is_read),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

/** Insert a persistent notification into PostgreSQL and return the formatted row. */
export async function createNotification(
  { userId, auctionId = null, type, title, message },
  dbClient = pool
) {
  const { rows } = await dbClient.query(
    `INSERT INTO notifications (user_id, auction_id, type, title, message)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, user_id, auction_id, type, title, message, is_read, created_at`,
    [userId, auctionId, type, title, message]
  );

  return formatNotificationRow(rows[0]);
}

/**
 * Persist a notification and push it in real time to the user's Socket.IO room.
 * Socket push failures are logged and swallowed so callers are never disrupted.
 */
export async function sendNotification(params) {
  const notification = await createNotification(params);

  try {
    emitNotification(params.userId, notification);
  } catch (err) {
    console.error('[notifications] Failed to emit socket notification:', err.message);
  }

  return notification;
}
