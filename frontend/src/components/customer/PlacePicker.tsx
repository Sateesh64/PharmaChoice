import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps, mapsKey } from '../../services/googleMaps';
import { Button } from '../common/Button';
import { Notice } from '../common/Notice';
import { SelectField } from '../forms/SelectField';

export interface Place {
  latitude: number;
  longitude: number;
}

interface PlacePickerProps {
  value: Place | undefined;
  start: Place;
  onChange: (place: Place) => void;
  error?: string | undefined;
}

/** Used only while no Google Maps key is set. */
const demoPlaces: (Place & { name: string })[] = [
  { name: 'Banjara Hills', latitude: 17.4156, longitude: 78.4347 },
  { name: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
  { name: 'Jubilee Hills', latitude: 17.4326, longitude: 78.4071 },
  { name: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
];
const keyOf = (place: Place) => `${place.latitude},${place.longitude}`;

/** The map moves under a fixed pin, which is easier on a phone than dragging a pin. */
function GoogleMap({ value, start, onChange }: Omit<PlacePickerProps, 'error'>) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map>(undefined);
  const report = useRef(onChange);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    report.current = onChange;
  });

  useEffect(() => {
    let isGone = false;
    loadGoogleMaps().then(
      ({ Map }) => {
        if (isGone || !box.current) return;
        const place = value ?? start;
        map.current = new Map(box.current, {
          center: { lat: place.latitude, lng: place.longitude },
          zoom: value ? 17 : 12,
          disableDefaultUI: true,
          zoomControl: true,
        });
        map.current.addListener('dragend', () => {
          const center = map.current?.getCenter();
          if (center) report.current({ latitude: center.lat(), longitude: center.lng() });
        });
      },
      () => setFailed(true),
    );
    return () => {
      isGone = true;
    };
    // The map is made once. Later changes of the value move it, below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const center = map.current?.getCenter();
    if (!value || !center || (center.lat() === value.latitude && center.lng() === value.longitude)) return;
    map.current?.setCenter({ lat: value.latitude, lng: value.longitude });
    map.current?.setZoom(17);
  }, [value]);

  if (failed) return <p className="text-bad-ink">The map could not be loaded. Use your current location instead.</p>;
  return (
    <div className="relative h-64 overflow-hidden rounded-lg border border-control">
      <div ref={box} className="size-full" />
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 size-4 -translate-1/2 rounded-full border-3 border-white bg-brand shadow" />
    </div>
  );
}

export function PlacePicker({ value, start, onChange, error }: PlacePickerProps) {
  const [locating, setLocating] = useState<'ready' | 'busy' | 'failed'>('ready');
  const locate = () => {
    setLocating('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating('ready');
        onChange({ latitude: Number(coords.latitude.toFixed(6)), longitude: Number(coords.longitude.toFixed(6)) });
      },
      () => setLocating('failed'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  const demoPlace = demoPlaces.find((place) => value && keyOf(place) === keyOf(value));

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="pb-1.5 text-sm font-semibold">Place on the map</legend>
      {mapsKey ? (
        <>
          <GoogleMap value={value} start={start} onChange={onChange} />
          <p className="text-sm text-muted">Move the map until the dot is on your door.</p>
        </>
      ) : (
        <>
          <Notice tone="wait">Test mode: no map is connected. Choose a demo place, or use your current location.</Notice>
          <SelectField
            label="Demo place"
            value={demoPlace ? keyOf(demoPlace) : ''}
            onChange={(event) => {
              const place = demoPlaces.find((option) => keyOf(option) === event.target.value);
              if (place) onChange({ latitude: place.latitude, longitude: place.longitude });
            }}
          >
            <option value="">{value ? 'Another place' : 'Choose a place'}</option>
            {demoPlaces.map((place) => (
              <option key={place.name} value={keyOf(place)}>
                {place.name}
              </option>
            ))}
          </SelectField>
        </>
      )}
      <Button look="secondary" disabled={locating === 'busy'} onClick={locate}>
        {locating === 'busy' ? 'Finding you' : 'Use my current location'}
      </Button>
      {locating === 'failed' ? <p className="text-sm text-bad-ink">We could not get your location. Check that your browser may share it.</p> : null}
      {value && !demoPlace ? <p className="text-sm text-good-ink">Place saved.</p> : null}
      {error ? <p className="text-sm text-bad-ink">{error}</p> : null}
    </fieldset>
  );
}
