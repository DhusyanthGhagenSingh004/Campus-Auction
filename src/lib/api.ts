import type {
  AppNotification,
  Auction,
  AuctionImage,
  AuctionStatus,
  Bid,
  Category,
  ItemCondition,
  NotificationType,
} from '../types';

/**
 * Centralized API client.
 * In dev mode, Vite proxies /api/* to the Express backend.
 * In production, set VITE_API_URL to the backend origin.
 */
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

interface ApiOptions extends RequestInit {
  json?: unknown;
}

class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, data: Record<string, unknown>) {
    super((data.error as string) || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { json, headers: extraHeaders, ...rest } = opts;

  const headers: Record<string, string> = {
    ...(extraHeaders as Record<string, string>),
  };

  let body = rest.body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers,
    body,
    credentials: 'include', // send HttpOnly cookies
  });

  // 204 No Content
  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(res.status, data);
  }

  return data as T;
}

// ── Auth API ───────────────────────────────────────────────────────────
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  campusId: string;
}

interface RawAuthResponse {
  user: { id: string; name: string; email: string; campus_id: string };
}

interface AuthResponse {
  user: AuthUser;
}

/** Map snake_case DB fields to camelCase frontend fields */
function mapUser(raw: RawAuthResponse): AuthResponse {
  return {
    user: {
      id: raw.user.id,
      name: raw.user.name,
      email: raw.user.email,
      campusId: raw.user.campus_id,
    },
  };
}

export const authApi = {
  async register(data: { name: string; email: string; password: string; campus_id: string }) {
    const raw = await request<RawAuthResponse>('/api/auth/register', {
      method: 'POST',
      json: data,
    });
    return mapUser(raw);
  },

  async login(data: { email: string; password: string }) {
    const raw = await request<RawAuthResponse>('/api/auth/login', {
      method: 'POST',
      json: data,
    });
    return mapUser(raw);
  },

  logout() {
    return request('/api/auth/logout', { method: 'POST' });
  },

  async me() {
    const raw = await request<RawAuthResponse>('/api/auth/me');
    return mapUser(raw);
  },
};

// ── Auctions API ───────────────────────────────────────────────────────
interface RawAuctionImage {
  id: string;
  auction_id: string;
  image_url: string;
}

export interface RawAuction {
  id: string;
  seller_id: string;
  seller_name: string | null;
  seller_campus_id?: string | null;
  seller_email?: string | null;
  winner_id?: string | null;
  winner_name?: string | null;
  winner_campus_id?: string | null;
  title: string;
  category: Category;
  description: string;
  condition: ItemCondition;
  starting_price: number | string;
  min_increment: number | string;
  closes_at: string;
  status: AuctionStatus;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  created_at?: string;
  current_bid?: number | string | null;
  total_bids?: number | string;
  images?: RawAuctionImage[];
}

function mapAuctionImage(img: RawAuctionImage): AuctionImage {
  return {
    id: String(img.id),
    auctionId: String(img.auction_id),
    imageUrl: img.image_url,
  };
}

export function mapAuction(raw: RawAuction): Auction {
  return {
    id: raw.id != null ? String(raw.id) : '',
    sellerId: raw.seller_id != null ? String(raw.seller_id) : '',
    sellerName: raw.seller_name ?? 'Unknown Seller',
    sellerCampusId: raw.seller_campus_id ?? undefined,
    sellerEmail: raw.seller_email ?? undefined,
    winnerId: raw.winner_id != null ? String(raw.winner_id) : undefined,
    winnerName: raw.winner_name ?? undefined,
    winnerCampusId: raw.winner_campus_id ?? undefined,
    title: raw.title,
    category: raw.category,
    description: raw.description,
    condition: raw.condition,
    startingPrice: Number(raw.starting_price),
    minIncrement: Number(raw.min_increment),
    closesAt: raw.closes_at,
    status: raw.status,
    cancelReason: raw.cancel_reason ?? undefined,
    cancelledAt: raw.cancelled_at ?? undefined,
    createdAt: raw.created_at,
    currentBid: raw.current_bid != null ? Number(raw.current_bid) : undefined,
    totalBids: Number(raw.total_bids ?? 0),
    images: (raw.images ?? []).map(mapAuctionImage),
  };
}

