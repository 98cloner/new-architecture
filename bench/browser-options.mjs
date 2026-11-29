import { existsSync } from 'node:fs';

const VALID_ADAPTERS = new Set(['hardware', 'swiftshader']);
const SOFTWARE_ADAPTER_PATTERN = /swiftshader|subzero|llvmpipe|lavapipe|software raster/i;

export function createBrowserOptions({ adapterMode = 'swiftshader', headed, executablePath = '' } = {}) {
  const mode = String(adapterMode).toLowerCase();
  if (!VALID_ADAPTERS.has(mode)) {
    throw new Error(`Unsupported adapter mode "${adapterMode}"; choose "hardware" or "swiftshader".`);
  }

  const showBrowser = headed ?? mode === 'hardware';
  if (executablePath && !existsSync(executablePath)) {
    throw new Error(`Chromium executable does not exist: ${executablePath}`);
  }

  const args = ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'];
  if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
    args.push('--no-sandbox');
  }

  if (mode === 'swiftshader') {
    args.push('--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist');
  } else {
    // Do not force SwiftShader or bypass the GPU blocklist in hardware mode.
    args.push('--enable-gpu');
  }

  return {
    adapterMode: mode,
    headed: showBrowser,
    executablePath,
    launchOptions: {
      headless: !showBrowser,
      args,
      ...(executablePath ? { executablePath } : {}),
    },
  };
}

export function parseBrowserOptions(arg, env = process.env) {
  const adapterMode = arg('adapter', env.BENCH_ADAPTER ?? 'swiftshader').toLowerCase();
  const defaultHeaded = adapterMode === 'hardware' ? '1' : '0';
  const headedValue = String(arg('headed', env.BENCH_HEADED ?? defaultHeaded)).toLowerCase();
  const headed = ['1', 'true', 'yes', 'on'].includes(headedValue)
    ? true
    : ['0', 'false', 'no', 'off'].includes(headedValue)
      ? false
      : null;
  if (headed === null) throw new Error(`Invalid --headed value "${headedValue}"; use 1 or 0.`);

  const executablePath = arg('executable', env.CHROMIUM_EXECUTABLE_PATH ?? '');
  return createBrowserOptions({ adapterMode, headed, executablePath });
}

export async function inspectWebGpuAdapter(page) {
  return page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return null;
    const info = adapter.info ?? {};
    const featureNames = [...adapter.features].sort();
    return {
      description: info.description ?? '',
      vendor: info.vendor ?? '',
      architecture: info.architecture ?? '',
      device: info.device ?? '',
      isFallbackAdapter: adapter.isFallbackAdapter ?? null,
      features: featureNames.length,
      featureNames,
    };
  });
}

export async function inspectRendererSupport(page) {
  return page.evaluate(() => {
    const prototype = globalThis.HTMLCanvasElement?.prototype;
    return {
      webgpu: 'gpu' in navigator,
      htmlInCanvas: !!prototype
        && 'requestPaint' in prototype
        && 'updateElementGeometry' in prototype
        && 'onpaint' in prototype,
    };
  });
}

export function assertRendererSupport(support) {
  if (!support?.webgpu || !support?.htmlInCanvas) {
    throw new Error(`Showcase renderer APIs unavailable (WebGPU: ${!!support?.webgpu}, HTML-in-Canvas: ${!!support?.htmlInCanvas}); use Chromium 157+ with the required APIs enabled.`);
  }
}

export function isSoftwareAdapter(info) {
  if (!info) return false;
  if (info.isFallbackAdapter === true) return true;
  const identity = [info.description, info.vendor, info.architecture, info.device].filter(Boolean).join(' ');
  return SOFTWARE_ADAPTER_PATTERN.test(identity);
}

export function assertAdapterMode(adapterMode, info) {
  const mode = String(adapterMode).toLowerCase();
  if (!VALID_ADAPTERS.has(mode)) {
    throw new Error(`Unsupported adapter mode "${adapterMode}"; choose "hardware" or "swiftshader".`);
  }
  if (!info) {
    throw new Error(`${mode} mode requested, but the browser exposed no WebGPU adapter. Check browser WebGPU support and GPU settings.`);
  }

  const identity = [info.description, info.vendor, info.architecture, info.device].filter(Boolean).join(' ');
  if (mode === 'hardware') {
    if (isSoftwareAdapter(info)) {
      throw new Error(`Hardware mode requested, but the browser selected a software/fallback adapter (${identity || 'unknown adapter'}). Check chrome://gpu, GPU drivers, and browser launch options.`);
    }
    if (!identity) {
      throw new Error('Hardware mode requested, but the browser did not expose an adapter identity; physical GPU use cannot be verified. Check chrome://gpu and browser privacy/settings.');
    }
  }
  if (mode === 'swiftshader' && !isSoftwareAdapter(info)) {
    throw new Error(`SwiftShader mode requested, but the browser selected a non-software adapter (${identity || 'unknown adapter'}).`);
  }
}
