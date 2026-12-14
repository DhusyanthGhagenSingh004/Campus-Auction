import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

const VALID_CATEGORIES = new Set([
  'Cycle',
  'Calculator',
  'Books',
  'Electronics',
  'Furniture',
  'Sports',
  'Other',
]);

const VALID_CONDITIONS = new Set(['Like New', 'Good', 'Fair', 'Poor']);

const EDITABLE_STATUSES = new Set(['DRAFT', 'LIVE']);

const MAX_TITLE = 150;
const MAX_DESC = 3000;
const MAX_IMAGES = 5;
const MAX_CANCEL_REASON = 500;

/** Check whether the `bids` table exists so Phase 2 works before Phase 3 is migrated. */
async function bidsTableExists(client = pool) {
  const { rows } = await client.query("SELECT to_regclass('public.bids') IS NOT NULL AS exists");
  return Boolean(rows[0]?.exists);
}

/** Validate an array of image URLs (max 5, http/https). */
function validateImages(images) {
  if (images === undefined) return { urls: undefined, error: null };
  if (!Array.isArray(images)) {
    return { urls: null, error: 'Images must be an array of URLs' };
  }
  const cleaned = images
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);

  if (cleaned.length > MAX_IMAGES) {
    return { urls: null, error: `At most ${MAX_IMAGES} images are allowed` };
  }

  for (const url of cleaned) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { urls: null, error: 'Image URLs must use http or https' };
      }
    } catch {
      return { urls: null, error: 'Invalid image URL provided' };
    }
  }

  return { urls: cleaned, error: null };
}

/** Normalize a raw DB auction row into a consistent JSON shape. */
function formatAuctionRow(row) {
  return {
    id: row.id,
    seller_id: row.seller_id,
    seller_name: row.seller_name ?? null,
    seller_campus_id: row.seller_campus_id ?? null,
    seller_email: row.seller_email ?? null,
    winner_id: row.winner_id ?? null,
    winner_name: row.winner_name ?? null,
    winner_campus_id: row.winner_campus_id ?? null,
    title: row.title,
    category: row.category,
    description: row.description,
    condition: row.condition,
    starting_price: Number(row.starting_price),
    min_increment: Number(row.min_increment),
    closes_at: row.closes_at instanceof Date ? row.closes_at.toISOString() : row.closes_at,
    status: row.status,
    cancel_reason: row.cancel_reason ?? null,
    cancelled_at: row.cancelled_at instanceof Date ? row.cancelled_at.toISOString() : (row.cancelled_at ?? null),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    current_bid: row.current_bid != null ? Number(row.current_bid) : null,
    total_bids: Number(row.total_bids ?? 0),
    images: Array.isArray(row.images) ? row.images : [],
  };
}

/** Fetch one full auction by ID including seller info, images, and optional bid stats. */
export async function fetchAuctionById(id, client = pool) {
  const hasBids = await bidsTableExists(client);
  const bidSelect = hasBids
    ? `(SELECT MAX(b.amount) FROM bids b WHERE b.auction_id = a.id) AS current_bid,
       (SELECT COUNT(*)::int FROM bids b WHERE b.auction_id = a.id) AS total_bids`
    : `NULL::numeric AS current_bid,
       0::int AS total_bids`;

  const { rows } = await client.query(
    `SELECT
       a.*,
       u.name AS seller_name,
       u.campus_id AS seller_campus_id,
       CASE WHEN a.winner_id IS NOT NULL THEN u.email ELSE NULL END AS seller_email,
       wu.name AS winner_name,
       wu.campus_id AS winner_campus_id,
       ${bidSelect},
       COALESCE(
         (
           SELECT json_agg(
             json_build_object('id', ai.id, 'auction_id', ai.auction_id, 'image_url', ai.image_url)
             ORDER BY ai.id
           )
           FROM auction_images ai
           WHERE ai.auction_id = a.id
         ),
         '[]'::json
       ) AS images
     FROM auctions a
     JOIN users u ON u.id = a.seller_id
     LEFT JOIN users wu ON wu.id = a.winner_id
     WHERE a.id = $1`,
    [id]
  );

  return rows[0] ? formatAuctionRow(rows[0]) : null;
}

