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
 * Visually calibrated against real-life field photographs and Masturzo 1996/2007-08 metrics:
 *   - Thin-coursed Carian schist-rubble masonry with weathered corners
 *   - Unobstructed radial individual-brick terracotta voussoir arches (S, E, W)
 *   - Crisp flat dark top roof cap enclosing the ochre-plastered internal elliptical sail vault
 *   - Pale-gray dressed limestone imposts, pier plinths, corner quoins & doorway relieving arch
 *   - Natural stratified pale-gray limestone bedrock ledges hugging the slope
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
      {/* Natural stratified pale-gray limestone bedrock ledges around base */}
      <mesh
        geometry={geos.bedrockPlinthGeo}
        receiveShadow
        castShadow={qualityPreset === 'high'}
        material={kit.boulderRock}
      />

      {/* Structural thin-coursed schist-rubble masonry core (hollow chamber + 3 niches + upper piers) */}
      <mesh
        name="bakdakhin-core-masonry"
        geometry={geos.coreMasonryGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* Lower depressed burial sail vault & upper ochre-plastered internal elliptical sail vault */}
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
        material={mat(kit.plasterOchre, 'C')}
      />

      {/* Three unobstructed open upper arches with individual radial terracotta brick voussoirs */}
      {/* South arch (2.13 m clear span) */}
      <mesh
        name="bakdakhin-arch-south"
        position={[0, m.archSpringY, uhz - 0.34]}
        geometry={geos.southArchRingGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.houseRoof, 'B')}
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
        material={mat(kit.houseRoof, 'B')}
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
        material={mat(kit.houseRoof, 'B')}
      />
      <mesh
        position={[-(uhx - 0.34), m.archSpringY, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        geometry={geos.sideSpandrelGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />

      {/* Crisp flat dark top roof cap & subtle shoulder coping ledges */}
      <mesh
        name="bakdakhin-cornices"
        geometry={geos.corniceGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.limestoneDark, 'C')}
      />

      {/* Dressed limestone accents (doorway frame, segmental relieving arch, imposts, plinths, quoins) */}
      <mesh
        geometry={geos.southFacingGeo}
        castShadow={castShadows}
        receiveShadow
        material={mat(kit.dressedPaleStone, 'C')}
      />

      {/* Aged warm golden-ochre interior lime plaster lining (closed North wall & pier reveals) */}
      {showReconstructed && (
        <mesh
          name="bakdakhin-interior-plaster"
          geometry={geos.limePlasterGeo}
          receiveShadow
          material={mat(kit.housePlaster, 'C')}
        />
      )}
    </group>
  );
}
