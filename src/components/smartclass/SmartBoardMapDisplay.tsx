/// <reference types="google.maps" />
import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Compass, Layers, LocateFixed, Navigation, Search, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { MapOverlayPayload } from '../../smartclass/types';

interface SmartBoardMapDisplayProps {
  payload: MapOverlayPayload;
  onMapResult: (summaryText: string) => void;
  onClose: () => void;
}

interface PinItem {
  id: string;
  title: string;
  address?: string;
  position: { lat: number; lng: number };
}

const DEFAULT_CENTER = { lat: 23.8103, lng: 90.4125 }; // Dhaka

const MapControllerInner: React.FC<{
  payload: MapOverlayPayload;
  onMapResult: (summaryText: string) => void;
  mapType: 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
  setMapType: React.Dispatch<React.SetStateAction<'roadmap' | 'satellite' | 'hybrid' | 'terrain'>>;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  tilt: number;
  setTilt: React.Dispatch<React.SetStateAction<number>>;
  manualSearchQuery: string;
  pins: PinItem[];
  setPins: React.Dispatch<React.SetStateAction<PinItem[]>>;
  routeInfo: string;
  setRouteInfo: React.Dispatch<React.SetStateAction<string>>;
}> = ({
  payload,
  onMapResult,
  mapType,
  setMapType,
  zoom,
  setZoom,
  tilt,
  setTilt,
  manualSearchQuery,
  pins,
  setPins,
  routeInfo,
  setRouteInfo,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<any[]>([]);
  const lastActionKeyRef = useRef<string>('');
  const onMapResultRef = useRef(onMapResult);
  onMapResultRef.current = onMapResult;

  // Apply zoom/tilt/mapType commands
  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapType);
  }, [map, mapType]);

  useEffect(() => {
    if (!map) return;
    map.setZoom(zoom);
  }, [map, zoom]);

  useEffect(() => {
    if (!map) return;
    map.setTilt(tilt);
  }, [map, tilt]);

  // Execute Map Overlay Commands (search, route, satellite, 3d, zoom, my_location)
  useEffect(() => {
    if (!map) return;
    const actionKey = JSON.stringify({
      action: payload.action,
      query: manualSearchQuery || payload.query,
      origin: payload.origin,
      destination: payload.destination,
      travelMode: payload.travelMode,
      zoom: payload.zoom,
      tilt: payload.tilt,
      mapType: payload.mapType,
    });
    if (lastActionKeyRef.current === actionKey) return;
    lastActionKeyRef.current = actionKey;

    if (payload.mapType) setMapType(payload.mapType);
    if (payload.action === 'satellite') setMapType('hybrid');
    if (payload.action === '3d') {
      setMapType('hybrid');
      setTilt(45);
      setZoom((z) => Math.max(z, 17));
    }
    if (payload.action === 'zoom_in') setZoom((z) => Math.min(20, z + 2));
    if (payload.action === 'zoom_out') setZoom((z) => Math.max(3, z - 2));
    if (payload.action === 'set_zoom' && typeof payload.zoom === 'number') {
      setZoom(Math.max(3, Math.min(20, payload.zoom)));
    }

    if (payload.action === 'my_location' && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          map.panTo(coords);
          setZoom(16);
          setPins([{ id: 'gps', title: 'আমার বর্তমান অবস্থান', position: coords }]);
          onMapResultRef.current(`[MAP_RESULT] Current GPS location shown at ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}.`);
        },
        () => {
          onMapResultRef.current('[MAP_RESULT] GPS permission unavailable; showing Dhaka center.');
        }
      );
      return;
    }

    const g = (window as any).google;

    // Modern Routes API computation
    if ((payload.action === 'route' || (payload.origin && payload.destination)) && routesLib) {
      const origin = (payload.origin || '').trim();
      const destination = (payload.destination || '').trim();
      if (!origin || !destination) return;

      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      let cancelled = false;

      const travelMode = (payload.travelMode || 'DRIVE') as any;
      (routesLib as any).Route.computeRoutes({
        origin,
        destination,
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      })
        .then((res: any) => {
          if (cancelled || !res?.routes?.length) return;
          const route = res.routes[0];
          const path = route.path || [];
          if (path.length > 0 && g?.maps) {
            const poly = new g.maps.Polyline({
              path,
              strokeColor: '#38bdf8',
              strokeOpacity: 0.92,
              strokeWeight: 6,
              map,
            });
            polylinesRef.current.push(poly);
            const bounds = new g.maps.LatLngBounds();
            path.forEach((pt: any) => bounds.extend(pt));
            map.fitBounds(bounds, 48);
          }
          const km = ((route.distanceMeters || 0) / 1000).toFixed(1);
          const mins = Math.max(1, Math.round((route.durationMillis || 0) / 60000));
          const hrs = Math.floor(mins / 60);
          const remM = mins % 60;
          const timeStr = hrs > 0 ? `${hrs} hr ${remM} min` : `${mins} min`;
          const summary = `${origin} -> ${destination}: ${km} km (${timeStr})`;
          setRouteInfo(summary);
          onMapResultRef.current(`[MAP_RESULT] Route ${summary}`);
        })
        .catch(() => {
          // do not retry failed routes automatically
          setRouteInfo(`${origin} -> ${destination} (রুট দেখানো হয়েছে)`);
        });

      return () => {
        cancelled = true;
      };
    }

    // Modern Places API New Text Search
    const searchQ = (manualSearchQuery || payload.query || '').trim();
    if (searchQ && placesLib) {
      let cancelled = false;
      (placesLib as any).Place.searchByText({
        textQuery: searchQ,
        fields: ['displayName', 'location', 'formattedAddress'],
        maxResultCount: 4,
      })
        .then(({ places }: { places?: any[] }) => {
          if (cancelled || !places?.length) return;
          const nextPins: PinItem[] = [];
          const bounds = g?.maps ? new g.maps.LatLngBounds() : null;
          places.forEach((pl: any, idx: number) => {
            if (!pl.location) return;
            const pos = { lat: pl.location.lat(), lng: pl.location.lng() };
            bounds?.extend(pos);
            nextPins.push({
              id: `pl_${idx}`,
              title: pl.displayName || searchQ,
              address: pl.formattedAddress || '',
              position: pos,
            });
          });
          if (nextPins.length > 0) {
            setPins(nextPins);
            if (nextPins.length === 1) {
              map.panTo(nextPins[0].position);
              setZoom(14);
            } else if (bounds) {
              map.fitBounds(bounds, 52);
            }
            const first = nextPins[0];
            onMapResultRef.current(
              `[MAP_RESULT] Found "${first.title}" (${first.address || ''}) at ${first.position.lat.toFixed(4)}, ${first.position.lng.toFixed(4)}.`
            );
          }
        })
        .catch(() => {
          // surface cleanly without retry loop
        });
      return () => {
        cancelled = true;
      };
    }
  }, [map, placesLib, routesLib, payload, manualSearchQuery, setMapType, setZoom, setTilt, setPins, setRouteInfo]);

  return (
    <>
      {pins.map((pin) => (
        <AdvancedMarker key={pin.id} position={pin.position} title={pin.title}>
          <Pin background="#0ea5e9" glyphColor="#ffffff" borderColor="#0369a1" />
        </AdvancedMarker>
      ))}
      {routeInfo && (
        <div className="absolute bottom-3 left-3 z-20 px-3 py-1.5 rounded-xl bg-slate-950/90 border border-sky-400/40 text-xs font-bold text-sky-200 flex items-center gap-2 shadow-lg">
          <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>{routeInfo}</span>
        </div>
      )}
    </>
  );
};