// ── POST /api/auctions — Create listing ────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const {
    title,
    category,
    description,
    condition,
    starting_price,
    min_increment,
    closes_at,
    status,
    images,
  } = req.body;

  const errors = [];

  if (!title || typeof title !== 'string' || !title.trim()) {
    errors.push('Title is required');
  } else if (title.trim().length > MAX_TITLE) {
    errors.push(`Title must be at most ${MAX_TITLE} characters`);
  }

  if (!category || !VALID_CATEGORIES.has(category)) {
    errors.push('Valid category is required');
  }

  if (!condition || !VALID_CONDITIONS.has(condition)) {
    errors.push('Valid condition is required');
  }

  if (!description || typeof description !== 'string' || !description.trim()) {
    errors.push('Description is required');
  } else if (description.trim().length > MAX_DESC) {
    errors.push(`Description must be at most ${MAX_DESC} characters`);
  }

  const startNum = Number(starting_price);
  if (!Number.isFinite(startNum) || startNum <= 0) {
    errors.push('Starting price must be greater than 0');
  }

  const incNum = Number(min_increment);
  if (!Number.isFinite(incNum) || incNum <= 0) {
    errors.push('Minimum increment must be greater than 0');
  }

  const closesDate = new Date(closes_at);
  if (!closes_at || Number.isNaN(closesDate.getTime())) {
    errors.push('Valid closing date/time is required');
  } else if (closesDate.getTime() <= Date.now()) {
    errors.push('Closing time must be in the future');
  }

  const initialStatus = status === 'DRAFT' ? 'DRAFT' : 'LIVE';
  if (status !== undefined && status !== 'LIVE' && status !== 'DRAFT') {
    errors.push('Initial status must be LIVE or DRAFT');
  }

  const { urls: imageUrls, error: imageError } = validateImages(images);
  if (imageError) errors.push(imageError);

  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO auctions (
         seller_id, title, category, description, condition,
         starting_price, min_increment, closes_at, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        req.user.id,
        title.trim(),
        category,
        description.trim(),
        condition,
        startNum.toFixed(2),
        incNum.toFixed(2),
        closesDate.toISOString(),
        initialStatus,
      ]
    );

    const auctionId = rows[0].id;

    if (imageUrls && imageUrls.length > 0) {
      for (const url of imageUrls) {
        await client.query(
          'INSERT INTO auction_images (auction_id, image_url) VALUES ($1, $2)',
          [auctionId, url]
        );
      }
    }

    const created = await fetchAuctionById(auctionId, client);
    await client.query('COMMIT');
    return res.status(201).json({ auction: created });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[auctions] Create error:', err.message);
    return res.status(500).json({ error: 'Failed to create listing' });
  } finally {
    client.release();
  }
});

// ── GET /api/auctions — Browse/search marketplace auctions ──────────────
router.get('/', async (req, res) => {
  const {
    search,
    category,
    condition,
    minPrice,
    maxPrice,
    sort = 'newest',
    status = 'LIVE',
  } = req.query;

  try {
    const hasBids = await bidsTableExists();
    const bidColumns = hasBids
      ? `(SELECT MAX(b.amount) FROM bids b WHERE b.auction_id = a.id) AS current_bid,
         (SELECT COUNT(*)::int FROM bids b WHERE b.auction_id = a.id) AS total_bids`
      : `NULL::numeric AS current_bid,
         0::int AS total_bids`;

    const where = [];
    const params = [];

    if (status && status !== 'ALL') {
      params.push(String(status));
      where.push(`a.status = $${params.length}`);
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      where.push(`(a.title ILIKE $${params.length} OR a.description ILIKE $${params.length})`);
    }

    if (category && category !== 'All') {
      params.push(String(category));
      where.push(`a.category = $${params.length}`);
    }

    if (condition && condition !== 'All') {
      params.push(String(condition));
      where.push(`a.condition = $${params.length}`);
    }

    const outerWhere = [];
    if (minPrice !== undefined && minPrice !== '') {
      const minNum = Number(minPrice);
      if (Number.isFinite(minNum)) {
        params.push(minNum);
        outerWhere.push(`COALESCE(current_bid, starting_price) >= $${params.length}`);
      }
    }

    if (maxPrice !== undefined && maxPrice !== '') {
      const maxNum = Number(maxPrice);
      if (Number.isFinite(maxNum)) {
        params.push(maxNum);
        outerWhere.push(`COALESCE(current_bid, starting_price) <= $${params.length}`);
      }
    }

    let orderBy = 'created_at DESC';
    if (sort === 'closing_soon') {
      orderBy = 'closes_at ASC';
    } else if (sort === 'price_asc') {
      orderBy = 'COALESCE(current_bid, starting_price) ASC';
    } else if (sort === 'price_desc') {
      orderBy = 'COALESCE(current_bid, starting_price) DESC';
    }

    const innerWhereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const outerWhereSql = outerWhere.length > 0 ? `WHERE ${outerWhere.join(' AND ')}` : '';

    const sql = `
      WITH enriched AS (
        SELECT
          a.*,
          u.name AS seller_name,
          u.campus_id AS seller_campus_id,
          ${bidColumns},
          COALESCE(
            (
              SELECT json_agg(
                json_build_object('id', ai.id, 'auction_id', ai.auction_id, 'image_url', ai.image_url)
                ORDER BY ai.id
              )
              FROM auction_images ai
              WHERE ai.auction_id = a.id
            ),
            '[]'::json
          ) AS images
        FROM auctions a
        JOIN users u ON u.id = a.seller_id
        ${innerWhereSql}
      )
      SELECT * FROM enriched
      ${outerWhereSql}
      ORDER BY ${orderBy}
    `;

    const { rows } = await pool.query(sql, params);
    return res.json({ auctions: rows.map(formatAuctionRow) });
  } catch (err) {
    console.error('[auctions] List error:', err.message);
    return res.status(500).json({ error: 'Failed to load auctions' });
  }
});

