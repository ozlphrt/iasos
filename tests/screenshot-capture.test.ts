import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildScreenshotFilename,
  captureViewportScreenshot,
  registerCanvasCaptureHandler,
  triggerBlobDownload,
} from '../src/utils/screenshotCapture.ts';

describe('screenshotCapture', () => {
  const origDocument = globalThis.document;
  const origWindow = globalThis.window;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();

    const appended: unknown[] = [];
    const mockAnchor = {
      href: '',
      download: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    };
    const mockDoc = {
      createElement: vi.fn(() => mockAnchor),
      body: {
        appendChild: vi.fn((el: unknown) => {
          appended.push(el);
        }),
      },
      _mockAnchor: mockAnchor,
      _appended: appended,
    };
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (origDocument !== undefined) {
      globalThis.document = origDocument;
    }
    if (origWindow !== undefined) {
      globalThis.window = origWindow;
    }
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('builds a sanitized filename with zero-padded local timestamp', () => {
    const dt = new Date(2027, 0, 5, 9, 4, 7);
    expect(
      buildScreenshotFilename({
        lightingPreset: 'full_moon',
        cameraMode: 'walk',
        district: 'Balık Pazarı / North!',
        now: dt,
      })
    ).toBe('iasos-150ce-bal-k-pazar-north-full-moon-20270105-090407.png');
  });

  it('omits district slug when empty or missing', () => {
    const dt = new Date(2027, 10, 12, 14, 30, 59);
    expect(
      buildScreenshotFilename({
        lightingPreset: 'daylight',
        cameraMode: 'drone',
        district: '   ',
        now: dt,
      })
    ).toBe('iasos-150ce-daylight-20271112-143059.png');
  });

  it('creates an anchor download, clicks it, removes it, and revokes the URL', () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    triggerBlobDownload(blob, 'test-shot.png');

    const mockDoc = globalThis.document as unknown as {
      createElement: ReturnType<typeof vi.fn>;
      body: { appendChild: ReturnType<typeof vi.fn> };
      _mockAnchor: {
        href: string;
        download: string;
        style: { display: string };
        click: ReturnType<typeof vi.fn>;
        remove: ReturnType<typeof vi.fn>;
      };
    };

    expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
    expect(mockDoc.createElement).toHaveBeenCalledWith('a');
    expect(mockDoc._mockAnchor.href).toBe('blob:mock-url');
    expect(mockDoc._mockAnchor.download).toBe('test-shot.png');
    expect(mockDoc._mockAnchor.style.display).toBe('none');
    expect(mockDoc.body.appendChild).toHaveBeenCalledWith(mockDoc._mockAnchor);
    expect(mockDoc._mockAnchor.click).toHaveBeenCalledTimes(1);
    expect(mockDoc._mockAnchor.remove).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1500);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('returns an error when no capture handler is registered', async () => {
    const res = await captureViewportScreenshot({
      lightingPreset: 'daylight',
      cameraMode: 'walk',
    });
    expect(res).toEqual({ ok: false, error: 'Renderer not ready' });
  });

  it('captures via registered handler, downloads PNG, and guards concurrent calls', async () => {
    let resolveBlob!: (b: Blob | null) => void;
    const handler = vi.fn(
      () =>
        new Promise<Blob | null>((resolve) => {
          resolveBlob = resolve;
        })
    );
    const unregister = registerCanvasCaptureHandler(handler);
    try {
      const p1 = captureViewportScreenshot({
        lightingPreset: 'sunrise',
        cameraMode: 'drone',
        district: 'Roman Agora',
        now: new Date(2027, 0, 1, 15, 10, 20),
      });
      const p2 = captureViewportScreenshot({
        lightingPreset: 'sunrise',
        cameraMode: 'drone',
      });

      await expect(p2).resolves.toEqual({ ok: false, error: 'Capture already in progress' });
      resolveBlob(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));

      const r1 = await p1;
      expect(r1).toEqual({
        ok: true,
        filename: 'iasos-150ce-roman-agora-sunrise-20270101-151020.png',
      });
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it('returns an error if the handler resolves null', async () => {
    const unregister = registerCanvasCaptureHandler(async () => null);
    try {
      const res = await captureViewportScreenshot({
        lightingPreset: 'daylight',
        cameraMode: 'walk',
      });
      expect(res).toEqual({ ok: false, error: 'Empty screenshot image' });
    } finally {
      unregister();
    }
  });
});
