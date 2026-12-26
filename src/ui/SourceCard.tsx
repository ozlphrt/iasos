import { useIasosStore } from '../state/useIasosStore.ts';
import { CITATION_BY_ID, FEATURE_BY_ID } from '../data/siteData.ts';
import { getConfidenceMeta } from '../data/schemas.ts';

export function SourceCard() {
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const selectFeature = useIasosStore((s) => s.selectFeature);

  if (!selectedFeatureId) return null;
  const feature = FEATURE_BY_ID.get(selectedFeatureId);
  if (!feature) return null;

  return (
    <aside className="source-card" role="dialog" aria-labelledby="sc-title">
      <div className="sc-header">
        <div>
          <div className="sc-district">{feature.district}</div>
          <h2 id="sc-title" className="sc-title">
            {feature.label}
          </h2>
          {feature.bilingualLabel && (
            <div className="sc-bilingual">{feature.bilingualLabel}</div>
          )}
        </div>
        <button
          className="sc-close"
          aria-label="Close source card"
          onClick={() => selectFeature(null)}
        >
          ×
        </button>
      </div>

      <div className="sc-badges">
        <span className="badge badge-phase">{feature.phaseInterval.label}</span>
        {feature.provisional && <span className="badge badge-amber">Provisional position</span>}
        {feature.conditionalInclusion && (
          <span className="badge badge-purple">Conditional 2nd c. CE</span>
        )}
      </div>

      <p className="sc-summary">{feature.summary}</p>

      <div className="sc-section">
        <h3>Confidence by Attribute</h3>
        <div className="conf-grid">
          {Object.entries(feature.attributeConfidence).map(([key, val]) => {
            const meta = getConfidenceMeta(val);
            return (
              <div className="conf-item" key={key}>
                <span className="conf-key">{key}</span>
                <span className="conf-chip" style={{ backgroundColor: meta.color }}>
                  {meta.code} · {meta.label.split(' ')[0]}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {feature.measuredSpans.length > 0 && (
        <div className="sc-section">
          <h3>Measured Spans ({feature.id === 'bouleuterion' ? 'E02 Table 1' : 'Source'})</h3>
          <div className="span-table-wrap">
            <table className="span-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Description</th>
                  <th>Photo./Trad. (m)</th>
                  <th>Laser (m)</th>
                </tr>
              </thead>
              <tbody>
                {feature.measuredSpans.slice(0, 6).map((sp) => (
                  <tr key={sp.marker}>
                    <td>
                      <strong>{sp.marker}</strong>
                    </td>
                    <td>{sp.description}</td>
                    <td>
                      {(sp.photogrammetryMeters ?? sp.traditionalMeters)?.toFixed(3) ?? '—'}
                    </td>
                    <td>{sp.laserMeters?.toFixed(3) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="sc-section">
        <h3>Known Facts</h3>
        <ul>
          {feature.knownFacts.map((fact, idx) => (
            <li key={idx}>{fact}</li>
          ))}
        </ul>
      </div>

      {feature.conjecturalNotes.length > 0 && (
        <div className="sc-section">
          <h3>Reconstructed / Conjectural Choices</h3>
          <ul>
            {feature.conjecturalNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      {feature.alternatives.length > 0 && (
        <div className="sc-section">
          <h3>Alternative Interpretations & Notes</h3>
          <ul>
            {feature.alternatives.map((alt, idx) => (
              <li key={idx}>{alt}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="sc-section">
        <h3>References</h3>
        <div className="citation-list">
          {feature.sourceIds.map((sid) => {
            const c = CITATION_BY_ID.get(sid);
            if (!c) return null;
            return (
              <div className="citation-item" key={sid}>
                <strong>{sid}</strong> ·{' '}
                {c.urlOrRef.startsWith('http') ? (
                  <a href={c.urlOrRef} target="_blank" rel="noreferrer">
                    {c.title}
                  </a>
                ) : (
                  <span>{c.title}</span>
                )}
                <div className="citation-meta">
                  {c.authorsOrInstitution} · {c.pageOrFigure} · Status: {c.accessStatus}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
