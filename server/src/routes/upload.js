import { Router } from 'express';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

const BUCKET_NAME = 'auction-images';
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

let supabaseClient = null;

/** Lazily initialize the Supabase client from environment variables. */
function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;
  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    return null;
  }

  supabaseClient = createClient(url, key);
  return supabaseClient;
}

/** Sanitize an uploaded filename into a storage-safe segment. */
function sanitizeFilename(originalname) {
  const base = (originalname || 'image').split(/[/\\]/).pop() || 'image';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'image';
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const err = new Error('Only JPEG, PNG, WebP, and GIF images are allowed');
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

// ── POST /api/upload/image — Upload an auction image to Supabase Storage ──
router.post('/image', requireAuth, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Image file is required' });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    console.error('[upload] Supabase credentials are not configured');
    return res.status(500).json({ error: 'Image storage is not configured' });
  }

  const sanitizedFilename = sanitizeFilename(req.file.originalname);
  const filePath = `${req.user.id}/${Date.now()}-${sanitizedFilename}`;

  try {
    const { error: uploadError } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(filePath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });

    if (uploadError) {
      console.error('[upload] Supabase storage error:', uploadError.message);
      return res.status(500).json({ error: 'Failed to upload image' });
    }

    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(filePath);
    return res.status(201).json({ url: data.publicUrl });
  } catch (err) {
    console.error('[upload] Unexpected error:', err.message);
    return res.status(500).json({ error: 'Failed to upload image' });
  }
});

export default router;
