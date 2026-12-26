"""
Pure-Python Copernicus GLO-30 GeoTIFF (COG) reader, hillshade verifier, and
UTM Zone 35N (EPSG:32635) derived terrain exporter for Iasos 150 CE.

Zero GDAL / rasterio / pyproj dependency — uses only stdlib (struct, zlib, math, json)
plus numpy and Pillow.
"""

from __future__ import annotations
import json
import math
import struct
import sys
import zlib
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RAW_TIF = ROOT / "research" / "sources" / "raw" / "E16_Copernicus_GLO30_N37_E027.tif"
OSM_COAST_JSON = ROOT / "data" / "site" / "osm-coastline-iasos.json"
VERIFY_PNG = ROOT / "research" / "paradata" / "copdem_iasos_verify.png"
NEAR_OUT = ROOT / "data" / "site" / "terrain-near.json"
DISTANT_OUT = ROOT / "data" / "site" / "terrain-distant.json"


# --- WGS84 <-> UTM Zone 35N (EPSG:32635) Transverse Mercator (exact Snyder/Karney series) ---
WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F
WGS84_EP2 = WGS84_E2 / (1.0 - WGS84_E2)
UTM_K0 = 0.9996
UTM_ZONE = 35
UTM_LON0 = math.radians((UTM_ZONE - 1) * 6 - 180 + 3)  # 27°E


def wgs84_to_utm35n(lon_deg: float, lat_deg: float) -> tuple[float, float]:
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat = math.sin(lat)
    cos_lat = math.cos(lat)
    tan_lat = math.tan(lat)

    N = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    T = tan_lat * tan_lat
    C = WGS84_EP2 * cos_lat * cos_lat
    A = cos_lat * (lon - UTM_LON0)

    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2
    M = WGS84_A * (
        (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * lat
        - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * math.sin(2 * lat)
        + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * math.sin(4 * lat)
        - (35.0 * e6 / 3072.0) * math.sin(6 * lat)
    )

    easting = 500000.0 + UTM_K0 * N * (
        A
        + (1 - T + C) * A**3 / 6.0
        + (5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * A**5 / 120.0
    )
    northing = UTM_K0 * (
        M
        + N * tan_lat * (
            A * A / 2.0
            + (5 - T + 9 * C + 4 * C * C) * A**4 / 24.0
            + (61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * A**6 / 720.0
        )
    )
    return easting, northing


def utm35n_to_wgs84(easting: float, northing: float) -> tuple[float, float]:
    e1 = (1.0 - math.sqrt(1.0 - WGS84_E2)) / (1.0 + math.sqrt(1.0 - WGS84_E2))
    x = easting - 500000.0
    y = northing
    M = y / UTM_K0
    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2
    mu = M / (WGS84_A * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256))

    phi1 = (
        mu
        + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
        + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
        + (151 * e1**3 / 96) * math.sin(6 * mu)
        + (1097 * e1**4 / 512) * math.sin(8 * mu)
    )

    sin_p = math.sin(phi1)
    cos_p = math.cos(phi1)
    tan_p = math.tan(phi1)
    N1 = WGS84_A / math.sqrt(1 - e2 * sin_p * sin_p)
    T1 = tan_p * tan_p
    C1 = WGS84_EP2 * cos_p * cos_p
    R1 = WGS84_A * (1 - e2) / ((1 - e2 * sin_p * sin_p) ** 1.5)
    D = x / (N1 * UTM_K0)

    lat = phi1 - (N1 * tan_p / R1) * (
        D * D / 2
        - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * WGS84_EP2) * D**4 / 24
        + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * WGS84_EP2 - 3 * C1 * C1) * D**6 / 720
    )
    lon = UTM_LON0 + (
        D
        - (1 + 2 * T1 + C1) * D**3 / 6
        + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * WGS84_EP2 + 24 * T1 * T1) * D**5 / 120
    ) / cos_p
    return math.degrees(lon), math.degrees(lat)


