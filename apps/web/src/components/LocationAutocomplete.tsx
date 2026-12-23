import { useId, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, X } from 'lucide-react';
import type { LatLngInput } from '@chargepilot/shared';
import { apiFetch } from '../lib/api';
import { formatPlace } from '../lib/hindi-places';
import { useLangStore } from '../lib/lang-store';

interface GeocodeItem {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'NOMINATIM_OSM' | 'LOCAL_FALLBACK';
}

interface LocationAutocompleteProps {
  label?: string;
  placeholder: string;
  value: LatLngInput | null;
  onChange: (loc: LatLngInput | null) => void;
  className?: string;
}

export function LocationAutocomplete({
  label,
  placeholder,
  value,
  onChange,
  className = '',
}: LocationAutocompleteProps) {
  const id = useId();
  const lang = useLangStore((s) => s.lang);
  const [query, setQuery] = useState(value?.label ? formatPlace(value.label, lang) : '');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<GeocodeItem[]>([]);
  const [source, setSource] = useState<string>('');
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const formatted = value?.label ? formatPlace(value.label, lang) : '';
    if (formatted && formatted !== query) {
      setQuery(formatted);
    }
    if (!value && query && !open) {
      setQuery('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.label, value?.lat, value?.lng, lang]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{
          results: GeocodeItem[];
          source: string;
        }>(`/geocode?q=${encodeURIComponent(query)}&lang=${lang}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setItems(res.results ?? []);
        setSource(res.source === 'NOMINATIM_OSM' ? 'OpenStreetMap' : 'Built-in city index');
      } catch {
        if (controller.signal.aborted) return;
        setItems([]);
        setSource('Search unavailable');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 240);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open, lang]);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--cp-text-muted)]">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <MapPin className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--cp-accent)]" />
        <input
          type="text"
          id={id}
          aria-label={label || placeholder}
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (value) onChange(null);
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] py-2.5 pl-9 pr-8 text-xs text-[var(--cp-text)] outline-none transition focus:border-[var(--cp-accent)]"
        />
        {(query || value) && (
          <button
            type="button"
            aria-label="Clear location"
            onClick={() => {
              setQuery('');
              onChange(null);
              setOpen(true);
            }}
            className="absolute right-2.5 text-[var(--cp-text-subtle)] hover:text-[var(--cp-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="cp-panel absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-64 overflow-y-auto rounded-xl p-1.5">
          {loading ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-[var(--cp-text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--cp-accent)]" />
              Searching locations...
            </div>
          ) : items.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-[var(--cp-text-muted)]">
              No matching places found. Try typing a city or highway town.
            </p>
          ) : (
            <>
              {items.map((item) => {
                const displayLabel = formatPlace(item.label, lang);
                const displaySubtitle = formatPlace(item.subtitle, lang);
                return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setQuery(displayLabel);
                    onChange({ lat: item.lat, lng: item.lng, label: displayLabel });
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--cp-accent-soft)]"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cp-accent)]" />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--cp-text)]">{displayLabel}</p>
                    <p className="truncate text-[11px] text-[var(--cp-text-muted)]">
                      {displaySubtitle}
                    </p>
                  </div>
                </button>
                );
              })}
              {source && (
                <p className="border-t border-[var(--cp-border)] px-2.5 pt-1.5 text-[10px] text-[var(--cp-text-subtle)]">
                  Source: {source}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