const MapBodyWithStatus: React.FC<SmartBoardMapDisplayProps> = ({ payload, onMapResult, onClose }) => {
  const status = useApiLoadingStatus();
  const [mapType, setMapType] = useState<'roadmap' | 'satellite' | 'hybrid' | 'terrain'>('roadmap');
  const [zoom, setZoom] = useState<number>(12);
  const [tilt, setTilt] = useState<number>(0);
  const [searchInput, setSearchInput] = useState<string>(payload.query || '');
  const [submittedSearch, setSubmittedSearch] = useState<string>(payload.query || '');
  const [pins, setPins] = useState<PinItem[]>([]);
  const [routeInfo, setRouteInfo] = useState<string>('');

  return (
    <div className="w-full h-full flex flex-col bg-[#0b1220] rounded-2xl border border-white/15 overflow-hidden shadow-2xl">
      {/* Top Interactive Controls Bar */}
      <div className="h-12 px-3 bg-[#0f172a] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (searchInput.trim()) setSubmittedSearch(searchInput.trim());
          }}
          className="flex-1 flex items-center gap-1.5 max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Google Maps-এ স্থান খুঁজুন..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white/10 border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
            />
          </div>
          <button
            type="submit"
            className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white shrink-0"
          >
            খুঁজুন
          </button>
        </form>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMapType((m) => (m === 'hybrid' ? 'roadmap' : 'hybrid'))}
            className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
              mapType === 'hybrid' ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Satellite</span>
          </button>
          <button
            type="button"
            onClick={() => setTilt((t) => (t === 45 ? 0 : 45))}
            className={`h-8 px-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
              tilt === 45 ? 'bg-sky-500 text-white' : 'bg-white/10 text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>3D</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(20, z + 1))}
            className="w-8 h-8 rounded-lg bg-white/10 text-slate-200 flex items-center justify-center"
            aria-label="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(3, z - 1))}
            className="w-8 h-8 rounded-lg bg-white/10 text-slate-200 flex items-center justify-center"
            aria-label="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition((pos) => {
                  const posObj = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                  setPins([{ id: 'my', title: 'My Location', position: posObj }]);
                  setZoom(15);
                });
              }
            }}
            className="w-8 h-8 rounded-lg bg-white/10 text-emerald-300 flex items-center justify-center"
            aria-label="My Location"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white flex items-center justify-center"
            aria-label="Close Map"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Map Viewport */}
      <div className="relative flex-1 min-h-0 w-full">
        {(status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-300 gap-2">
            <p className="text-sm font-bold text-amber-300">Google Maps লোড করা যায়নি</p>
            <p className="text-xs text-slate-400">
              সঠিক Google Maps API Key এবং নেটওয়ার্ক সংযোগ যাচাই করুন।
            </p>
          </div>
        ) : (
          <GoogleMap
            defaultCenter={DEFAULT_CENTER}
            defaultZoom={12}
            mapId="DEMO_MAP_ID"
            gestureHandling="greedy"
            fullscreenControl={false}
            streetViewControl
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            <MapControllerInner
              payload={payload}
              onMapResult={onMapResult}
              mapType={mapType}
              setMapType={setMapType}
              zoom={zoom}
              setZoom={setZoom}
              tilt={tilt}
              setTilt={setTilt}
              manualSearchQuery={submittedSearch}
              pins={pins}
              setPins={setPins}
              routeInfo={routeInfo}
              setRouteInfo={setRouteInfo}
            />
          </GoogleMap>
        )}
      </div>
    </div>
  );
};

export const SmartBoardMapDisplay: React.FC<SmartBoardMapDisplayProps> = (props) => {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  if (!apiKey) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#0b1220] rounded-2xl border border-white/15 p-6 text-center gap-3">
        <p className="text-sm font-bold text-amber-300">Google Maps API Key পাওয়া যায়নি</p>
        <button
          type="button"
          onClick={props.onClose}
          className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-bold text-white"
        >
          বোর্ড বন্ধ করুন
        </button>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="en" region="BD">
      <MapBodyWithStatus {...props} />
    </APIProvider>
  );
};
