import { useState } from 'react';
import { CarFront } from 'lucide-react';

export function VehicleImage({ src, model, className, eager = false }: {
  src?: string; model: string; className: string; eager?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-xl ${className}`}>
      {src && failed !== src ? (
        <img alt={model} src={src} referrerPolicy="no-referrer" loading={eager ? 'eager' : 'lazy'}
          decoding="async" onError={() => setFailed(src)} className="h-full w-full bg-white object-contain" />
      ) : (
        <span className="grid h-full w-full place-items-center bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]">
          <CarFront size={24} aria-label={`Photo unavailable for ${model}`} />
        </span>
      )}
    </span>
  );
}
