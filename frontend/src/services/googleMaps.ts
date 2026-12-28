/** Without a key, the website shows a labelled stand-in instead of a map. */
export const mapsKey = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;

let loading: Promise<google.maps.MapsLibrary> | undefined;

/** Loads Google's script once, and only on a page that shows a map. */
export function loadGoogleMaps(): Promise<google.maps.MapsLibrary> {
  loading ??= new Promise<void>((resolve, reject) => {
    const callback = 'pharmaChoiceMapsReady';
    Object.assign(window, { [callback]: resolve });
    const script = document.createElement('script');
    const query = new URLSearchParams({ key: mapsKey ?? '', v: 'quarterly', loading: 'async', region: 'IN', callback });
    script.src = `https://maps.googleapis.com/maps/api/js?${query.toString()}`;
    script.onerror = () => reject(new Error('Google Maps could not be loaded'));
    document.head.append(script);
  })
    .then(() => google.maps.importLibrary('maps') as Promise<google.maps.MapsLibrary>)
    .catch((error: unknown) => {
      loading = undefined; // allow another try
      throw error;
    });
  return loading;
}