export interface AuctionFilters {
  search?: string;
  category?: string;
  condition?: string;
  minPrice?: string | number;
  maxPrice?: string | number;
  sort?: 'newest' | 'closing_soon' | 'price_asc' | 'price_desc';
  status?: string;
}

export interface CreateAuctionPayload {
  title: string;
  category: Category;
  condition: ItemCondition;
  description: string;
  starting_price: number;
  min_increment: number;
  closes_at: string;
  status?: 'LIVE' | 'DRAFT';
  images?: string[];
}

export type UpdateAuctionPayload = Partial<CreateAuctionPayload>;

export const auctionsApi = {
  async list(filters: AuctionFilters = {}): Promise<Auction[]> {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.category && filters.category !== 'All') params.set('category', filters.category);
    if (filters.condition && filters.condition !== 'All') params.set('condition', filters.condition);
    if (filters.minPrice !== undefined && filters.minPrice !== '') {
      params.set('minPrice', String(filters.minPrice));
    }
    if (filters.maxPrice !== undefined && filters.maxPrice !== '') {
      params.set('maxPrice', String(filters.maxPrice));
    }
    if (filters.sort) params.set('sort', filters.sort);
    if (filters.status) params.set('status', filters.status);

    const qs = params.toString();
    const res = await request<{ auctions: RawAuction[] }>(`/api/auctions${qs ? `?${qs}` : ''}`);
    return res.auctions.map(mapAuction);
  },

  async mine(): Promise<Auction[]> {
    const res = await request<{ auctions: RawAuction[] }>('/api/auctions/mine');
    return res.auctions.map(mapAuction);
  },

  async getWon(): Promise<Auction[]> {
    const res = await request<{ auctions: RawAuction[] }>('/api/auctions/won');
    return res.auctions.map(mapAuction);
  },

  async getById(id: string): Promise<Auction> {
    const res = await request<{ auction: RawAuction }>(`/api/auctions/${encodeURIComponent(id)}`);
    return mapAuction(res.auction);
  },

  async create(payload: CreateAuctionPayload): Promise<Auction> {
    const res = await request<{ auction: RawAuction }>('/api/auctions', {
      method: 'POST',
      json: payload,
    });
    return mapAuction(res.auction);
  },

  async update(id: string, payload: UpdateAuctionPayload): Promise<Auction> {
    const res = await request<{ auction: RawAuction }>(`/api/auctions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: payload,
    });
    return mapAuction(res.auction);
  },

  async cancel(id: string, cancelReason: string): Promise<Auction> {
    const res = await request<{ auction: RawAuction }>(`/api/auctions/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      json: { cancel_reason: cancelReason },
    });
    return mapAuction(res.auction);
  },
};

// ── Bids API ───────────────────────────────────────────────────────────
export interface RawBid {
  id: number | string;
  auction_id: string;
  bidder_id: string;
  bidder_name?: string | null;
  bidder_campus_id?: string | null;
  amount: number | string;
  created_at: string;
}

export function mapBid(raw: RawBid): Bid {
  return {
    id: String(raw.id),
    auctionId: String(raw.auction_id),
    bidderId: String(raw.bidder_id),
    bidderName: raw.bidder_name ?? 'Unknown Bidder',
    bidderCampusId: raw.bidder_campus_id ?? undefined,
    amount: Number(raw.amount),
    createdAt: raw.created_at,
  };
}

export type MyBidStatus = 'WINNING' | 'OUTBID' | 'WON' | 'LOST';

export interface RawMyBidItem {
  auction_id: string;
  title: string;
  category: Category;
  condition: ItemCondition;
  starting_price: number | string;
  min_increment: number | string;
  current_bid?: number | string | null;
  total_bids?: number | string;
  closes_at: string;
  status: AuctionStatus;
  winner_id?: string | null;
  seller_id: string;
  seller_name?: string | null;
  seller_campus_id?: string | null;
  image_url?: string | null;
  my_highest_bid: number | string;
  my_bid_count?: number | string;
  my_last_bid_at: string;
  bid_status: MyBidStatus;
}