# --- Minimal Float32 Tiled GeoTIFF / COG Reader ---
class GeoTiffReader:
    def __init__(self, path: Path):
        self.f = open(path, "rb")
        header = self.f.read(8)
        byte_order, magic, ifd_offset = struct.unpack("<2sHI", header) if header[:2] == b"II" else struct.unpack(">2sHI", header)
        if magic != 42:
            raise ValueError(f"Unsupported TIFF magic: {magic}")
        self.endian = "<" if byte_order == b"II" else ">"
        self.tags = self._read_ifd(ifd_offset)
        self.width = self._scalar(256)
        self.height = self._scalar(257)
        self.compression = self._scalar(259, 1)
        self.predictor = self._scalar(317, 1)
        self.sample_format = self._scalar(339, 3)
        self.bits = self._scalar(258, 32)
        self.tile_w = self._scalar(322, 0)
        self.tile_h = self._scalar(323, 0)
        self.tile_offsets = self._array(324) if 324 in self.tags else []
        self.tile_counts = self._array(325) if 325 in self.tags else []
        self.pixel_scale = self._array(33550)
        self.tiepoint = self._array(33922)
        self.tiles_across = math.ceil(self.width / self.tile_w) if self.tile_w else 0
        self.tile_cache: dict[int, np.ndarray] = {}

        # Origin (top-left pixel corner/center per tiepoint)
        self.ox = self.tiepoint[3] - self.tiepoint[0] * self.pixel_scale[0]
        self.oy = self.tiepoint[4] + self.tiepoint[1] * self.pixel_scale[1]
        self.dx = self.pixel_scale[0]
        self.dy = self.pixel_scale[1]

    def _read_ifd(self, offset: int) -> dict[int, tuple[int, int, bytes]]:
        self.f.seek(offset)
        count = struct.unpack(self.endian + "H", self.f.read(2))[0]
        raw = self.f.read(count * 12)
        tags: dict[int, tuple[int, int, bytes]] = {}
        for i in range(count):
            tag, typ, cnt = struct.unpack_from(self.endian + "HHI", raw, i * 12)
            val_bytes = raw[i * 12 + 8 : i * 12 + 12]
            tags[tag] = (typ, cnt, val_bytes)
        return tags

    def _type_info(self, typ: int) -> tuple[str, int]:
        return {
            1: ("B", 1),
            2: ("s", 1),
            3: ("H", 2),
            4: ("I", 4),
            5: ("II", 8),
            11: ("f", 4),
            12: ("d", 8),
        }[typ]

    def _array(self, tag: int) -> list:
        typ, cnt, val_bytes = self.tags[tag]
        fmt, sz = self._type_info(typ)
        total = cnt * sz
        if total <= 4:
            data = val_bytes[:total]
        else:
            off = struct.unpack(self.endian + "I", val_bytes)[0]
            self.f.seek(off)
            data = self.f.read(total)
        if typ == 5:
            out = []
            for i in range(cnt):
                n, d = struct.unpack_from(self.endian + "II", data, i * 8)
                out.append(n / d)
            return out
        return list(struct.unpack(self.endian + fmt * cnt, data))

    def _scalar(self, tag: int, default=None):
        if tag not in self.tags:
            return default
        return self._array(tag)[0]

    def _decode_tile(self, tile_idx: int) -> np.ndarray:
        if tile_idx in self.tile_cache:
            return self.tile_cache[tile_idx]
        off = self.tile_offsets[tile_idx]
        cnt = self.tile_counts[tile_idx]
        self.f.seek(off)
        raw = self.f.read(cnt)
        if self.compression == 8:  # Deflate
            raw = zlib.decompress(raw)
        elif self.compression != 1:
            raise ValueError(f"Unsupported TIFF compression: {self.compression}")

        bps = self.bits // 8
        row_bytes = self.tile_w * bps
        if self.predictor == 3:  # Floating-point horizontal differencing
            buf = np.frombuffer(raw, dtype=np.uint8).reshape(self.tile_h, row_bytes).copy()
            # Undo horizontal byte delta
            for c in range(1, row_bytes):
                buf[:, c] = (buf[:, c].astype(np.uint16) + buf[:, c - 1].astype(np.uint16)) & 0xFF
            # Undo byte interleaving (TIFF predictor 3 stores MSBs then LSBs in big-endian order)
            out = np.empty((self.tile_h, self.tile_w, bps), dtype=np.uint8)
            for b in range(bps):
                out[:, :, bps - 1 - b] = buf[:, b * self.tile_w : (b + 1) * self.tile_w]
            arr = out.reshape(-1).view("<f4").reshape(self.tile_h, self.tile_w)
        elif self.predictor == 2:
            arr = np.frombuffer(raw, dtype="<f4").reshape(self.tile_h, self.tile_w).copy()
        else:
            arr = np.frombuffer(raw, dtype="<f4").reshape(self.tile_h, self.tile_w).copy()

        self.tile_cache[tile_idx] = arr
        return arr

    def sample_window(self, lon_min: float, lon_max: float, lat_min: float, lat_max: float) -> tuple[np.ndarray, float, float]:
        c0 = max(0, int(math.floor((lon_min - self.ox) / self.dx)))
        c1 = min(self.width, int(math.ceil((lon_max - self.ox) / self.dx)))
        r0 = max(0, int(math.floor((self.oy - lat_max) / self.dy)))
        r1 = min(self.height, int(math.ceil((self.oy - lat_min) / self.dy)))

        out = np.zeros((r1 - r0, c1 - c0), dtype=np.float32)
        for r in range(r0, r1):
            ty = r // self.tile_h
            ir = r % self.tile_h
            for c in range(c0, c1):
                tx = c // self.tile_w
                ic = c % self.tile_w
                tile = self._decode_tile(ty * self.tiles_across + tx)
                out[r - r0, c - c0] = tile[ir, ic]

        # Return array plus exact lon of col 0 and lat of row 0 (pixel centers)
        return out, self.ox + (c0 + 0.5) * self.dx, self.oy - (r0 + 0.5) * self.dy

    def sample_bilinear(self, lon: float, lat: float) -> float:
        fx = (lon - self.ox) / self.dx - 0.5
        fy = (self.oy - lat) / self.dy - 0.5
        c0 = max(0, min(self.width - 2, int(math.floor(fx))))
        r0 = max(0, min(self.height - 2, int(math.floor(fy))))
        tx = max(0.0, min(1.0, fx - c0))
        ty = max(0.0, min(1.0, fy - r0))

        def px(r: int, c: int) -> float:
            tyi, ir = divmod(r, self.tile_h)
            txi, ic = divmod(c, self.tile_w)
            return float(self._decode_tile(tyi * self.tiles_across + txi)[ir, ic])

        h00 = px(r0, c0)
        h10 = px(r0, c0 + 1)
        h01 = px(r0 + 1, c0)
        h11 = px(r0 + 1, c0 + 1)
        h0 = h00 * (1 - tx) + h10 * tx
        h1 = h01 * (1 - tx) + h11 * tx
        return h0 * (1 - ty) + h1 * ty

    def close(self):
        self.f.close()


