-- Campus Auction — Complete Database Schema (All 6 Tables)
-- Run in Supabase SQL Editor. All timestamps are stored in UTC (TIMESTAMPTZ).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  campus_id TEXT NOT NULL CONSTRAINT chk_users_campus_id CHECK (
    campus_id IN ('Kamban', 'Ponar', 'Sankar', 'Elango')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- If public.users already existed before hostel validation, enforce it for new/updated rows
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_campus_id'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT chk_users_campus_id
      CHECK (campus_id IN ('Kamban', 'Ponar', 'Sankar', 'Elango')) NOT VALID;
  END IF;
END $$;

-- 2. Auctions
CREATE TABLE IF NOT EXISTS public.auctions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  condition TEXT NOT NULL,
  starting_price NUMERIC(10, 2) NOT NULL CHECK (starting_price > 0),
  min_increment NUMERIC(10, 2) NOT NULL CHECK (min_increment > 0),
  closes_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'LIVE' CHECK (
    status IN (
      'DRAFT',
      'LIVE',
      'ENDED',
      'AWAITING_SELLER_DECISION',
      'RESERVED',
      'COMPLETED',
      'UNSOLD',
      'REJECTED',
      'CANCELLED',
      'FAILED_PICKUP'
    )
  ),
  cancel_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  winner_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent migration for existing databases created before Phase 4
ALTER TABLE public.auctions
  ADD COLUMN IF NOT EXISTS winner_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

-- 3. Auction Images
CREATE TABLE IF NOT EXISTS public.auction_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id UUID NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL
);

-- 4. Bids (append-only; BIGSERIAL id used for deterministic tie-breaking)
CREATE TABLE IF NOT EXISTS public.bids (
  id BIGSERIAL PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  bidder_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Sales (one sale record per auction enforced via UNIQUE on auction_id)
CREATE TABLE IF NOT EXISTS public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id UUID NOT NULL UNIQUE REFERENCES public.auctions(id) ON DELETE CASCADE,
  winner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  winning_amount NUMERIC(10, 2) NOT NULL CHECK (winning_amount > 0),
  seller_decision TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    seller_decision IN ('PENDING', 'APPROVED', 'REJECTED')
  ),
  handover_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    handover_status IN ('PENDING', 'CONFIRMED', 'FAILED')
  ),
  outcome TEXT CHECK (
    outcome IN ('COMPLETED', 'REJECTED', 'CANCELLED', 'FAILED_PICKUP')
  ),
  handover_confirmed_by_seller_at TIMESTAMPTZ,
  handover_confirmed_by_buyer_at TIMESTAMPTZ,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  auction_id UUID REFERENCES public.auctions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CONSTRAINT chk_notifications_type CHECK (
    type IN ('OUTBID', 'AUCTION_WON', 'AUCTION_SOLD', 'AUCTION_UNSOLD')
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent migration for existing databases created before Phase 5
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_notifications_type'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_type
      CHECK (type IN ('OUTBID', 'AUCTION_WON', 'AUCTION_SOLD', 'AUCTION_UNSOLD')) NOT VALID;
  END IF;
END $$;

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_auctions_seller_id ON public.auctions(seller_id);
CREATE INDEX IF NOT EXISTS idx_auctions_winner_id ON public.auctions(winner_id);
CREATE INDEX IF NOT EXISTS idx_auctions_status_closes_at ON public.auctions(status, closes_at);
CREATE INDEX IF NOT EXISTS idx_auction_images_auction_id ON public.auction_images(auction_id);
CREATE INDEX IF NOT EXISTS idx_bids_auction_id_created ON public.bids(auction_id, amount DESC, created_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_bids_bidder_id ON public.bids(bidder_id);
CREATE INDEX IF NOT EXISTS idx_sales_winner_id ON public.sales(winner_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_is_read ON public.notifications(user_id, is_read);