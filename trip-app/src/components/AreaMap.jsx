import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CAT_META, catKey } from '../lib/areas';

/**
 * 地图: every place as a coloured dot (美食 / 景点 / 购物 / 咖啡), each area as a
 * dashed circle with its name, the hotel as 🏨. Free OpenStreetMap tiles.
 */
export default function AreaMap({ areas, hotel, selected, onSelect, onOpenPlace, height = 420 }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    if (map.current || !box.current) return;
    map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([37.5665, 126.978], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map.current);
    L.control.zoom({ position: 'bottomright' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    layer.current.clearLayers();
    const bounds = [];
    areas.forEach((a) => {
      if (a.center && !a.scattered) {
        const on = selected === a.id;
        L.circle([a.center.lat, a.center.lng], { radius: Math.max(350, a.radius * 1000 + 150), color: a.color, weight: on ? 3 : 2, dashArray: '6 6', fillColor: a.color, fillOpacity: on ? 0.18 : 0.06 })
          .on('click', () => onSelect?.(a.id)).addTo(layer.current)
          .bindTooltip(`${a.name} · ${a.members.length}`, { permanent: true, direction: 'top', className: 'tripaa-area-label', offset: [0, -6] });
      }
      a.members.filter((s) => s.lat != null).forEach((s) => {
        bounds.push([s.lat, s.lng]);
        L.circleMarker([s.lat, s.lng], { radius: 7, color: '#fff', weight: 2, fillColor: CAT_META[catKey(s)]?.color || '#6b7280', fillOpacity: 1 })
          .on('click', () => { onSelect?.(a.id); onOpenPlace?.(s.id); })
          .bindTooltip(s.title, { direction: 'top', offset: [0, -6] }).addTo(layer.current);
      });
    });
    if (hotel?.lat != null) {
      L.marker([hotel.lat, hotel.lng], { icon: L.divIcon({ html: '<div style="font-size:22px;line-height:22px">🏨</div>', className: '', iconSize: [22, 22], iconAnchor: [11, 11] }) })
        .bindTooltip(hotel.name || '酒店', { direction: 'top' }).addTo(layer.current);
      bounds.push([hotel.lat, hotel.lng]);
    }
    if (bounds.length) m.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
    setTimeout(() => m.invalidateSize(), 50);
  }, [areas, hotel, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} style={{ height }} className="rounded-2xl overflow-hidden border border-border z-0 relative" />;
}