export interface MyBidItem {
  auctionId: string;
  title: string;
  category: Category;
  condition: ItemCondition;
  startingPrice: number;
  minIncrement: number;
  currentBid?: number;
  totalBids: number;
  closesAt: string;
  status: AuctionStatus;
  winnerId?: string;
  sellerId: string;
  sellerName: string;
  sellerCampusId?: string;
  imageUrl?: string;
  myHighestBid: number;
  myBidCount: number;
  myLastBidAt: string;
  bidStatus: MyBidStatus;
}

export function mapMyBidItem(raw: RawMyBidItem): MyBidItem {
  return {
    auctionId: String(raw.auction_id),
    title: raw.title,
    category: raw.category,
    condition: raw.condition,
    startingPrice: Number(raw.starting_price),
    minIncrement: Number(raw.min_increment),
    currentBid: raw.current_bid != null ? Number(raw.current_bid) : undefined,
    totalBids: Number(raw.total_bids ?? 0),
    closesAt: raw.closes_at,
    status: raw.status,
    winnerId: raw.winner_id != null ? String(raw.winner_id) : undefined,
    sellerId: raw.seller_id != null ? String(raw.seller_id) : '',
    sellerName: raw.seller_name ?? 'Unknown Seller',
    sellerCampusId: raw.seller_campus_id ?? undefined,
    imageUrl: raw.image_url ?? undefined,
    myHighestBid: Number(raw.my_highest_bid),
    myBidCount: Number(raw.my_bid_count ?? 0),
    myLastBidAt: raw.my_last_bid_at,
    bidStatus: raw.bid_status,
  };
}

export const bidsApi = {
  async list(auctionId: string): Promise<Bid[]> {
    const res = await request<{ bids: RawBid[] }>(
      `/api/auctions/${encodeURIComponent(auctionId)}/bids`
    );
    return res.bids.map(mapBid);
  },

  async getMyBids(): Promise<MyBidItem[]> {
    const res = await request<{ bids: RawMyBidItem[] }>('/api/bids/my');
    return res.bids.map(mapMyBidItem);
  },

  async place(auctionId: string, amount: number): Promise<{ bid: Bid; auction: Auction }> {
    const res = await request<{ bid: RawBid; auction: RawAuction }>(
      `/api/auctions/${encodeURIComponent(auctionId)}/bids`,
      {
        method: 'POST',
        json: { amount },
      }
    );
    return {
      bid: mapBid(res.bid),
      auction: mapAuction(res.auction),
    };
  },
};

export interface RawNotification {
  id: string;
  user_id: string;
  auction_id?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export function mapNotification(raw: RawNotification): AppNotification {
  return {
    id: String(raw.id),
    userId: String(raw.user_id),
    auctionId: raw.auction_id != null ? String(raw.auction_id) : undefined,
    type: raw.type,
    title: raw.title,
    message: raw.message,
    isRead: Boolean(raw.is_read),
    createdAt: raw.created_at,
  };
}

export const notificationsApi = {
  async list(): Promise<{ notifications: AppNotification[]; unreadCount: number }> {
    const res = await request<{ notifications: RawNotification[]; unread_count: number }>(
      '/api/notifications'
    );
    return {
      notifications: res.notifications.map(mapNotification),
      unreadCount: Number(res.unread_count ?? 0),
    };
  },

  async markAsRead(id: string): Promise<AppNotification> {
    const res = await request<{ notification: RawNotification }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH' }
    );
    return mapNotification(res.notification);
  },

  async markAllAsRead(): Promise<{ updated: number; unreadCount: number }> {
    const res = await request<{ updated: number; unread_count: number }>(
      '/api/notifications/read-all',
      { method: 'PATCH' }
    );
    return {
      updated: Number(res.updated ?? 0),
      unreadCount: Number(res.unread_count ?? 0),
    };
  },
};

// ── Upload API ─────────────────────────────────────────────────────────
export const uploadApi = {
  async uploadImage(file: File): Promise<{ url: string }> {
    const formData = new FormData();
    formData.append('image', file);

    const res = await fetch(`${BASE}/api/upload/image`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new ApiError(res.status, data);
    }

    return data as { url: string };
  },
};

export { ApiError };
export default request;
