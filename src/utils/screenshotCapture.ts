export const HIDDEN_CAPTURE_OBJECT_NAMES = new Set([
  'drone-spline-editor-3d',
  'dev-grid-overlay',
  'active-landmark-plaque-3d',
]);

export interface ScreenshotFilenameOptions {
  lightingPreset: string;
  cameraMode: string;
  district?: string;
  now?: Date;
}

export type CanvasCaptureHandler = () => Promise<Blob | null>;

export interface ScreenshotCaptureResult {
  ok: boolean;
  filename?: string;
  error?: string;
}

let activeCaptureHandler: CanvasCaptureHandler | null = null;
let isCapturing = false;

function sanitizeSlug(value: string | undefined): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildScreenshotFilename({
  lightingPreset,
  cameraMode,
  district,
  now = new Date(),
}: ScreenshotFilenameOptions): string {
  const timestamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  const districtSlug = sanitizeSlug(district);
  const presetSlug = sanitizeSlug(lightingPreset) || sanitizeSlug(cameraMode) || 'view';
  return districtSlug
    ? `iasos-150ce-${districtSlug}-${presetSlug}-${timestamp}.png`
    : `iasos-150ce-${presetSlug}-${timestamp}.png`;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl || !dataUrl.includes(',')) return null;
  const [header, base64] = dataUrl.split(',', 2);
  if (!base64) return null;
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch?.[1] || 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  // Prefer synchronous toDataURL readback so the WebGL backbuffer is snapshotted
  // in the exact same JS turn as render() when preserveDrawingBuffer is false.
  try {
    const blob = dataUrlToBlob(canvas.toDataURL('image/png'));
    if (blob && blob.size > 0) {
      return Promise.resolve(blob);
    }
  } catch {
    // Fall through to async toBlob fallback.
  }

  if (typeof canvas.toBlob === 'function') {
    return new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((blob) => {
          resolve(blob && blob.size > 0 ? blob : null);
        }, 'image/png');
      } catch {
        resolve(null);
      }
    });
  }
  return Promise.resolve(null);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function registerCanvasCaptureHandler(handler: CanvasCaptureHandler): () => void {
  activeCaptureHandler = handler;
  return () => {
    if (activeCaptureHandler === handler) {
      activeCaptureHandler = null;
    }
  };
}

export async function captureViewportScreenshot(
  options: ScreenshotFilenameOptions
): Promise<ScreenshotCaptureResult> {
  if (isCapturing) {
    return { ok: false, error: 'Capture already in progress' };
  }
  if (!activeCaptureHandler) {
    return { ok: false, error: 'Renderer not ready' };
  }
  isCapturing = true;
  try {
    const blob = await activeCaptureHandler();
    if (!blob || blob.size === 0) {
      return { ok: false, error: 'Empty screenshot image' };
    }
    const filename = buildScreenshotFilename(options);
    triggerBlobDownload(blob, filename);
    return { ok: true, filename };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Screenshot failed';
    return { ok: false, error: message };
  } finally {
    isCapturing = false;
  }
}
