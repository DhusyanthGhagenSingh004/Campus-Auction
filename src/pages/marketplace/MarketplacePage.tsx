import { Loader2, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import AuctionCard from '../../components/auction/AuctionCard';
import { ApiError, auctionsApi, type AuctionFilters } from '../../lib/api';
import type { Auction, Category, ItemCondition } from '../../types';

const categories: (Category | 'All')[] = [
  'All',
  'Cycle',
  'Calculator',
  'Books',
  'Electronics',
  'Furniture',
  'Sports',
  'Other',
];

const conditions: (ItemCondition | 'All')[] = ['All', 'Like New', 'Good', 'Fair', 'Poor'];

type SortOption = NonNullable<AuctionFilters['sort']>;

export default function MarketplacePage() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<Category | 'All'>('All');
  const [condition, setCondition] = useState<ItemCondition | 'All'>('All');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState<SortOption>('closing_soon');

  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Debounce keyword search so we don't fire a query on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;

    async function fetchAuctions() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError('');

      try {
        const data = await auctionsApi.list({
          search: debouncedSearch || undefined,
          category: activeCategory,
          condition,
          minPrice: minPrice || undefined,
          maxPrice: maxPrice || undefined,
          sort,
        });
        if (!cancelled) setAuctions(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load auctions');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchAuctions();

    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, activeCategory, condition, minPrice, maxPrice, sort]);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
        {/* Search & primary filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-surface-400"
            />
            <input
              id="marketplace-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items (e.g., cycle, calculator, books...)"
              className="w-full rounded-xl border border-surface-300 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
            />
          </div>
          <select
            id="marketplace-category-select"
            className="rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
            value={activeCategory}
            onChange={(e) => setActiveCategory(e.target.value as Category | 'All')}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>
          <select
            id="marketplace-sort-select"
            className="rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortOption)}
          >
            <option value="closing_soon">Closing Soon</option>
            <option value="newest">Newest First</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>

        {/* Secondary filters: condition & price range */}
        <div className="flex flex-wrap items-center gap-3 mb-6">
          <div className="flex items-center gap-1.5 text-xs font-medium text-surface-500">
            <SlidersHorizontal size={14} />
            Filters:
          </div>
          <select
            id="marketplace-condition-select"
            value={condition}
            onChange={(e) => setCondition(e.target.value as ItemCondition | 'All')}
            className="rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs outline-none transition focus:border-primary-500"
          >
            {conditions.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'Any Condition' : c}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              placeholder="Min ₹"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              className="w-24 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs outline-none transition focus:border-primary-500"
            />
            <span className="text-xs text-surface-400">–</span>
            <input
              type="number"
              min="0"
              placeholder="Max ₹"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="w-24 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs outline-none transition focus:border-primary-500"
            />
          </div>
        </div>

        {/* Category pills */}
        <div className="flex flex-wrap gap-2 mb-8">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setActiveCategory(c)}
              className={`rounded-full px-4 py-2 text-sm font-medium transition-all ${
                activeCategory === c
                  ? 'bg-primary-500 text-white shadow-md shadow-primary-500/25'
                  : 'bg-white text-surface-600 border border-surface-200 hover:border-primary-300 hover:text-primary-600'
              }`}
            >
              {c === 'All' ? 'All' : c}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-6 rounded-xl bg-danger-500/10 px-5 py-4 text-sm text-danger-600">
            {error}
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-20 text-surface-400">
            <Loader2 size={28} className="animate-spin" />
          </div>
        ) : auctions.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 stagger-children">
            {auctions.map((a) => (
              <AuctionCard key={a.id} auction={a} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-surface-400">
            <Search size={48} className="mb-4 opacity-40" />
            <p className="text-lg font-medium">No auctions found</p>
            <p className="text-sm">Try a different search term or filter</p>
          </div>
        )}
      </div>
    </div>
  );
}
