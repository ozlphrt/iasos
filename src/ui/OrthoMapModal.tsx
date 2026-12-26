import { useEffect, useRef, useState } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';
import { FEATURES, ROUTES, SPATIAL_REF, WAYPOINTS, WAYPOINT_BY_ID } from '../data/siteData.ts';
import { BUILDABLE_ZONES } from '../world/cityBlockouts.ts';
import {
  sampleElevationProfile,
  sampleTerrainHeight,
  TERRAIN_MAX_X,
  TERRAIN_MAX_Z,
  TERRAIN_MIN_X,
  TERRAIN_MIN_Z,
} from '../world/terrain.ts';
import { localToProjected } from '../world/coordinates.ts';
import { getConfidenceMeta } from '../data/schemas.ts';

/**
 * North-up orthographic site map rendered from the EXACT same Copernicus GLO-30
 * terrain heightfield as the 3D scene, plus live EPSG:32635 UTM readout,
 * W→E and N→S elevation cross-sections, and Validation Shots A–F jump strip.
 */
export function OrthoMapModal() {
  const showMap = useIasosStore((s) => s.showMap);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const playerPose = useIasosStore((s) => s.playerPose);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const setShowMap = useIasosStore((s) => s.setShowMap);
  const setShowDevOverlay = useIasosStore((s) => s.setShowDevOverlay);
  const teleportToWaypoint = useIasosStore((s) => s.teleportToWaypoint);
  const jumpToValidationShot = useIasosStore((s) => s.jumpToValidationShot);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showSurveyOverlay, setShowSurveyOverlay] = useState(true);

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
    const toPxY = (z: number) => ((z - TERRAIN_MIN_Z) / worldZ) * H;

    const img = ctx.createImageData(W, H);
    for (let py = 0; py < H; py++) {
      const z = TERRAIN_MIN_Z + (py / H) * worldZ;
      for (let px = 0; px < W; px++) {
        const x = TERRAIN_MIN_X + (px / W) * worldW;
        const h = sampleTerrainHeight(x, z);
        let r = 24;
        let g = 88;
        let b = 110;
        if (h < -2) {
          r = 18; g = 70; b = 92;
        } else if (h < 0) {
          r = 46; g = 138; b = 152;
        } else if (h < 2.2) {
          r = 192; g = 176; b = 140;
        } else if (h < 18) {
          const t = (h - 2.2) / 15.8;
          r = Math.round(166 - t * 24);
          g = Math.round(156 - t * 22);
          b = Math.round(118 - t * 18);
        } else if (h < 38) {
          const t = (h - 18) / 20;
          r = Math.round(142 + t * 28);
          g = Math.round(134 + t * 26);
          b = Math.round(100 + t * 26);
        } else {
          r = 186; g = 176; b = 162;
        }
        if (h > 0 && Math.abs(h % 10) < 0.55) {
          r = Math.max(0, r - 20);
          g = Math.max(0, g - 20);
          b = Math.max(0, b - 20);
        }

        const idx = (py * W + px) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw dotted buildable residential zones
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    for (const z of BUILDABLE_ZONES) {
      ctx.strokeRect(
        toPxX(z.minX),
        toPxY(z.minZ),
        toPxX(z.maxX) - toPxX(z.minX),
        toPxY(z.maxZ) - toPxY(z.minZ)
      );
    }
    ctx.restore();

    // Draw connected public & interpretive walking routes
    for (const route of ROUTES) {
      ctx.save();
      ctx.beginPath();
      route.points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(toPxX(p.x), toPxY(p.z));
        else ctx.lineTo(toPxX(p.x), toPxY(p.z));
      });
      if (route.routeType === 'evidenced') {
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.6;
      } else {
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.0;
      }
      ctx.stroke();
      ctx.restore();
    }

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
        ctx.fillStyle = `${meta.color}77`;
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(toPxX(f.center.x), toPxY(f.center.z), 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Actual published OSM polygon vertices (ODbL, docs/IASOS_REGISTERED_SITE_GEOMETRY.md)
    // converted to scene origin (37.279420°N, 27.584050°E) + Spanu 2013 Fig. 1 Agora court
    if (showSurveyOverlay) {
      const osmToLocal = (lat: number, lon: number) => ({
        x: (lon - 27.58405) * 88685.24,
        z: (37.27942 - lat) * 110982.86,
      });
      const osmPolygons: Array<{ label?: string; pts: Array<[number, number]> }> = [
        {
          // Bouleuterion — OSM way 361334801
          pts: [
            [37.2792158, 27.5839479],
            [37.2791205, 27.5841462],
            [37.2789514, 27.5840179],
            [37.2790467, 27.5838195],
          ],
        },
        {
          // Theatre cavea — OSM way 361123361
          pts: [
            [37.2783124, 27.5861002],
            [37.2782463, 27.5860017],
            [37.2781463, 27.5859583],
            [37.2780483, 27.5859481],
            [37.2779398, 27.5859965],
            [37.2778579, 27.5860727],
            [37.2778032, 27.5862238],
            [37.2777946, 27.5863695],
            [37.2778242, 27.5864798],
            [37.2779034, 27.5865840],
            [37.2779944, 27.5866623],
          ],
        },
        {
          // South precinct — OSM way 1121374988
          pts: [
            [37.2785009, 27.5839913],
            [37.2789576, 27.5842515],
            [37.2788893, 27.5844366],
            [37.2784347, 27.5841871],
          ],
        },
        {
          // Later tower registration anchor ONLY (post-150 CE) — OSM way 361079721
          label: 'OSM ref only (post-150 CE)',
          pts: [
            [37.2739263, 27.5842554],
            [37.2738351, 27.5842553],
            [37.2738350, 27.5843732],
            [37.2738559, 27.5843732],
            [37.2739262, 27.5843733],
          ],
        },
      ];

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.6;
      for (const poly of osmPolygons) {
        ctx.beginPath();
        poly.pts.forEach(([lat, lon], idx) => {
          const p = osmToLocal(lat, lon);
          if (idx === 0) ctx.moveTo(toPxX(p.x), toPxY(p.z));
          else ctx.lineTo(toPxX(p.x), toPxY(p.z));
        });
        ctx.closePath();
        ctx.stroke();
        if (poly.label) {
          const p0 = osmToLocal(poly.pts[0][0], poly.pts[0][1]);
          ctx.fillStyle = '#67e8f9';
          ctx.font = '8px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(poly.label, toPxX(p0.x) + 6, toPxY(p0.z) + 4);
        }
      }
      // Spanu 2013 Fig. 1 62 × 82 m inner Agora court stylobate (x∈[-13,49], z∈[-67,15])
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(
        toPxX(-13),
        toPxY(-67),
        toPxX(49) - toPxX(-13),
        toPxY(15) - toPxY(-67)
      );
      ctx.restore();
    }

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

    // Player marker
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

    // North arrow
    ctx.fillStyle = 'rgba(15,23,42,0.85)';
    ctx.fillRect(W - 48, 12, 36, 46);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', W - 30, 28);
    ctx.fillText('▲', W - 30, 48);

    // 200 m Metric Scale Bar
    const barPx = (200 / worldW) * W;
    ctx.fillStyle = 'rgba(15,23,42,0.84)';
    ctx.fillRect(14, H - 36, barPx + 24, 24);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(26, H - 22, barPx, 4);
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0', 24, H - 26);
    ctx.textAlign = 'right';
    ctx.fillText('200 m', 26 + barPx, H - 26);
  }, [showMap, historicalLayer, playerPose, showSurveyOverlay]);

  if (!showMap) return null;

  const utm = localToProjected(
    { x: playerPose.x, y: playerPose.y, z: playerPose.z },
    SPATIAL_REF
  );

  // N→S elevation cross-section through the Agora & Acropolis peak
  const profileNS = sampleElevationProfile(40, -280, 148, 640, 72);
  const maxY = 60;
  const minY = -8;
  const svgPts = profileNS
    .map((p, i) => {
      const px = (i / (profileNS.length - 1)) * 340;
      const py = 74 - ((p.y - minY) / (maxY - minY)) * 68;
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
  const seaY = 74 - ((0 - minY) / (maxY - minY)) * 68;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-labelledby="map-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setShowMap(false);
      }}
    >
      <div className="map-modal">
        <div className="modal-header">
          <div>
            <h2 id="map-title">Iasos — North-Up Orthographic Map (OSM Coastline + GLO-30)</h2>
            <div className="modal-sub">
              Local: X {playerPose.x.toFixed(1)} · Z {playerPose.z.toFixed(1)} · Y {playerPose.y.toFixed(1)} m
              {utm && (
                <>
                  {' · '}UTM 35N: E {utm.easting.toFixed(1)} · N {utm.northing.toFixed(1)} (EGM2008)
                </>
              )}
            </div>
          </div>
          <button className="sc-close" onClick={() => setShowMap(false)} aria-label="Close map">
            ×
          </button>
        </div>

        <div className="map-body">
          <div className="map-left">
            <canvas ref={canvasRef} width={380} height={460} className="map-canvas" />
            <div className="profile-box">
              <div className="profile-title">N→S Elevation Cross-Section (Mainland → Agora → Acropolis 53.9 m)</div>
              <svg width="340" height="80" viewBox="0 0 340 80" className="profile-svg">
                <line x1="0" y1={seaY} x2="340" y2={seaY} stroke="#38bdf8" strokeDasharray="4 3" strokeWidth="1" />
                <polyline fill="none" stroke="#d99b43" strokeWidth="2" points={svgPts} />
                <text x="4" y={seaY - 3} fill="#7dd3fc" fontSize="9">0 m sea</text>
                <text x="275" y="14" fill="#e2e8f0" fontSize="9">peak 54 m</text>
              </svg>
            </div>
            <div className="dem-credit">
              DEM: Copernicus GLO-30 (© DLR / Airbus) · Coastline: © OpenStreetMap contributors (ODbL, Bing trace)
            </div>
          </div>

          <div className="map-sidebar">
            <h3>Short Guided Tour</h3>
            <div className="shot-grid">
              {[
                { label: '1. Agora', id: 'wp-agora-north' },
                { label: '2. Bouleuterion', id: 'wp-bouleuterion-interior' },
                { label: '3. S. Agora', id: 'wp-south-agora' },
                { label: '4. Mosaics', id: 'wp-mosaics-court' },
                { label: '5. East Gate', id: 'wp-east-gate' },
                { label: '6. Theatre', id: 'wp-theatre-orchestra' },
                { label: '7. W. Harbour', id: 'wp-harbour-west' },
              ].map((stop) => {
                const wp = WAYPOINT_BY_ID.get(stop.id);
                if (!wp) return null;
                return (
                  <button
                    key={stop.id}
                    className="shot-btn"
                    onClick={() => teleportToWaypoint(wp, true)}
                  >
                    {stop.label}
                  </button>
                );
              })}
            </div>

            <div className="dem-credit" style={{ marginBottom: 10 }}>
              <strong>Coverage:</strong> 21 features (3 P1 hero · 15 P2 city · 1 P3 · 2 post-150 CE excluded) · 30 sources (E01–E30, incl. Villa I E27 & Spanu Fig. 1 E30) · 7 connected routes. Pending: E08 walls, E04 marble orders, E09 2021 DTM/CAD.
            </div>

            <h3>Validation Shots (A–F)</h3>
            <div className="shot-grid">
              {(['A', 'B', 'C', 'D', 'E', 'F'] as const).map((id) => (
                <button
                  key={id}
                  className="shot-btn"
                  onClick={() => jumpToValidationShot(id)}
                >
                  Shot {id}
                </button>
              ))}
            </div>

            <label className="setting-check" style={{ marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={showSurveyOverlay}
                onChange={(e) => setShowSurveyOverlay(e.target.checked)}
              />
              Show OSM & Spanu Fig. 1 survey control
            </label>

            <label className="setting-check" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={showDevOverlay}
                onChange={(e) => setShowDevOverlay(e.target.checked)}
              />
              Show 10 m grid & E02 Bouleuterion rulers
            </label>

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
                .slice(0, 6)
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
