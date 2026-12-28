import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps, mapsKey } from '../../services/googleMaps';
import type { Point } from '../../types/rider';
import { Notice } from '../common/Notice';

export interface MapPin extends Point {
  /** Stays the same while the pin moves. */
  id: string;
  title: string;
  /** One letter on the pin. */
  letter: string;
}

function GoogleMap({ pins, label }: { pins: MapPin[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, google.maps.Marker>());
  const [map, setMap] = useState<google.maps.Map>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let isGone = false;
    const start = async () => {
      const { Map } = await loadGoogleMaps();
      await google.maps.importLibrary('marker');
      if (!isGone && box.current) setMap(new Map(box.current, { zoom: 14, disableDefaultUI: true, zoomControl: true }));
    };
    start().catch(() => setFailed(true));
    return () => {
      isGone = true;
    };
  }, []);

  // The view fits all pins again only when one is added or removed, so it does not jump while somebody looks around.
  const shown = pins.map(({ id }) => id).join();
  useEffect(() => {
    if (!map) return;
    const known = markers.current;
    for (const [id, marker] of known) {
      if (pins.some((pin) => pin.id === id)) continue;
      marker.setMap(null);
      known.delete(id);
    }
    for (const { id, title, letter, latitude, longitude } of pins) {
      const position = { lat: latitude, lng: longitude };
      const marker = known.get(id);
      if (marker) marker.setPosition(position);
      else known.set(id, new google.maps.Marker({ map, position, title, label: letter }));
    }
  }, [map, pins]);
  useEffect(() => {
    if (!map || !pins.length) return;
    const bounds = new google.maps.LatLngBounds();
    for (const { latitude, longitude } of pins) bounds.extend({ lat: latitude, lng: longitude });
    map.fitBounds(bounds, 48);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [map, shown]);

  if (failed) return <p className="text-bad-ink">The map could not be loaded.</p>;
  return <div ref={box} role="region" aria-label={label} className="h-64 overflow-hidden rounded-lg border border-control" />;
}

/** Without a key there is no map. The page around it then says in words what is known. */
export function LiveMap(props: { pins: MapPin[]; label: string }) {
  return mapsKey ? <GoogleMap {...props} /> : <Notice tone="wait">Test mode: no map is connected, so positions are shown in words.</Notice>;
}
