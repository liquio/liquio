import createDebug from 'debug';
import type { Page } from '@playwright/test';

const debugPackage = createDebug('test');

const log = debugPackage.extend('log');
const debug = debugPackage.extend('debug');

// Global map to store trace IDs by request key (method + URL)
const requestTraceIds = new Map<string, string[]>();

// Browser errors that every admin page produces and that say nothing about a failure
const BROWSER_ERROR_NOISE = /Failed to load resource|fonts\.googleapis/;

async function setupLogging(page: Page): Promise<void> {
  debug('setupLogging: Setting up request and response logging');
  page.on('request', (request) => {
    debug(`REQUEST: ${request.method()} ${request.url()}`);
  });
  page.on('response', (response) => {
    debug(`RESPONSE: ${response.status()} ${response.url()}`);
    const traceId = response.headers()['x-trace-id'];
    if (traceId) {
      debug(`RESPONSE TRACE ID: ${traceId}`);
      // Store trace ID by request key
      const requestKey = `${response.request().method()} ${response.request().url()}`;
      if (!requestTraceIds.has(requestKey)) {
        requestTraceIds.set(requestKey, []);
      }
      requestTraceIds.get(requestKey).push(traceId);
    }
  });
  page.on('pageerror', (error) => {
    console.error(`[browser pageerror] ${page.url()}: ${String(error.stack || error.message).slice(0, 1000)}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error' || BROWSER_ERROR_NOISE.test(message.text())) return;
    console.error(`[browser console.error] ${page.url()}: ${message.text().slice(0, 1000)}`);
  });
}

function getTraceIdsForRequest(method: string, url: string): string[] {
  const requestKey = `${method} ${url}`;
  return requestTraceIds.get(requestKey) || [];
}

export { setupLogging, getTraceIdsForRequest, requestTraceIds, log, debug };
