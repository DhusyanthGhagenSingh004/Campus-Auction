import { ArrowLeft, ImagePlus, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Sidebar from '../../components/layout/Sidebar';
import { ApiError, auctionsApi, uploadApi } from '../../lib/api';
import type { Category, ItemCondition } from '../../types';

const categories: Category[] = ['Cycle', 'Calculator', 'Books', 'Electronics', 'Furniture', 'Sports', 'Other'];
const conditions: ItemCondition[] = ['Like New', 'Good', 'Fair', 'Poor'];
const MAX_PHOTOS = 5;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

type PhotoItem =
  | { kind: 'existing'; url: string }
  | { kind: 'new'; file: File; previewUrl: string };

/** Convert an ISO timestamp to `YYYY-MM-DDTHH:mm` in the user's local timezone for datetime-local inputs. */
function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreateListingPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [loadingInitial, setLoadingInitial] = useState(isEdit);
  const [hasBids, setHasBids] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('Calculator');
  const [condition, setCondition] = useState<ItemCondition>('Good');
  const [description, setDescription] = useState('');
  const [startingPrice, setStartingPrice] = useState('');
  const [minIncrement, setMinIncrement] = useState('');
  const [closingDate, setClosingDate] = useState('');
  const [status, setStatus] = useState<'LIVE' | 'DRAFT'>('LIVE');
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const photosRef = useRef<PhotoItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    return () => {
      for (const item of photosRef.current) {
        if (item.kind === 'new') {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    const auctionId = id;
    let cancelled = false;

    async function fetchListing() {
      await Promise.resolve();
      if (cancelled) return;
      setLoadingInitial(true);
      setError('');

      try {
        const auction = await auctionsApi.getById(auctionId);
        if (cancelled) return;
        setTitle(auction.title);
        setCategory(auction.category);
        setCondition(auction.condition);
        setDescription(auction.description);
        setStartingPrice(String(auction.startingPrice));
        setMinIncrement(String(auction.minIncrement));
        setClosingDate(toLocalInputValue(auction.closesAt));
        setStatus(auction.status === 'DRAFT' ? 'DRAFT' : 'LIVE');
        setPhotos(auction.images.map((img) => ({ kind: 'existing', url: img.imageUrl })));
        setHasBids(auction.totalBids > 0);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load listing');
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    }

    fetchListing();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const added: PhotoItem[] = [];
    let validationError = '';

    for (const file of files) {
      if (photos.length + added.length >= MAX_PHOTOS) {
        validationError = `You can upload at most ${MAX_PHOTOS} photos`;
        break;
      }
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        validationError = 'Only JPEG, PNG, WebP, and GIF images are allowed';
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        validationError = 'Each image must be 5 MB or smaller';
        continue;
      }
      added.push({
        kind: 'new',
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
    }
    setError(validationError);
  };

  const removePhoto = (idx: number) => {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target?.kind === 'new') {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!title.trim() || !description.trim() || !startingPrice || !minIncrement || !closingDate) {
      setError('Please fill in all required fields');
      return;
    }

    const closesIso = new Date(closingDate).toISOString();

    setSubmitting(true);
    try {
      const nextPhotos = [...photos];
      const uploadedUrls: string[] = [];

      for (let i = 0; i < nextPhotos.length; i++) {
        const item = nextPhotos[i];
        if (item.kind === 'existing') {
          uploadedUrls.push(item.url);
        } else {
          const { url } = await uploadApi.uploadImage(item.file);
          URL.revokeObjectURL(item.previewUrl);
          nextPhotos[i] = { kind: 'existing', url };
          setPhotos([...nextPhotos]);
          uploadedUrls.push(url);
        }
      }

      if (isEdit && id) {
        if (hasBids) {
          await auctionsApi.update(id, {
            description: description.trim(),
            images: uploadedUrls,
          });
        } else {
          await auctionsApi.update(id, {
            title: title.trim(),
            category,
            condition,
            description: description.trim(),
            starting_price: Number(startingPrice),
            min_increment: Number(minIncrement),
            closes_at: closesIso,
            status,
            images: uploadedUrls,
          });
        }
        setSuccess('Listing updated successfully! Redirecting...');
      } else {
        await auctionsApi.create({
          title: title.trim(),
          category,
          condition,
          description: description.trim(),
          starting_price: Number(startingPrice),
          min_increment: Number(minIncrement),
          closes_at: closesIso,
          status,
          images: uploadedUrls,
        });
        setSuccess('Listing created successfully! Redirecting...');
      }
      setTimeout(() => navigate('/seller-dashboard'), 1000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save listing');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-1">
      <Sidebar />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-8 lg:px-8">
          <div className="mb-6 flex items-center justify-between">
            <h1 className="text-2xl font-bold text-surface-900">
              {isEdit ? 'Edit Listing' : 'Create a New Listing'}
            </h1>
            {isEdit && (
              <Link
                to="/seller-dashboard"
                className="flex items-center gap-1.5 text-sm font-medium text-surface-600 hover:text-primary-500 transition no-underline"
              >
                <ArrowLeft size={16} />
                Back to Dashboard
              </Link>
            )}
          </div>

          {loadingInitial ? (
            <div className="flex items-center justify-center py-20 text-surface-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : (
            <>
              {hasBids && (
                <div className="mb-6 rounded-xl border border-accent-500/30 bg-accent-500/10 px-5 py-4 text-sm text-surface-700">
                  Bids have already been placed on this auction. Only the description and photos can be updated.
                </div>
              )}

              {success && (
                <div className="mb-6 rounded-xl bg-success-500/10 border border-success-500/20 px-5 py-4 text-sm text-success-600 font-medium animate-fade-in">
                  ✓ {success}
                </div>
              )}

              {error && (
                <div className="mb-6 rounded-xl bg-danger-500/10 px-5 py-4 text-sm text-danger-600">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex flex-col gap-6 animate-fade-in">
                {/* Title */}
                <div>
                  <label htmlFor="listing-title" className="mb-1.5 block text-sm font-medium text-surface-700">
                    Title <span className="text-danger-500">*</span>
                  </label>
                  <input
                    id="listing-title"
                    type="text"
                    value={title}
                    disabled={hasBids}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Scientific Calculator"
                    className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                  />
                </div>

                {/* Category + Condition */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="listing-category" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Category <span className="text-danger-500">*</span>
                    </label>
                    <select
                      id="listing-category"
                      value={category}
                      disabled={hasBids}
                      onChange={(e) => setCategory(e.target.value as Category)}
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="listing-condition" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Condition <span className="text-danger-500">*</span>
                    </label>
                    <select
                      id="listing-condition"
                      value={condition}
                      disabled={hasBids}
                      onChange={(e) => setCondition(e.target.value as ItemCondition)}
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    >
                      {conditions.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label htmlFor="listing-description" className="mb-1.5 block text-sm font-medium text-surface-700">
                    Description <span className="text-danger-500">*</span>
                  </label>
                  <textarea
                    id="listing-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the item, its condition, and any defects..."
                    rows={4}
                    className="w-full resize-none rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                  />
                </div>

                {/* Price + Increment */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="listing-price" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Starting Price (₹) <span className="text-danger-500">*</span>
                    </label>
                    <input
                      id="listing-price"
                      type="number"
                      value={startingPrice}
                      disabled={hasBids}
                      onChange={(e) => setStartingPrice(e.target.value)}
                      placeholder="300"
                      min="1"
                      step="1"
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="listing-increment" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Minimum Increment (₹) <span className="text-danger-500">*</span>
                    </label>
                    <input
                      id="listing-increment"
                      type="number"
                      value={minIncrement}
                      disabled={hasBids}
                      onChange={(e) => setMinIncrement(e.target.value)}
                      placeholder="20"
                      min="1"
                      step="1"
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    />
                  </div>
                </div>

                {/* Closing date + Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="listing-closing" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Closing Date & Time <span className="text-danger-500">*</span>
                    </label>
                    <input
                      id="listing-closing"
                      type="datetime-local"
                      value={closingDate}
                      disabled={hasBids}
                      onChange={(e) => setClosingDate(e.target.value)}
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="listing-status" className="mb-1.5 block text-sm font-medium text-surface-700">
                      Listing Status
                    </label>
                    <select
                      id="listing-status"
                      value={status}
                      disabled={hasBids}
                      onChange={(e) => setStatus(e.target.value as 'LIVE' | 'DRAFT')}
                      className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-surface-100 disabled:text-surface-500"
                    >
                      <option value="LIVE">Publish Now (LIVE)</option>
                      <option value="DRAFT">Save as Draft (DRAFT)</option>
                    </select>
                  </div>
                </div>

                {/* Photos */}
                <div>
                  <label htmlFor="listing-photos" className="mb-2 block text-sm font-medium text-surface-700">
                    Photos (Max 5 images)
                  </label>

                  <label
                    htmlFor="listing-photos"
                    className={`mb-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-surface-300 bg-white px-4 py-4 text-sm font-medium text-surface-700 transition hover:border-primary-400 hover:text-primary-600 ${
                      photos.length >= MAX_PHOTOS || submitting ? 'pointer-events-none opacity-50' : ''
                    }`}
                  >
                    <ImagePlus size={18} />
                    <span>
                      {photos.length >= MAX_PHOTOS
                        ? 'Maximum 5 photos selected'
                        : 'Choose images (JPEG, PNG, WebP, GIF · max 5 MB each)'}
                    </span>
                    <input
                      id="listing-photos"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      multiple
                      disabled={photos.length >= MAX_PHOTOS || submitting}
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                  </label>

                  {photos.length > 0 && (
                    <div className="flex flex-wrap gap-3">
                      {photos.map((item, i) => {
                        const src = item.kind === 'existing' ? item.url : item.previewUrl;
                        return (
                          <div
                            key={`${src}-${i}`}
                            className="relative h-20 w-20 overflow-hidden rounded-xl border border-surface-200 shadow-sm"
                          >
                            <img src={src} alt="" className="h-full w-full object-cover" />
                            <button
                              type="button"
                              aria-label="Remove photo"
                              onClick={() => removePhoto(i)}
                              disabled={submitting}
                              className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-danger-500 text-white shadow-sm disabled:opacity-50"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-xl bg-primary-500 py-3.5 text-sm font-semibold text-white shadow-lg shadow-primary-500/25 transition hover:bg-primary-600 hover:shadow-xl hover:shadow-primary-500/30 active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 size={16} className="animate-spin" />}
                  {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Listing'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