def render_verify_png(arr: np.ndarray, lon0: float, lat0: float, dx: float, dy: float, out_path: Path):
    rows, cols = arr.shape
    scale = 10
    gy, gx = np.gradient(arr)
    # Approximate metres per pixel at 37.28 N
    mx = dx * 111320.0 * math.cos(math.radians(lat0))
    my = dy * 110540.0
    nx = -gx / mx
    ny = gy / my
    nz = np.ones_like(arr)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx / norm, ny / norm, nz / norm
    # NW sun light for classic cartographic hillshade
    lx, ly, lz = -0.55, 0.55, 0.63
    shade = np.clip(nx * lx + ny * ly + nz * lz, 0.0, 1.0)

    rgb = np.zeros((rows, cols, 3), dtype=np.uint8)
    sea = arr <= 0.05
    rgb[sea] = np.array([28, 92, 118], dtype=np.uint8)
    land = ~sea
    t = np.clip(arr / 65.0, 0.0, 1.0)
    r = (145 + t * 85) * (0.45 + 0.55 * shade)
    g = (158 + t * 55) * (0.45 + 0.55 * shade)
    b = (118 + t * 70) * (0.45 + 0.55 * shade)
    rgb[land, 0] = np.clip(r[land], 0, 255).astype(np.uint8)
    rgb[land, 1] = np.clip(g[land], 0, 255).astype(np.uint8)
    rgb[land, 2] = np.clip(b[land], 0, 255).astype(np.uint8)

    img = Image.fromarray(rgb).resize((cols * scale, rows * scale), Image.NEAREST)
    draw = ImageDraw.Draw(img)

    # Coordinate grid labels every 10 pixels
    for ri in range(0, rows, 10):
        y = ri * scale
        draw.line([(0, y), (cols * scale, y)], fill=(255, 255, 255), width=1)
        draw.text((4, y + 2), f"{lat0 - ri * dy:.4f}N", fill=(255, 240, 160))
    for ci in range(0, cols, 10):
        x = ci * scale
        draw.line([(x, 0), (x, rows * scale)], fill=(255, 255, 255), width=1)
        draw.text((x + 2, 4), f"{lon0 + ci * dx:.4f}E", fill=(255, 240, 160))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path)
    print(f"Saved diagnostic hillshade: {out_path} ({cols}x{rows} px -> {cols*scale}x{rows*scale})")


