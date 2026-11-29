import { describe, expect, it } from 'vitest';
import {
  assertAdapterMode,
  assertRendererSupport,
  createBrowserOptions,
  isSoftwareAdapter,
  parseBrowserOptions,
} from './browser-options.mjs';

const hardwareAdapter = {
  description: 'NVIDIA GeForce RTX',
  vendor: 'nvidia',
  architecture: 'discrete',
  device: 'RTX',
  isFallbackAdapter: false,
};

const softwareAdapter = {
  description: 'SwiftShader Device (Subzero)',
  vendor: 'google',
  architecture: 'swiftshader',
  device: '',
  isFallbackAdapter: true,
};

describe('benchmark browser options', () => {
  it('uses SwiftShader only in the explicit software mode', () => {
    const options = createBrowserOptions({ adapterMode: 'swiftshader' });
    expect(options.launchOptions.headless).toBe(true);
    expect(options.launchOptions.args).toContain('--use-angle=swiftshader');
    expect(options.launchOptions.args).toContain('--use-webgpu-adapter=swiftshader');
  });

  it('does not force a software adapter in hardware mode', () => {
    const options = createBrowserOptions({ adapterMode: 'hardware' });
    expect(options.launchOptions.headless).toBe(false);
    expect(options.launchOptions.args).toContain('--enable-gpu');
    expect(options.launchOptions.args.some((arg) => arg.includes('swiftshader'))).toBe(false);
    expect(options.launchOptions.args).not.toContain('--ignore-gpu-blocklist');
  });

  it('accepts explicit headed and executable settings', () => {
    const options = createBrowserOptions({ adapterMode: 'hardware', headed: false });
    expect(options.launchOptions.headless).toBe(true);
    expect(parseBrowserOptions((key, fallback) => ({ adapter: 'hardware', headed: '0' })[key] ?? fallback, {}).headed).toBe(false);
  });

  it('detects SwiftShader and fallback adapters without treating absence as software', () => {
    expect(isSoftwareAdapter(softwareAdapter)).toBe(true);
    expect(isSoftwareAdapter(hardwareAdapter)).toBe(false);
    expect(isSoftwareAdapter(null)).toBe(false);
  });

  it('rejects software or unverifiable adapters when hardware was requested', () => {
    expect(() => assertAdapterMode('hardware', softwareAdapter)).toThrow(/software\/fallback adapter/);
    expect(() => assertAdapterMode('hardware', hardwareAdapter)).not.toThrow();
    expect(() => assertAdapterMode('hardware', null)).toThrow(/no WebGPU adapter/);
    expect(() => assertAdapterMode('hardware', {})).toThrow(/identity/);
  });

  it('rejects hardware or missing adapters when SwiftShader was requested', () => {
    expect(() => assertAdapterMode('swiftshader', hardwareAdapter)).toThrow(/non-software adapter/);
    expect(() => assertAdapterMode('swiftshader', softwareAdapter)).not.toThrow();
    expect(() => assertAdapterMode('swiftshader', null)).toThrow(/no WebGPU adapter/);
  });

  it('requires both WebGPU and HTML-in-Canvas for renderer benchmarks', () => {
    expect(() => assertRendererSupport({ webgpu: true, htmlInCanvas: true })).not.toThrow();
    expect(() => assertRendererSupport({ webgpu: true, htmlInCanvas: false })).toThrow(/HTML-in-Canvas/);
  });
});
