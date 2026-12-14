import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { formatNotificationRow } from '../utils/notifications.js';
import { isValidUuid } from '../utils/uuid.js';

const router = Router();

router.use(requireAuth);

// ── GET /api/notifications — User's recent notifications + unread count ──
router.get('/', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [listResult, countResult] = await Promise.all([
      pool.query(
        `SELECT id, user_id, auction_id, type, title, message, is_read, created_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE user_id = $1 AND is_read = FALSE`,
        [userId]
      ),
    ]);

    return res.json({
      notifications: listResult.rows.map(formatNotificationRow),
      unread_count: Number(countResult.rows[0]?.unread_count ?? 0),
    });
  } catch (err) {
    return next(err);
  }
});

// ── PATCH /api/notifications/read-all — Mark all unread as read ─────────
router.patch('/read-all', async (req, res, next) => {
  try {
    const result = await pool.query(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE user_id = $1 AND is_read = FALSE`,
      [req.user.id]
    );

    return res.json({
      updated: result.rowCount ?? 0,
      unread_count: 0,
    });
  } catch (err) {
    return next(err);
  }
});

// ── PATCH /api/notifications/:id/read — Mark single notification as read ─
router.patch('/:id/read', async (req, res, next) => {
  const notificationId = req.params.id;
  if (!isValidUuid(notificationId)) {
    return res.status(400).json({ error: 'Invalid notification ID' });
  }

  try {
    const { rows } = await pool.query(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, auction_id, type, title, message, is_read, created_at`,
      [notificationId, req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    return res.json({ notification: formatNotificationRow(rows[0]) });
  } catch (err) {
    return next(err);
  }
});

export default router;
