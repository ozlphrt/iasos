import { useEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { BAKDAKHIN_METRICS, buildBakdakhinGeometries } from './bakdakhinGeometry.ts';
import { sampleTerrainHeight } from './terrain.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';

interface BakdakhinTombComplexProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  seed?: number;
  onSelect: () => void;
}

/**
 * Bakdakhin / Horologhion Monumental Tomb ("Saat Kulesi") — Northern Mainland Cemetery No. 1.
 *
 * Displayed across both historical composite and Evidence views per owner scope update
 * (`docs/IASOS_BAKDAKHIN_IMPLEMENTATION.md`). Measured structural shell is preserved in
 * Strict Evidence Mode; conjectural limestone facing, lime plaster false ashlar, and
 * slender front columns are cleanly separated and tagged with confidence tiers.
 */
export function BakdakhinTombComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  qualityPreset,
  seed = 1500,
  onSelect,
}: BakdakhinTombComplexProps) {
  const m = BAKDAKHIN_METRICS;
  const baseY = useMemo(() => sampleTerrainHeight(m.anchorX, m.anchorZ), [m.anchorX, m.anchorZ]);
  const geos = useMemo(() => buildBakdakhinGeometries(seed), [seed]);

  useEffect(() => {
    return () => geos.dispose();
  }, [geos]);

  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const showReconstructed = isRoman && !isStrict;
  const uhx = m.upperExtW * 0.5;
  const uhz = m.upperExtD * 0.5;
  const castShadows = qualityPreset !== 'low';

  return (
    <group
      name="feature-bakdakhin-tomb"
      position={[m.anchorX, baseY, m.anchorZ]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Stepped natural bedrock foundation matching north-sloping ground */}
      <mesh
        geometry={geos.bedrockPlinthGeo}
        receiveShadow
        castShadow={qualityPreset === 'high'}
        material={kit.boulderRock}
      />

      {/* Structural masonry core (measured/provisional shell, hollow chamber + 3 arcosolia niches) */}
      <mesh
        name="bakdakhin-core-masonry"
        geometry={geos.coreMasonryGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* Depressed lower chamber sail vault & raised elliptical upper pavilion sail vault */}
      <mesh
        name="bakdakhin-lower-vault"
        geometry={geos.lowerVaultGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.limestoneWall, 'B')}
      />
      <mesh
        name="bakdakhin-upper-vault"
        geometry={geos.upperVaultGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(isRoman ? kit.limestoneWall : kit.masonryLimestone, 'C')}
      />

      {/* Three real open upper arches with radial 0.30 m terracotta brick voussoir rings */}
      {/* South arch (2.13 m clear span) */}
      <mesh
        name="bakdakhin-arch-south"
        position={[0, m.archSpringY, uhz - 0.34]}
        geometry={geos.southArchRingGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.terracottaRoof, 'B')}
      />
      <mesh
        position={[0, m.archSpringY, uhz - 0.34]}
        geometry={geos.southSpandrelGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* East arch (2.07 m clear span) */}
      <mesh
        name="bakdakhin-arch-east"
        position={[uhx - 0.34, m.archSpringY, 0]}
        rotation={[0, Math.PI / 2, 0]}
        geometry={geos.sideArchRingGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.terracottaRoof, 'B')}
      />
      <mesh
        position={[uhx - 0.34, m.archSpringY, 0]}
        rotation={[0, Math.PI / 2, 0]}
        geometry={geos.sideSpandrelGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* West arch (2.07 m clear span) */}
      <mesh
        name="bakdakhin-arch-west"
        position={[-(uhx - 0.34), m.archSpringY, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        geometry={geos.sideArchRingGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.terracottaRoof, 'B')}
      />
      <mesh
        position={[-(uhx - 0.34), m.archSpringY, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        geometry={geos.sideSpandrelGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* Articulated dividing cornices (distinct front/side/rear datums) & stepped south transition */}
      <mesh
        name="bakdakhin-cornices"
        geometry={geos.corniceGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.limestoneTrim, 'C')}
      />

      {/* Reconstructed ancient finishes (hidden in Strict Evidence Mode) */}
      {showReconstructed && (
        <group name="bakdakhin-reconstructed-finishes">
          {/* Five courses × 0.46 m dressed limestone facing on south lower facade */}
          <mesh
            geometry={geos.southFacingGeo}
            castShadow={castShadows}
            receiveShadow
            material={mat(kit.dressedPaleStone, 'C')}
          />
          {/* Smooth cream-white lime plaster with incised alternating 0.43/0.38 m false ashlar */}
          <mesh
            geometry={geos.limePlasterGeo}
            receiveShadow
            material={mat(kit.housePlaster, 'C')}
          />
          {/* Slender reconstructed front columns (0.20 m dia × 2.37 m) with simple Attic/Tuscan profiles */}
          {[-1, 1].map((side) => {
            const cx = side * (m.southArchSpan * 0.5 + m.frontColumnRecess * 0.45);
            const cz = uhz - m.frontColumnRecess * 0.55;
            const shaftH = m.frontColumnH - 0.44;
            return (
              <group key={`bk-col-${side}`} position={[cx, m.frontUpperDatumY + 0.28, cz]}>
                <mesh position={[0, 0.06, 0]} castShadow={castShadows} material={mat(kit.limestoneTrim, 'D')}>
                  <cylinderGeometry args={[0.135, 0.145, 0.12, 16]} />
                </mesh>
                <mesh
                  position={[0, 0.12 + shaftH * 0.5, 0]}
                  castShadow={castShadows}
                  receiveShadow
                  material={mat(kit.dressedPaleStone, 'D')}
                >
                  <cylinderGeometry args={[0.092, m.frontColumnDia * 0.5, shaftH, 16]} />
                </mesh>
                <mesh position={[0, 0.12 + shaftH + 0.06, 0]} castShadow={castShadows} material={mat(kit.limestoneTrim, 'D')}>
                  <boxGeometry args={[0.27, 0.12, 0.27]} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}