// ── GET /api/auctions/mine — Seller's own listings ─────────────────────
router.get('/mine', requireAuth, async (req, res) => {
  try {
    const hasBids = await bidsTableExists();
    const bidColumns = hasBids
      ? `(SELECT MAX(b.amount) FROM bids b WHERE b.auction_id = a.id) AS current_bid,
         (SELECT COUNT(*)::int FROM bids b WHERE b.auction_id = a.id) AS total_bids`
      : `NULL::numeric AS current_bid,
         0::int AS total_bids`;

    const { rows } = await pool.query(
      `SELECT
         a.*,
         u.name AS seller_name,
         u.campus_id AS seller_campus_id,
         wu.name AS winner_name,
         wu.campus_id AS winner_campus_id,
         ${bidColumns},
         COALESCE(
           (
             SELECT json_agg(
               json_build_object('id', ai.id, 'auction_id', ai.auction_id, 'image_url', ai.image_url)
               ORDER BY ai.id
             )
             FROM auction_images ai
             WHERE ai.auction_id = a.id
           ),
           '[]'::json
         ) AS images
       FROM auctions a
       JOIN users u ON u.id = a.seller_id
       LEFT JOIN users wu ON wu.id = a.winner_id
       WHERE a.seller_id = $1
       ORDER BY a.created_at DESC`,
      [req.user.id]
    );

    return res.json({ auctions: rows.map(formatAuctionRow) });
  } catch (err) {
    console.error('[auctions] Mine error:', err.message);
    return res.status(500).json({ error: 'Failed to load your listings' });
  }
});

// ── GET /api/auctions/won — Auctions won by the authenticated user ─────
router.get('/won', requireAuth, async (req, res) => {
  try {
    const hasBids = await bidsTableExists();
    const bidColumns = hasBids
      ? `(SELECT MAX(b.amount) FROM bids b WHERE b.auction_id = a.id) AS current_bid,
         (SELECT COUNT(*)::int FROM bids b WHERE b.auction_id = a.id) AS total_bids`
      : `NULL::numeric AS current_bid,
         0::int AS total_bids`;

    const { rows } = await pool.query(
      `SELECT
         a.*,
         u.name AS seller_name,
         u.campus_id AS seller_campus_id,
         u.email AS seller_email,
         wu.name AS winner_name,
         wu.campus_id AS winner_campus_id,
         ${bidColumns},
         COALESCE(
           (
             SELECT json_agg(
               json_build_object('id', ai.id, 'auction_id', ai.auction_id, 'image_url', ai.image_url)
               ORDER BY ai.id
             )
             FROM auction_images ai
             WHERE ai.auction_id = a.id
           ),
           '[]'::json
         ) AS images
       FROM auctions a
       JOIN users u ON u.id = a.seller_id
       LEFT JOIN users wu ON wu.id = a.winner_id
       WHERE a.winner_id = $1
         AND a.status NOT IN ('DRAFT', 'LIVE', 'CANCELLED', 'UNSOLD')
       ORDER BY a.closes_at DESC`,
      [req.user.id]
    );

    return res.json({ auctions: rows.map(formatAuctionRow) });
  } catch (err) {
    console.error('[auctions] Won error:', err.message);
    return res.status(500).json({ error: 'Failed to load won auctions' });
  }
});