def gaussian_smooth(arr: np.ndarray, sigma: float) -> np.ndarray:
    """Pure-NumPy separable 2D Gaussian filter using edge padding."""
    if sigma <= 0.0:
        return arr.copy()
    radius = max(1, int(math.ceil(3.0 * sigma)))
    xs = np.arange(-radius, radius + 1, dtype=np.float32)
    kernel = np.exp(-0.5 * (xs / sigma) ** 2)
    kernel /= kernel.sum()

    # Convolve along columns (axis=1)
    padded = np.pad(arr.astype(np.float32), ((0, 0), (radius, radius)), mode="edge")
    temp = np.zeros_like(arr, dtype=np.float32)
    for i, w in enumerate(kernel):
        temp += w * padded[:, i : i + arr.shape[1]]

    # Convolve along rows (axis=0)
    padded_r = np.pad(temp, ((radius, radius), (0, 0)), mode="edge")
    out = np.zeros_like(arr, dtype=np.float32)
    for i, w in enumerate(kernel):
        out += w * padded_r[i : i + arr.shape[0], :]
    return out


def apply_seabed_falloff(grid: np.ndarray, step_m: float, max_depth: float = 6.5) -> np.ndarray:
    """
    Visual-only seabed depth approximation where GLO-30 reports 0.0 (open sea).
    Applies shoreline-band Gaussian smoothing to remove 30 m square pixel staircases.
    NOT hydrographic bathymetry — used only so shallow coastal tinting reads naturally.
    """
    rows, cols = grid.shape
    is_sea = grid <= 0.05
    if not np.any(is_sea):
        return grid
    out = grid.copy()
    # Simple iterative BFS-style manhattan/euclidean distance proxy in pixels (fast & clean)
    dist = np.full((rows, cols), 9999.0, dtype=np.float32)
    dist[~is_sea] = 0.0
    # Forward pass
    for r in range(rows):
        for c in range(cols):
            d = dist[r, c]
            if d == 0.0:
                continue
            if r > 0:
                d = min(d, dist[r - 1, c] + 1.0)
            if c > 0:
                d = min(d, dist[r, c - 1] + 1.0)
            if r > 0 and c > 0:
                d = min(d, dist[r - 1, c - 1] + 1.414)
            if r > 0 and c < cols - 1:
                d = min(d, dist[r - 1, c + 1] + 1.414)
            dist[r, c] = d
    # Backward pass
    for r in range(rows - 1, -1, -1):
        for c in range(cols - 1, -1, -1):
            d = dist[r, c]
            if d == 0.0:
                continue
            if r < rows - 1:
                d = min(d, dist[r + 1, c] + 1.0)
            if c < cols - 1:
                d = min(d, dist[r, c + 1] + 1.0)
            if r < rows - 1 and c < cols - 1:
                d = min(d, dist[r + 1, c + 1] + 1.414)
            if r < rows - 1 and c > 0:
                d = min(d, dist[r + 1, c - 1] + 1.414)
            dist[r, c] = d

    sea_depth = -np.minimum(max_depth, 0.35 + (dist * step_m) * 0.14)
    out[is_sea] = sea_depth[is_sea]

    # Smooth the shoreline band organically so the 0.0 m contour has zero 30 m zigzags
    # while keeping high-elevation peaks (Acropolis ~53.9 m) crisp.
    smoothed = gaussian_smooth(out, sigma=2.2)
    mask = np.clip((12.0 - out) / 12.0, 0.0, 1.0)
    out = out * (1.0 - mask) + smoothed * mask
    return out


