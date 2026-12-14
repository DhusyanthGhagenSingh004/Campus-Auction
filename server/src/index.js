import http from 'node:http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { validateEnv, env } from './config/env.js';
import pool, { closePool } from './config/db.js';
import { initSocket } from './socket.js';
import { startAuctionCloser, stopAuctionCloser } from './jobs/auctionCloser.js';
import authRoutes from './routes/auth.js';
import auctionRoutes from './routes/auctions.js';
import bidRoutes, { myBidsRouter } from './routes/bids.js';
import notificationRoutes from './routes/notifications.js';
import uploadRoutes from './routes/upload.js';

// ── Validate environment before anything else ──────────────────────────
validateEnv();

const app = express();

// Trust first proxy (required for accurate IP rate-limiting & secure cookies behind Render)
app.set('trust proxy', 1);

// ── 1. CORS — exact origin, credentials allowed ───────────────────────
app.use(cors({
  origin: env.CLIENT_URL,
  credentials: true,
}));

// ── 2. Body parsing ───────────────────────────────────────────────────
app.use(express.json());

// ── 3. Cookie parsing ─────────────────────────────────────────────────
app.use(cookieParser());

// ── 4. API routes ─────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/auctions', auctionRoutes);
app.use('/api/auctions/:id/bids', bidRoutes);
app.use('/api/bids', myBidsRouter);
app.use('/api/notifications', notificationRoutes);
app.use('/api/upload', uploadRoutes);

// ── 5. Health endpoint (preserved) ────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

// ── 6. Centralized error handler ──────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Image size must not exceed 5 MB'
        : err.message;
    return res.status(400).json({ error: message });
  }
  if (err.status === 400) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[server] Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start server ──────────────────────────────────────────────────────
const PORT = env.PORT;
const server = http.createServer(app);
const io = initSocket(server, env.CLIENT_URL);

server.listen(PORT, () => {
  console.log(`[server] Campus Auction API running on http://localhost:${PORT}`);
  console.log(`[server] Health check: http://localhost:${PORT}/api/health`);
  console.log(`[server] CORS origin:  ${env.CLIENT_URL}`);
  startAuctionCloser();
});

// ── Graceful shutdown ─────────────────────────────────────────────────
async function shutdown(signal) {
  console.log(`\n[server] ${signal} received — shutting down...`);
  stopAuctionCloser();
  io.close();
  server.close(async () => {
    await closePool();
    console.log('[server] Goodbye.');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export default app;
