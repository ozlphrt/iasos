import { useEffect, useRef } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';
import { FEATURES, WAYPOINTS } from '../data/siteData.ts';
import {
  sampleTerrainHeight,
  TERRAIN_MAX_X,
  TERRAIN_MAX_Z,
  TERRAIN_MIN_X,
  TERRAIN_MIN_Z,
} from '../world/terrain.ts';
import { getConfidenceMeta } from '../data/schemas.ts';

/**
 * North-up orthographic site map rendered from the EXACT same terrain heightfield,
 * monument footprints, and waypoints as the 3D scene.
 */
export function OrthoMapModal() {
  const showMap = useIasosStore((s) => s.showMap);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const playerPose = useIasosStore((s) => s.playerPose);
  const setShowMap = useIasosStore((s) => s.setShowMap);
  const teleportToWaypoint = useIasosStore((s) => s.teleportToWaypoint);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!showMap) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const worldW = TERRAIN_MAX_X - TERRAIN_MIN_X;
    const worldZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;

    const toPxX = (x: number) => ((x - TERRAIN_MIN_X) / worldW) * W;
    const toPxY = (z: number) => ((z - TERRAIN_MIN_Z) / worldZ) * H; // -Z is north (top)

    const img = ctx.createImageData(W, H);
    for (let py = 0; py < H; py++) {
      const z = TERRAIN_MIN_Z + (py / H) * worldZ;
      for (let px = 0; px < W; px++) {
        const x = TERRAIN_MIN_X + (px / W) * worldW;
        const h = sampleTerrainHeight(x, z);
        let r = 30;
        let g = 102;
        let b = 122;
        if (h < -2) {
          r = 24;
          g = 86;
          b = 106;
        } else if (h < 0) {
          r = 60;
          g = 148;
          b = 160;
        } else if (h < 2) {
          r = 194;
          g = 178;
          b = 142;
        } else if (h < 15) {
          const t = (h - 2) / 13;
          r = Math.round(166 - t * 24);
          g = Math.round(156 - t * 22);
          b = Math.round(118 - t * 18);
        } else if (h < 35) {
          const t = (h - 15) / 20;
          r = Math.round(142 + t * 28);
          g = Math.round(134 + t * 26);
          b = Math.round(100 + t * 28);
        } else {
          r = 186;
          g = 178;
          b = 166;
        }

        // subtle contour lines every 5 m
        if (h > 0 && Math.abs(h % 5) < 0.35) {
          r = Math.max(0, r - 18);
          g = Math.max(0, g - 18);
          b = Math.max(0, b - 18);
        }

        const idx = (py * W + px) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw feature markers & footprints
    for (const f of FEATURES) {
      if (historicalLayer === 'roman_150ce' && !f.phaseInterval.includes150CE) continue;
      const meta = getConfidenceMeta(f.attributeConfidence.footprint);
      if (f.footprintPolygon) {
        ctx.beginPath();
        f.footprintPolygon.forEach((p, idx) => {
          const px = toPxX(p.x);
          const py = toPxY(p.z);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = `${meta.color}66`;
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(toPxX(f.center.x), toPxY(f.center.z), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Waypoint dots
    for (const wp of WAYPOINTS) {
      const px = toPxX(wp.position.x);
      const py = toPxY(wp.position.z);
      ctx.fillStyle = wp.routeType === 'evidenced' ? '#f8fafc' : '#fde68a';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Live player marker + heading arrow
    const plx = toPxX(playerPose.x);
    const ply = toPxY(playerPose.z);
    const rad = (playerPose.yawDeg * Math.PI) / 180;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(plx, ply);
    ctx.lineTo(plx + Math.sin(rad) * 18, ply - Math.cos(rad) * 18);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(plx, ply, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // North Arrow
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(W - 48, 12, 36, 46);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', W - 30, 28);
    ctx.fillText('▲', W - 30, 48);

    // 100 m Metric Scale Bar
    const barPx = (100 / worldW) * W;
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.fillRect(14, H - 36, barPx + 24, 24);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(26, H - 22, barPx, 4);
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0', 24, H - 26);
    ctx.textAlign = 'right';
    ctx.fillText('100 m', 26 + barPx, H - 26);
  }, [showMap, historicalLayer, playerPose]);

  if (!showMap) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-labelledby="map-title">
      <div className="map-modal">
        <div className="modal-header">
          <div>
            <h2 id="map-title">Iasos — North-Up Orthographic Map (Provisional)</h2>
            <div className="modal-sub">
              Local coords: X {playerPose.x.toFixed(1)} m · Z {playerPose.z.toFixed(1)} m · Y{' '}
              {playerPose.y.toFixed(1)} m · Not survey-aligned
            </div>
          </div>
          <button className="sc-close" onClick={() => setShowMap(false)} aria-label="Close map">
            ×
          </button>
        </div>

        <div className="map-body">
          <div className="map-canvas-wrap">
            <canvas ref={canvasRef} width={440} height={460} className="map-canvas" />
          </div>

          <div className="map-sidebar">
            <h3>Safe Walking Waypoints</h3>
            <div className="wp-list">
              {WAYPOINTS.map((wp) => (
                <button
                  key={wp.id}
                  className="wp-btn"
                  onClick={() => teleportToWaypoint(wp, true)}
                >
                  <span className="wp-label">{wp.label}</span>
                  <span className={`wp-tag ${wp.routeType}`}>
                    {wp.routeType === 'evidenced' ? 'evidenced' : 'interpretive'}
                  </span>
                </button>
              ))}
            </div>

            <h3>Inspect Monuments</h3>
            <div className="wp-list">
              {FEATURES.filter((f) =>
                historicalLayer === 'roman_150ce' ? f.phaseInterval.includes150CE : true
              )
                .slice(0, 8)
                .map((f) => (
                  <button
                    key={f.id}
                    className="wp-btn"
                    onClick={() => {
                      selectFeature(f.id);
                      setShowMap(false);
                    }}
                  >
                    <span className="wp-label">{f.label}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