def chaikin_smooth(pts: list[tuple[float, float]], iterations: int = 3) -> list[tuple[float, float]]:
    """Corner-cutting Chaikin curve smoother for open polylines (keeps endpoints pinned)."""
    cur = pts
    for _ in range(iterations):
        if len(cur) < 3:
            break
        nxt = [cur[0]]
        for i in range(len(cur) - 1):
            p0, p1 = cur[i], cur[i + 1]
            nxt.append((0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]))
            nxt.append((0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]))
        nxt.append(cur[-1])
        cur = nxt
    return cur


def apply_osm_coastline(
    grid: np.ndarray,
    xs: np.ndarray,
    zs: np.ndarray,
    oe: float,
    on: float,
    max_depth: float = 7.5,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Rasterizes the exact OpenStreetMap Bing-satellite coastline (data/site/osm-coastline-iasos.json,
    ODbL) over Copernicus GLO-30 elevations so the 0.0 m bay contour matches satellite maps closely
    (zero 30 m pixel staircases!). Applies Chaikin smoothing to turn sparse OSM straight bends
    into organic Mediterranean coves. Visual seabed falloff is NOT hydrographic bathymetry.
    """
    coast_data = json.loads(OSM_COAST_JSON.read_text(encoding="utf-8"))
    raw_coords = coast_data["coordinates"]  # (lon, lat)
    raw_pts = []
    for lon, lat in raw_coords:
        e, n = wgs84_to_utm35n(float(lon), float(lat))
        raw_pts.append((e - oe, on - n))
    poly_pts = chaikin_smooth(raw_pts, iterations=3)

    # Build closed land polygon by wrapping northwest mainland corner outside the grid
    # (OSM coastline convention: land is on the LEFT side of the way direction)
    coast_segs = np.array(
        [[poly_pts[i][0], poly_pts[i][1], poly_pts[i + 1][0], poly_pts[i + 1][1]] for i in range(len(poly_pts) - 1)],
        dtype=np.float32,
    )
    land_poly = poly_pts + [
        (float(xs[-1]) + 800.0, float(zs[0]) - 800.0),
        (float(xs[0]) - 800.0, float(zs[0]) - 800.0),
        (float(xs[0]) - 800.0, float(zs[-1]) + 800.0),
    ]
    px_arr = np.array([p[0] for p in land_poly], dtype=np.float32)
    pz_arr = np.array([p[1] for p in land_poly], dtype=np.float32)

    X, Z = np.meshgrid(xs.astype(np.float32), zs.astype(np.float32))
    rows, cols = X.shape

    # Vectorized ray-casting point-in-polygon
    is_land = np.zeros((rows, cols), dtype=bool)
    n_verts = len(land_poly)
    for i in range(n_verts):
        j = (i - 1) % n_verts
        xi, zi = px_arr[i], pz_arr[i]
        xj, zj = px_arr[j], pz_arr[j]
        cond = ((zi > Z) != (zj > Z)) & (X < (xj - xi) * (Z - zi) / ((zj - zi) + 1e-12) + xi)
        is_land ^= cond

    # Exact Euclidean distance from every grid node to nearest OSM coastline segment
    min_dist_sq = np.full((rows, cols), 1e12, dtype=np.float32)
    ax, az, bx, bz = coast_segs[:, 0], coast_segs[:, 1], coast_segs[:, 2], coast_segs[:, 3]
    abx = bx - ax
    abz = bz - az
    ab_len_sq = np.maximum(abx * abx + abz * abz, 1e-6)
    for k in range(len(coast_segs)):
        t = np.clip(((X - ax[k]) * abx[k] + (Z - az[k]) * abz[k]) / ab_len_sq[k], 0.0, 1.0)
        dx = X - (ax[k] + t * abx[k])
        dz = Z - (az[k] + t * abz[k])
        d2 = dx * dx + dz * dz
        np.minimum(min_dist_sq, d2, out=min_dist_sq)
    dist_m = np.sqrt(min_dist_sq)

    out = grid.copy().astype(np.float32)
    # Sea points: smooth visual depth strictly < 0
    sea_depth = -np.minimum(max_depth, 0.15 + dist_m * 0.12)
    # Land points: smoothly rise from +0.06 m at waterline up to full GLO-30 DEM within 18 m inland
    # (cap shore_ramp so flat inland plains keep their true GLO-30 elevation!)
    w_inland = np.clip(dist_m / 18.0, 0.0, 1.0)
    shore_ramp = 0.06 + np.minimum(dist_m, 18.0) * 0.06
    land_h = out * w_inland + np.minimum(out, shore_ramp) * (1.0 - w_inland)
    land_h = np.maximum(land_h, 0.04)

    out = np.where(is_land, land_h, sea_depth)
    return out, is_land


def export_grids(reader: GeoTiffReader, origin_lon: float, origin_lat: float):
    oe, on = wgs84_to_utm35n(origin_lon, origin_lat)
    oh = reader.sample_bilinear(origin_lon, origin_lat)
    print(f"Origin WGS84: lat={origin_lat:.6f}, lon={origin_lon:.6f}")
    print(f"Origin EPSG:32635 (UTM 35N): E={oe:.2f}, N={on:.2f}, DEM_elev={oh:.2f} m")

    # Expanded near peninsula grid covering Mausoleum (-112,-261), both harbours & SW breakwater (+54,+615)
    min_x, max_x, min_z, max_z, step = -420.0, 540.0, -360.0, 780.0, 6.0
    xs = np.arange(min_x, max_x + 0.01, step)
    zs = np.arange(min_z, max_z + 0.01, step)
    near = np.zeros((len(zs), len(xs)), dtype=np.float32)
    for rz, z in enumerate(zs):
        for cx, x in enumerate(xs):
            lon, lat = utm35n_to_wgs84(oe + float(x), on - float(z))  # -Z = north
            near[rz, cx] = reader.sample_bilinear(lon, lat)

    raw_min, raw_max = float(near.min()), float(near.max())
    if OSM_COAST_JSON.exists():
        near_with_seabed, is_land = apply_osm_coastline(near, xs, zs, oe, on, max_depth=7.5)
        land_pct = 100.0 * float(is_land.sum()) / float(is_land.size)
        print(f"Applied OSM Bing-satellite coastline mask: {land_pct:.1f}% land")
        coast_note = "Rasterized against OpenStreetMap Bing-satellite coastline (ODbL, data/site/osm-coastline-iasos.json) with Copernicus GLO-30 interior elevations. Ocean depths are visual-only shoreline falloff, NOT bathymetry."
    else:
        near_with_seabed = apply_seabed_falloff(near, step, max_depth=6.5)
        coast_note = "Bilinearly resampled from 30 m GLO-30 DSM. Ocean depths are visual-only shoreline falloff, NOT bathymetry."

    NEAR_OUT.parent.mkdir(parents=True, exist_ok=True)
    near_payload = {
        "sourceId": "E16",
        "attribution": "Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 & © Airbus Defence and Space GmbH 2014–2018); Coastline © OpenStreetMap contributors (ODbL)",
        "nativeResolutionMeters": 30,
        "gridSpacingMeters": step,
        "datum": "WGS84 / EGM2008",
        "projectedCrs": "EPSG:32635",
        "originEasting": round(oe, 2),
        "originNorthing": round(on, 2),
        "originDemElevation": round(oh, 2),
        "minX": min_x,
        "maxX": max_x,
        "minZ": min_z,
        "maxZ": max_z,
        "cols": len(xs),
        "rows": len(zs),
        "note": coast_note,
        "heights": [round(float(v), 2) for v in near_with_seabed.ravel()],
    }
    NEAR_OUT.write_text(json.dumps(near_payload, separators=(",", ":")), encoding="utf-8")
    print(f"Exported near grid: {NEAR_OUT} ({NEAR_OUT.stat().st_size} bytes, raw min={raw_min:.2f}, max={raw_max:.2f}, cols={len(xs)}, rows={len(zs)})")

    # Distant Güllük Gulf & Grion mountains ring: X/Z in [-3600, 3600], step 120 m (61 x 61)
    d_min, d_max, d_step = -3600.0, 3600.0, 120.0
    dxs = np.arange(d_min, d_max + 0.01, d_step)
    dzs = np.arange(d_min, d_max + 0.01, d_step)
    dist_grid = np.zeros((len(dzs), len(dxs)), dtype=np.float32)
    for rz, z in enumerate(dzs):
        for cx, x in enumerate(dxs):
            lon, lat = utm35n_to_wgs84(oe + float(x), on - float(z))
            dist_grid[rz, cx] = reader.sample_bilinear(lon, lat)
    dist_with_seabed = apply_seabed_falloff(dist_grid, d_step, max_depth=8.0)

    dist_payload = {
        "sourceId": "E16",
        "nativeResolutionMeters": 30,
        "gridSpacingMeters": d_step,
        "minX": d_min,
        "maxX": d_max,
        "minZ": d_min,
        "maxZ": d_max,
        "cols": len(dxs),
        "rows": len(dzs),
        "note": "Broad surrounding Güllük Gulf & Grion/Paşalı Dağı horizon backdrop from 30 m GLO-30 DSM.",
        "heights": [round(float(v), 1) for v in dist_with_seabed.ravel()],
    }
    DISTANT_OUT.write_text(json.dumps(dist_payload, separators=(",", ":")), encoding="utf-8")
    print(f"Exported distant grid: {DISTANT_OUT} ({DISTANT_OUT.stat().st_size} bytes, max={float(dist_grid.max()):.1f} m)")


def main():
    reader = GeoTiffReader(RAW_TIF)
    print(f"GeoTIFF: {reader.width}x{reader.height}, tile={reader.tile_w}x{reader.tile_h}, comp={reader.compression}, pred={reader.predictor}, bits={reader.bits}")
    print(f"Origin pixel (0,0) top-left: lon={reader.ox:.6f}, lat={reader.oy:.6f}, dx={reader.dx:.8f}, dy={reader.dy:.8f}")

    mode = sys.argv[1] if len(sys.argv) > 1 else "inspect"
    if mode == "inspect":
        # Wide window around Kıyıkışlacık / Iasos peninsula (37.270–37.288 N, 27.575–27.596 E)
        arr, lon0, lat0 = reader.sample_window(27.572, 27.598, 37.269, 37.288)
        print(f"Window min={float(arr.min()):.2f} m, max={float(arr.max()):.2f} m, land_px={int((arr > 0.05).sum())}/{arr.size}")
        render_verify_png(arr, lon0, lat0, reader.dx, reader.dy, VERIFY_PNG)
        # Find local peak on peninsula
        idx = int(np.argmax(arr))
        pr, pc = divmod(idx, arr.shape[1])
        print(f"Peak in window: {arr[pr, pc]:.2f} m at lat={lat0 - pr * reader.dy:.6f}N, lon={lon0 + pc * reader.dx:.6f}E")
    elif mode == "export":
        origin_lon = float(sys.argv[2])
        origin_lat = float(sys.argv[3])
        export_grids(reader, origin_lon, origin_lat)
    reader.close()


if __name__ == "__main__":
    main()