// ── GET /api/auctions/:id — Single auction details ─────────────────────
router.get('/:id', async (req, res) => {
  try {
    const auction = await fetchAuctionById(req.params.id);
    if (!auction) {
      return res.status(404).json({ error: 'Auction not found' });
    }
    return res.json({ auction });
  } catch (err) {
    if (err.code === '22P02') {
      return res.status(404).json({ error: 'Auction not found' });
    }
    console.error('[auctions] Detail error:', err.message);
    return res.status(500).json({ error: 'Failed to load auction' });
  }
});

// ── PATCH /api/auctions/:id — Edit listing (PLAN.md rules) ─────────────
router.patch('/:id', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: existingRows } = await client.query(
      'SELECT * FROM auctions WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );

    if (existingRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Auction not found' });
    }

    const existing = existingRows[0];

    if (String(existing.seller_id) !== String(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only edit your own listings' });
    }

    if (!EDITABLE_STATUSES.has(existing.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Auction cannot be edited once it has ended or been closed',
      });
    }

    let bidCount = 0;
    if (await bidsTableExists(client)) {
      const { rows: bidRows } = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM bids WHERE auction_id = $1',
        [existing.id]
      );
      bidCount = bidRows[0]?.cnt ?? 0;
    }

    const hasBids = bidCount > 0;
    const {
      title,
      category,
      description,
      condition,
      starting_price,
      min_increment,
      closes_at,
      status,
      images,
    } = req.body;

    const { urls: imageUrls, error: imageError } = validateImages(images);
    if (imageError) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: imageError });
    }

    if (hasBids) {
      // After first bid: only description and photos may be edited; closing time cannot be shortened.
      const restrictedChanges = [];
      if (title !== undefined && title.trim() !== existing.title) restrictedChanges.push('title');
      if (category !== undefined && category !== existing.category) restrictedChanges.push('category');
      if (condition !== undefined && condition !== existing.condition) restrictedChanges.push('condition');
      if (starting_price !== undefined && Number(starting_price) !== Number(existing.starting_price)) {
        restrictedChanges.push('starting_price');
      }
      if (min_increment !== undefined && Number(min_increment) !== Number(existing.min_increment)) {
        restrictedChanges.push('min_increment');
      }
      if (status !== undefined && status !== existing.status) restrictedChanges.push('status');

      if (restrictedChanges.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `After bids are placed, only description and photos may be edited (cannot change: ${restrictedChanges.join(', ')})`,
        });
      }

      if (closes_at !== undefined) {
        const nextCloses = new Date(closes_at);
        const currentCloses = new Date(existing.closes_at);
        if (Number.isNaN(nextCloses.getTime())) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Invalid closing date/time' });
        }
        if (nextCloses.getTime() < currentCloses.getTime()) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Closing time cannot be shortened after bids are placed' });
        }
        if (nextCloses.getTime() !== currentCloses.getTime()) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Closing time cannot be changed after bids are placed' });
        }
      }

      const nextDesc = description !== undefined ? String(description).trim() : existing.description;
      if (!nextDesc || nextDesc.length > MAX_DESC) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Description must be 1-${MAX_DESC} characters` });
      }

      await client.query('UPDATE auctions SET description = $1 WHERE id = $2', [
        nextDesc,
        existing.id,
      ]);

      if (imageUrls !== undefined) {
        await client.query('DELETE FROM auction_images WHERE auction_id = $1', [existing.id]);
        for (const url of imageUrls) {
          await client.query(
            'INSERT INTO auction_images (auction_id, image_url) VALUES ($1, $2)',
            [existing.id, url]
          );
        }
      }

      console.info(
        `[auctions] Post-bid edit on ${existing.id} by user ${req.user.id} (${bidCount} bids exist)`
      );
    } else {
      // Before any bid: all listing fields may be edited
      const nextTitle = title !== undefined ? String(title).trim() : existing.title;
      const nextCategory = category !== undefined ? category : existing.category;
      const nextCondition = condition !== undefined ? condition : existing.condition;
      const nextDesc = description !== undefined ? String(description).trim() : existing.description;
      const nextStart = starting_price !== undefined ? Number(starting_price) : Number(existing.starting_price);
      const nextInc = min_increment !== undefined ? Number(min_increment) : Number(existing.min_increment);
      const nextCloses = closes_at !== undefined ? new Date(closes_at) : new Date(existing.closes_at);
      const nextStatus = status !== undefined ? status : existing.status;

      const errors = [];
      if (!nextTitle || nextTitle.length > MAX_TITLE) errors.push(`Title must be 1-${MAX_TITLE} characters`);
      if (!VALID_CATEGORIES.has(nextCategory)) errors.push('Valid category is required');
      if (!VALID_CONDITIONS.has(nextCondition)) errors.push('Valid condition is required');
      if (!nextDesc || nextDesc.length > MAX_DESC) errors.push(`Description must be 1-${MAX_DESC} characters`);
      if (!Number.isFinite(nextStart) || nextStart <= 0) errors.push('Starting price must be greater than 0');
      if (!Number.isFinite(nextInc) || nextInc <= 0) errors.push('Minimum increment must be greater than 0');
      if (Number.isNaN(nextCloses.getTime())) {
        errors.push('Valid closing date/time is required');
      } else if (closes_at !== undefined && nextCloses.getTime() <= Date.now()) {
        errors.push('Closing time must be in the future');
      }
      if (!EDITABLE_STATUSES.has(nextStatus)) {
        errors.push('Status can only be set to DRAFT or LIVE here');
      }

      if (errors.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: errors[0], errors });
      }

      await client.query(
        `UPDATE auctions
         SET title = $1,
             category = $2,
             description = $3,
             condition = $4,
             starting_price = $5,
             min_increment = $6,
             closes_at = $7,
             status = $8
         WHERE id = $9`,
        [
          nextTitle,
          nextCategory,
          nextDesc,
          nextCondition,
          nextStart.toFixed(2),
          nextInc.toFixed(2),
          nextCloses.toISOString(),
          nextStatus,
          existing.id,
        ]
      );

      if (imageUrls !== undefined) {
        await client.query('DELETE FROM auction_images WHERE auction_id = $1', [existing.id]);
        for (const url of imageUrls) {
          await client.query(
            'INSERT INTO auction_images (auction_id, image_url) VALUES ($1, $2)',
            [existing.id, url]
          );
        }
      }
    }

    const updated = await fetchAuctionById(existing.id, client);
    await client.query('COMMIT');
    return res.json({ auction: updated });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '22P02') {
      return res.status(404).json({ error: 'Auction not found' });
    }
    console.error('[auctions] Update error:', err.message);
    return res.status(500).json({ error: 'Failed to update listing' });
  } finally {
    client.release();
  }
});

// ── POST /api/auctions/:id/cancel — Cancel listing ─────────────────────
router.post('/:id/cancel', requireAuth, async (req, res) => {
  const reason = typeof req.body?.cancel_reason === 'string' ? req.body.cancel_reason.trim() : '';

  if (!reason) {
    return res.status(400).json({ error: 'A cancellation reason is required' });
  }
  if (reason.length > MAX_CANCEL_REASON) {
    return res.status(400).json({ error: `Cancellation reason must be at most ${MAX_CANCEL_REASON} characters` });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT * FROM auctions WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Auction not found' });
    }

    const existing = rows[0];

    if (String(existing.seller_id) !== String(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only cancel your own listings' });
    }

    if (!EDITABLE_STATUSES.has(existing.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Only DRAFT or LIVE auctions can be cancelled',
      });
    }

    await client.query(
      `UPDATE auctions
       SET status = 'CANCELLED',
           cancel_reason = $1,
           cancelled_at = NOW()
       WHERE id = $2`,
      [reason, existing.id]
    );

    const updated = await fetchAuctionById(existing.id, client);
    await client.query('COMMIT');
    return res.json({ auction: updated });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '22P02') {
      return res.status(404).json({ error: 'Auction not found' });
    }
    console.error('[auctions] Cancel error:', err.message);
    return res.status(500).json({ error: 'Failed to cancel listing' });
  } finally {
    client.release();
  }
});

export default router;
