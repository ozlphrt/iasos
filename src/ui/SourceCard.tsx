import { useEffect, useRef, useState } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';
import { CITATION_BY_ID, FEATURE_BY_ID } from '../data/siteData.ts';
import { getConfidenceMeta } from '../data/schemas.ts';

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
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const clearFeatureTooltip = useIasosStore((s) => s.clearFeatureTooltip);
  const [tab, setTab] = useState<DrawerTab>('overview');
  const cardRef = useRef<HTMLElement>(null);
  const tooltipRef = useRef<HTMLButtonElement>(null);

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
    const left = Math.max(12, Math.min(window.innerWidth - 282, tooltipFeature.x - 135));
    const top = Math.max(68, Math.min(window.innerHeight - 110, tooltipFeature.y - 84));
    return (
      <button
        ref={tooltipRef}
        type="button"
        className="fg-tooltip"
        style={{ left: `${left}px`, top: `${top}px` }}
        onPointerDown={(e) => e.stopPropagation()}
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
