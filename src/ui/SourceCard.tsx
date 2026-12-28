import { useEffect, useRef, useState } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';
import { CITATION_BY_ID, FEATURE_BY_ID, WAYPOINTS } from '../data/siteData.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { historianAudio } from '../audio/historianAudio.ts';

function ListenIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.8 5.2a9 9 0 0 1 0 13.6" />
    </svg>
  );
}

function WalkIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M9.5 21 11 14.5l3 2.5V21" />
      <path d="M7.5 11.5 11 9l3.5 1.5 2.5 2.5" />
      <path d="M11 9l-1 5.5" />
    </svg>
  );
}

function findWalkWaypointForFeature(
  featureId: string,
  center: { x: number; z: number },
  layer: string
) {
  const exact = WAYPOINTS.find(
    (w) => w.featureId === featureId && w.sceneLayers.includes(layer as 'roman_150ce' | 'evidence_now')
  );
  if (exact) return exact;
  const pool = WAYPOINTS.filter((w) =>
    w.sceneLayers.includes(layer as 'roman_150ce' | 'evidence_now')
  );
  const candidates = pool.length > 0 ? pool : WAYPOINTS;
  let best = candidates[0];
  let bestD = Infinity;
  for (const w of candidates) {
    const d = Math.hypot(w.position.x - center.x, w.position.z - center.z);
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

type DrawerTab = 'overview' | 'evidence' | 'sources';

const ATTR_LABELS: Record<string, string> = {
  position: 'Position',
  footprint: 'Footprint',
  elevation: 'Elevation',
  dating: 'Dating',
  function: 'Function',
  facadeOrRoof: 'Facade & Roof',
  materials: 'Materials',
  accessibility: 'Walk Access',
};

const HERITAGE_BADGE_COLORS: Record<string, string> = {
  A: '#3b6ea5', // muted slate blue
  B: '#2b7a78', // sage teal
  C: '#b47429', // warm ochre
  D: '#7a528c', // muted plum
  '?': '#52606d',
};

/**
 * Museum-style Field Guide drawer opened deliberately via `E` hotkey, `Field Guide` button,
 * or Map menu (NEVER hijacking mouse drags while walking).
 */
export function SourceCard() {
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const tooltipFeature = useIasosStore((s) => s.tooltipFeature);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const clearFeatureTooltip = useIasosStore((s) => s.clearFeatureTooltip);
  const teleportToWaypoint = useIasosStore((s) => s.teleportToWaypoint);
  const historianFeatureAudioId = useIasosStore((s) => s.historianFeatureAudioId);
  const [tab, setTab] = useState<DrawerTab>('overview');
  const cardRef = useRef<HTMLElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTab('overview');
  }, [selectedFeatureId]);

  // Dismiss compact tooltip when tapping/clicking anywhere outside it
  useEffect(() => {
    if (!tooltipFeature || selectedFeatureId) return;
    let active = false;
    const raf = window.requestAnimationFrame(() => {
      active = true;
    });
    const onPointerDown = (e: PointerEvent) => {
      if (!active) return;
      if (tooltipRef.current && !tooltipRef.current.contains(e.target as Node)) {
        clearFeatureTooltip(tooltipFeature.id);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [tooltipFeature, selectedFeatureId, clearFeatureTooltip]);

  // Dismiss drawer when tapping/clicking anywhere outside it
  useEffect(() => {
    if (!selectedFeatureId) return;
    let active = false;
    const raf = window.requestAnimationFrame(() => {
      active = true;
    });
    const onPointerDown = (e: PointerEvent) => {
      if (!active) return;
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        selectFeature(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [selectedFeatureId, selectFeature]);

  // Step 1: compact building tooltip shown on tap (never auto-opens full Field Guide)
  if (!selectedFeatureId && tooltipFeature) {
    const tipFeat = FEATURE_BY_ID.get(tooltipFeature.id);
    if (!tipFeat) return null;
    const walkTarget = findWalkWaypointForFeature(tipFeat.id, tipFeat.center, historicalLayer);
    const left = Math.max(12, Math.min(window.innerWidth - 296, tooltipFeature.x - 142));
    const top = Math.max(68, Math.min(window.innerHeight - 110, tooltipFeature.y - 84));
    return (
      <div
        ref={tooltipRef}
        className="fg-tooltip"
        style={{ left: `${left}px`, top: `${top}px` }}
        onPointerDown={(e) => e.stopPropagation()}
        role="group"
        aria-label={`${tipFeat.label} quick actions`}
      >
        <button
          type="button"
          className="fg-tooltip-main"
          onClick={(e) => {
            e.stopPropagation();
            selectFeature(tooltipFeature.id);
          }}
          aria-label={`Open Field Guide for ${tipFeat.label}`}
        >
          <span className="fg-tooltip-kicker">{tipFeat.district}</span>
          <span className="fg-tooltip-title">{tipFeat.label}</span>
          <span className="fg-tooltip-cta">Tap for Field Guide ›</span>
        </button>
        {walkTarget && (
          <button
            type="button"
            className="fg-tooltip-walk"
            title={`Walk to ${tipFeat.label}`}
            aria-label={`Walk to ${tipFeat.label}`}
            onClick={(e) => {
              e.stopPropagation();
              teleportToWaypoint(walkTarget, true);
              clearFeatureTooltip(tooltipFeature.id);
            }}
          >
            <WalkIcon />
          </button>
        )}
        <button
          type="button"
          className={`fg-tooltip-listen ${historianFeatureAudioId === tipFeat.id ? 'active' : ''}`}
          title={
            historianFeatureAudioId === tipFeat.id
              ? `Stop audio for ${tipFeat.label}`
              : `Listen to historian about ${tipFeat.label}`
          }
          aria-label={`Listen about ${tipFeat.label}`}
          onClick={(e) => {
            e.stopPropagation();
            if (historianFeatureAudioId === tipFeat.id) {
              historianAudio.stopFeatureNarration();
            } else {
              historianAudio.playFeatureNarration(tipFeat.id, tipFeat.summary);
            }
          }}
        >
          <ListenIcon />
        </button>
      </div>
    );
  }

  if (!selectedFeatureId) return null;
  const feature = FEATURE_BY_ID.get(selectedFeatureId);
  if (!feature) return null;

  return (
    <aside ref={cardRef} className="fg-drawer" role="dialog" aria-labelledby="fg-title">
      <div className="fg-header">
        <div className="fg-head-text">
          <div className="fg-kicker">Field Guide · {feature.district}</div>
          <h2 id="fg-title" className="fg-title">
            {feature.label}
          </h2>
          <div className="fg-sub">
            {feature.bilingualLabel ? `${feature.bilingualLabel} · ` : ''}
            {feature.phaseInterval.label}
          </div>
          <button
            type="button"
            className={`fg-listen-btn ${historianFeatureAudioId === feature.id ? 'active' : ''}`}
            onClick={() => {
              if (historianFeatureAudioId === feature.id) {
                historianAudio.stopFeatureNarration();
              } else {
                historianAudio.playFeatureNarration(feature.id, feature.summary);
              }
            }}
          >
            <ListenIcon />
            {historianFeatureAudioId === feature.id ? 'Stop Audio' : 'Listen to Historian'}
          </button>
        </div>
        <button
          className="fg-close"
          aria-label="Close field guide (Esc)"
          title="Close (Esc)"
          onClick={() => selectFeature(null)}
        >
          ×
        </button>
      </div>

      {(feature.provisional || feature.conditionalInclusion) && (
        <div className="fg-tags">
          {feature.provisional && <span className="fg-tag fg-tag-amber">Provisional position</span>}
          {feature.conditionalInclusion && (
            <span className="fg-tag fg-tag-plum">Conditional 2nd c. CE</span>
          )}
        </div>
      )}

      <nav className="fg-tabs" role="tablist" aria-label="Field Guide sections">
        {([
          ['overview', 'Overview'],
          ['evidence', 'Evidence'],
          ['sources', `Sources (${feature.sourceIds.length})`],
        ] as Array<[DrawerTab, string]>).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`fg-tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="fg-body">
        {tab === 'overview' && (
          <>
            <p className="fg-summary">{feature.summary}</p>

            <div className="fg-block">
              <h3>What is known</h3>
              <ul className="fg-list">
                {feature.knownFacts.map((fact, idx) => (
                  <li key={idx}>{fact}</li>
                ))}
              </ul>
            </div>

            {feature.conjecturalNotes.length > 0 && (
              <div className="fg-callout">
                <h3>What is reconstructed</h3>
                <ul className="fg-list">
                  {feature.conjecturalNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            {feature.alternatives.length > 0 && (
              <div className="fg-block">
                <h3>Scholarly debates</h3>
                <ul className="fg-list">
                  {feature.alternatives.map((alt, idx) => (
                    <li key={idx}>{alt}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {tab === 'evidence' && (
          <>
            <p className="fg-helper">
              Each aspect of this monument is rated independently from <strong>A (Measured)</strong> to <strong>D (Hypothetical)</strong>.
            </p>
            <div className="fg-conf-grid">
              {Object.entries(feature.attributeConfidence).map(([key, val]) => {
                const meta = getConfidenceMeta(val);
                const bg = HERITAGE_BADGE_COLORS[meta.code] ?? '#52606d';
                return (
                  <div className="fg-conf-row" key={key}>
                    <span className="fg-conf-label">{ATTR_LABELS[key] ?? key}</span>
                    <span className="fg-conf-pill" style={{ backgroundColor: bg }}>
                      {meta.code} · {meta.label.split(' ')[0]}
                    </span>
                  </div>
                );
              })}
            </div>

            {feature.measuredSpans.length > 0 && (
              <div className="fg-block">
                <h3>Measured dimensions ({feature.id === 'bouleuterion' ? 'E02 Table 1' : 'Source'})</h3>
                <table className="fg-table">
                  <thead>
                    <tr>
                      <th>Span</th>
                      <th>Feature</th>
                      <th>Photo. (m)</th>
                      <th>Laser (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feature.measuredSpans.map((sp) => (
                      <tr key={sp.marker}>
                        <td><strong>{sp.marker}</strong></td>
                        <td>{sp.description}</td>
                        <td>{(sp.photogrammetryMeters ?? sp.traditionalMeters)?.toFixed(3) ?? '—'}</td>
                        <td>{sp.laserMeters?.toFixed(3) ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'sources' && (
          <div className="fg-sources">
            {feature.sourceIds.map((sid) => {
              const c = CITATION_BY_ID.get(sid);
              if (!c) return null;
              return (
                <div className="fg-source-card" key={sid}>
                  <div className="fg-source-top">
                    <span className="fg-source-id">{sid}</span>
                    <span className="fg-source-status">{c.accessStatus.replace('_', ' ')}</span>
                  </div>
                  <div className="fg-source-title">
                    {c.urlOrRef.startsWith('http') ? (
                      <a href={c.urlOrRef} target="_blank" rel="noreferrer">
                        {c.title}
                      </a>
                    ) : (
                      <span>{c.title}</span>
                    )}
                  </div>
                  <div className="fg-source-meta">
                    {c.authorsOrInstitution} · {c.pageOrFigure}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="fg-footer">
        <span>Click outside, <strong>Esc</strong>, or <strong>E</strong> to close</span>
      </div>
    </aside>
  );
}
