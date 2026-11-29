import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { MapStorePin } from '../types/scout';

if (typeof maplibregl.setWorkerUrl === 'function' && maplibreWorkerUrl) {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

interface StoreMapProps {
  pins: MapStorePin[];
  heightClass?: string;
  onSelectStore?: (storeId: string) => void;
  focusCoords?: { lat: number; lng: number } | null;
}

const OSM_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function statusMarkerColor(status: string): string {
  switch (status) {
    case 'verified':
      return '#4A5D4E';
    case 'rejected':
      return '#B42318';
    case 'duplicate':
      return '#B54708';
    default:
      return '#141413';
  }
}

export function StoreMap({ pins, heightClass = 'h-96', onSelectStore, focusCoords }: StoreMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = focusCoords
      ? [focusCoords.lng, focusCoords.lat]
      : pins.length > 0
      ? [pins[0].longitude, pins[0].latitude]
      : [106.7009, 10.7769]; // Ho Chi Minh City default viewport

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: OSM_RASTER_STYLE,
        center: initialCenter,
        zoom: focusCoords ? 15 : pins.length > 0 ? 11 : 3,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      mapRef.current = map;
    } catch {
      // Gracefully degrade if WebGL is unavailable in headless environment
      mapRef.current = null;
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const validPins = pins.filter(
      (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
    );

    for (const pin of validPins) {
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `${pin.name} in ${pin.city || 'unknown city'}`);
      el.style.width = '14px';
      el.style.height = '14px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = statusMarkerColor(pin.verification_status);
      el.style.border = '2px solid #FFFFFF';
      el.style.boxShadow = '0 1px 4px rgba(0,0,0,0.35)';
      el.style.cursor = 'pointer';

      const popupContent = document.createElement('div');
      popupContent.style.fontFamily = 'Plus Jakarta Sans, sans-serif';
      popupContent.style.fontSize = '12px';
      popupContent.style.color = '#141413';

      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.textContent = pin.name;
      popupContent.appendChild(title);

      const meta = document.createElement('div');
      meta.style.color = '#63615B';
      meta.style.marginTop = '2px';
      meta.textContent = [pin.city, pin.country, pin.verification_status].filter(Boolean).join(' · ');
      popupContent.appendChild(meta);

      if (onSelectStore) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.textContent = 'Open store profile';
        openBtn.style.marginTop = '6px';
        openBtn.style.color = '#4A5D4E';
        openBtn.style.fontWeight = '600';
        openBtn.style.textDecoration = 'underline';
        openBtn.style.cursor = 'pointer';
        openBtn.onclick = () => onSelectStore(pin.id);
        popupContent.appendChild(openBtn);
      }

      const popup = new maplibregl.Popup({ offset: 12 }).setDOMContent(popupContent);
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([pin.longitude, pin.latitude])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    }

    if (focusCoords) {
      map.flyTo({ center: [focusCoords.lng, focusCoords.lat], zoom: 15, duration: 500 });
    } else if (validPins.length === 1) {
      map.flyTo({ center: [validPins[0].longitude, validPins[0].latitude], zoom: 14, duration: 500 });
    } else if (validPins.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      for (const p of validPins) bounds.extend([p.longitude, p.latitude]);
      map.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 500 });
    }
  }, [pins, focusCoords, onSelectStore]);

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-[#E5E3DC] dark:border-[#2A2D28] bg-[#EFECE6] dark:bg-[#161815]">
      <div ref={containerRef} data-testid="store-map-canvas" className={`w-full ${heightClass}`} />
      {pins.length === 0 && !focusCoords && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#F8F7F4]/70 dark:bg-[#111210]/70">
          <p className="text-xs font-medium text-[#63615B] dark:text-[#9C9A92] px-4 py-2 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-md">
            No geocoded stores yet. Launch a discovery campaign to plot real storefronts.
          </p>
        </div>
      )}
    </div>
  );
}
