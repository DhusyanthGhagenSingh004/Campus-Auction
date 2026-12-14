import { Server } from 'socket.io';
import { COOKIE_NAME, verifyAuthToken } from './middleware/auth.js';
import { isValidUuid } from './utils/uuid.js';

let io = null;

/** Parse a specific cookie value from a raw HTTP Cookie header string. */
function getCookieFromHeader(cookieHeader, name) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

/**
 * Initialize Socket.IO on the given HTTP server.
 * Clients join/leave per-auction rooms named `auction:<auctionId>`.
 * Authenticated clients automatically join their personal `user:<userId>` room.
 */
export function initSocket(httpServer, clientUrl) {
  io = new Server(httpServer, {
    cors: {
      origin: clientUrl,
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    const token = getCookieFromHeader(socket.handshake.headers?.cookie, COOKIE_NAME);
    const payload = verifyAuthToken(token);
    if (payload?.sub && isValidUuid(payload.sub)) {
      socket.join(`user:${payload.sub}`);
    }

    socket.on('join_auction', (auctionId) => {
      if (isValidUuid(auctionId)) {
        socket.join(`auction:${auctionId}`);
      }
    });

    socket.on('leave_auction', (auctionId) => {
      if (isValidUuid(auctionId)) {
        socket.leave(`auction:${auctionId}`);
      }
    });
  });

  return io;
}

/** Return the initialized Socket.IO server instance, or null if not yet initialized. */
export function getIO() {
  return io;
}

/** Emit a `new_bid` event to everyone subscribed to `auction:<auctionId>`. */
export function emitNewBid(auctionId, payload) {
  if (!io || !isValidUuid(auctionId)) return;
  io.to(`auction:${auctionId}`).emit('new_bid', payload);
}

/** Emit an `auction_ended` event to everyone subscribed to `auction:<auctionId>`. */
export function emitAuctionEnded(auctionId, payload) {
  if (!io || !isValidUuid(auctionId)) return;
  io.to(`auction:${auctionId}`).emit('auction_ended', payload);
}

/** Emit a `notification` event to a specific user's personal `user:<userId>` room. */
export function emitNotification(userId, notification) {
  if (!io || !isValidUuid(userId)) return;
  io.to(`user:${userId}`).emit('notification', notification);
}
