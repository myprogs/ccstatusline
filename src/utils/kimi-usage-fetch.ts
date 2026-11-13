import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import * as os from 'os';
import * as path from 'path';
import { z } from 'zod';

import { getClaudeConfigProfileHash } from './claude-settings';
import type { UsageError } from './usage-types';

export interface KimiUsageData {
    sessionUsage?: number;
    sessionResetAt?: string;
    monthlyUsage?: number;
    monthlyResetAt?: string;
    monthlyCodeUsage?: number;
    monthlyCodeResetAt?: string;
    error?: UsageError;
}

interface CachedKimiUsageData extends KimiUsageData { tokenHash?: string }

interface KimiUsageLock {
    blockedUntil: number;
    error?: 'timeout' | 'rate-limited' | 'parse-error';
}

type KimiUsageFetchResult
    = | { kind: 'success'; body: string }
        | { kind: 'rate-limited'; retryAfterSeconds: number }
        | { kind: 'error' };

const CACHE_DIR = path.join(os.homedir(), '.cache', 'ccstatusline');
const CACHE_MAX_AGE_SECONDS = 180;
const LOCK_MAX_AGE_SECONDS = 30;
const DEFAULT_RATE_LIMIT_BACKOFF_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 5000;
const KIMI_USAGE_API_HOST = 'api.kimi.com';
const KIMI_USAGE_API_PATH = '/coding/v1/usages';
const KIMI_KEYCHAIN_SERVICE = 'kimi-api-key';

const KimiUsageBucketSchema = z.looseObject({
    used_ratio: z.number().nullable().optional(),
    reset_time: z.string().nullable().optional()
}).nullable().optional();

const KimiUsageApiResponseSchema = z.looseObject({
    usages: z.looseObject({
        limit_5h: KimiUsageBucketSchema,
        limit_month_total: KimiUsageBucketSchema,
        limit_month_code: KimiUsageBucketSchema
    }).nullable().optional()
});

const CachedKimiUsageDataSchema = z.looseObject({
    sessionUsage: z.number().optional(),
    sessionResetAt: z.string().optional(),
    monthlyUsage: z.number().optional(),
    monthlyResetAt: z.string().optional(),
    monthlyCodeUsage: z.number().optional(),
    monthlyCodeResetAt: z.string().optional(),
    error: z.enum(['no-credentials', 'timeout', 'rate-limited', 'api-error', 'parse-error']).optional(),
    tokenHash: z.string().optional()
});

const KimiUsageLockSchema = z.looseObject({
    blockedUntil: z.number(),
    error: z.enum(['timeout', 'rate-limited', 'parse-error']).optional()
});

let memoryCache: KimiUsageData | null = null;
let memoryCacheTimeSeconds = 0;
let memoryErrorCacheMaxAgeSeconds = LOCK_MAX_AGE_SECONDS;

function getProfileSuffix(): string {
    const profileHash = getClaudeConfigProfileHash();
    return profileHash ? `-${profileHash}` : '';
}

function getCacheFile(): string {
    return path.join(CACHE_DIR, `kimi-usage${getProfileSuffix()}.json`);
}

function getLockFile(): string {
    return path.join(CACHE_DIR, `kimi-usage${getProfileSuffix()}.lock`);
}

function fingerprintToken(token: string): string {
    return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function readKeychainToken(): string | null {
    if (process.platform !== 'darwin') {
        return null;
    }

    try {
        const account = os.userInfo().username;
        return execFileSync(
            'security',
            ['find-generic-password', '-a', account, '-s', KIMI_KEYCHAIN_SERVICE, '-w'],
            { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
        ).trim() || null;
    } catch {
        return null;
    }
}

function nonEmptyTrimmed(value: string | undefined): string | null {
    const trimmed = value?.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed;
}

function resolveKimiToken(env: NodeJS.ProcessEnv = process.env): string | null {
    return nonEmptyTrimmed(env.KIMI_API_KEY)
        ?? nonEmptyTrimmed(env.ANTHROPIC_AUTH_TOKEN)
        ?? readKeychainToken();
}

function parseKimiUsageApiResponse(rawJson: string): KimiUsageData | null {
    try {
        const result = KimiUsageApiResponseSchema.safeParse(JSON.parse(rawJson));
        if (!result.success) {
            return null;
        }

        const usages = result.data.usages;
        const data: KimiUsageData = {
            sessionUsage: usages?.limit_5h?.used_ratio === null || usages?.limit_5h?.used_ratio === undefined
                ? undefined
                : usages.limit_5h.used_ratio * 100,
            sessionResetAt: usages?.limit_5h?.reset_time ?? undefined,
            monthlyUsage: usages?.limit_month_total?.used_ratio === null || usages?.limit_month_total?.used_ratio === undefined
                ? undefined
                : usages.limit_month_total.used_ratio * 100,
            monthlyResetAt: usages?.limit_month_total?.reset_time ?? undefined,
            monthlyCodeUsage: usages?.limit_month_code?.used_ratio === null || usages?.limit_month_code?.used_ratio === undefined
                ? undefined
                : usages.limit_month_code.used_ratio * 100,
            monthlyCodeResetAt: usages?.limit_month_code?.reset_time ?? undefined
        };

        return data.sessionUsage === undefined && data.monthlyUsage === undefined && data.monthlyCodeUsage === undefined
            ? null
            : data;
    } catch {
        return null;
    }
}

function getKimiUsageRequestOptions(token: string, env: NodeJS.ProcessEnv = process.env): https.RequestOptions {
    const proxyUrl = env.HTTPS_PROXY?.trim();
    return {
        hostname: KIMI_USAGE_API_HOST,
        path: KIMI_USAGE_API_PATH,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        timeout: REQUEST_TIMEOUT_MS,
        ...(proxyUrl ? { agent: new HttpsProxyAgent(proxyUrl) } : {})
    };
}

function parseRetryAfterSeconds(headerValue: string | string[] | undefined, nowMs: number): number {
    const rawValue = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    const trimmed = rawValue?.trim();
    if (trimmed) {
        if (/^\d+$/.test(trimmed)) {
            const seconds = Number.parseInt(trimmed, 10);
            if (seconds > 0) {
                return seconds;
            }
        }
        const retryAtMs = Date.parse(trimmed);
        if (!Number.isNaN(retryAtMs)) {
            const seconds = Math.ceil((retryAtMs - nowMs) / 1000);
            if (seconds > 0) {
                return seconds;
            }
        }
    }
    return DEFAULT_RATE_LIMIT_BACKOFF_SECONDS;
}

async function fetchFromKimiUsageApi(token: string): Promise<KimiUsageFetchResult> {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result: KimiUsageFetchResult): void => {
            if (!settled) {
                settled = true;
                resolve(result);
            }
        };

        let request: ReturnType<typeof https.request>;
        try {
            request = https.request(getKimiUsageRequestOptions(token), (response) => {
                let body = '';
                response.setEncoding('utf8');
                response.on('data', (chunk: string) => { body += chunk; });
                response.on('end', () => {
                    if (response.statusCode === 200 && body) {
                        finish({ kind: 'success', body });
                    } else if (response.statusCode === 429) {
                        finish({
                            kind: 'rate-limited',
                            retryAfterSeconds: parseRetryAfterSeconds(response.headers['retry-after'], Date.now())
                        });
                    } else {
                        finish({ kind: 'error' });
                    }
                });
            });
        } catch {
            finish({ kind: 'error' });
            return;
        }

        request.on('error', () => { finish({ kind: 'error' }); });
        request.on('timeout', () => {
            request.destroy();
            finish({ kind: 'error' });
        });
        request.end();
    });
}

function readCache(): CachedKimiUsageData | null {
    try {
        const parsed = CachedKimiUsageDataSchema.safeParse(JSON.parse(fs.readFileSync(getCacheFile(), 'utf8')));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

function readFreshCache(tokenHash: string | null, nowSeconds: number): KimiUsageData | null {
    try {
        const stat = fs.statSync(getCacheFile());
        if (nowSeconds - Math.floor(stat.mtimeMs / 1000) >= CACHE_MAX_AGE_SECONDS) {
            return null;
        }
        const cached = readCache();
        if (!cached || cached.error || (tokenHash !== null && cached.tokenHash !== tokenHash)) {
            return null;
        }
        delete cached.tokenHash;
        return cached;
    } catch {
        return null;
    }
}

function readStaleCache(tokenHash: string | null): KimiUsageData | null {
    const cached = readCache();
    if (!cached || cached.error || (tokenHash !== null && cached.tokenHash !== tokenHash)) {
        return null;
    }
    delete cached.tokenHash;
    return cached;
}

function cacheInMemory(data: KimiUsageData, nowSeconds: number, errorMaxAge = LOCK_MAX_AGE_SECONDS): KimiUsageData {
    memoryCache = data;
    memoryCacheTimeSeconds = nowSeconds;
    memoryErrorCacheMaxAgeSeconds = errorMaxAge;
    return data;
}

function getStaleOrError(error: UsageError, tokenHash: string | null, nowSeconds: number, errorMaxAge = LOCK_MAX_AGE_SECONDS): KimiUsageData {
    const stale = readStaleCache(tokenHash);
    return stale ?? cacheInMemory({ error }, nowSeconds, errorMaxAge);
}

function readActiveLock(nowSeconds: number): KimiUsageLock | null {
    try {
        const parsed = KimiUsageLockSchema.safeParse(JSON.parse(fs.readFileSync(getLockFile(), 'utf8')));
        return parsed.success && parsed.data.blockedUntil > nowSeconds ? parsed.data : null;
    } catch {
        return null;
    }
}

function writeLock(blockedUntil: number, error?: KimiUsageLock['error']): void {
    try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(getLockFile(), JSON.stringify({ blockedUntil, ...(error ? { error } : {}) }));
    } catch {
        // A missing lock must not prevent a usage request.
    }
}

function clearLock(): void {
    try {
        fs.unlinkSync(getLockFile());
    } catch {
        // The lock may already have expired or been removed by another process.
    }
}

export async function fetchKimiUsageData(): Promise<KimiUsageData> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (memoryCache) {
        const age = nowSeconds - memoryCacheTimeSeconds;
        if (!memoryCache.error && age < CACHE_MAX_AGE_SECONDS) {
            return memoryCache;
        }
        if (memoryCache.error && age < memoryErrorCacheMaxAgeSeconds) {
            return memoryCache;
        }
    }

    const token = resolveKimiToken();
    const tokenHash = token ? fingerprintToken(token) : null;
    const freshCache = readFreshCache(tokenHash, nowSeconds);
    if (freshCache) {
        return cacheInMemory(freshCache, nowSeconds);
    }

    if (!token) {
        return getStaleOrError('no-credentials', tokenHash, nowSeconds);
    }

    const activeLock = readActiveLock(nowSeconds);
    if (activeLock) {
        return getStaleOrError(
            activeLock.error ?? 'timeout',
            tokenHash,
            nowSeconds,
            Math.max(1, activeLock.blockedUntil - nowSeconds)
        );
    }

    writeLock(nowSeconds + LOCK_MAX_AGE_SECONDS, 'timeout');

    try {
        const response = await fetchFromKimiUsageApi(token);
        if (response.kind === 'rate-limited') {
            writeLock(nowSeconds + response.retryAfterSeconds, 'rate-limited');
            return getStaleOrError('rate-limited', tokenHash, nowSeconds, response.retryAfterSeconds);
        }
        if (response.kind === 'error') {
            return getStaleOrError('api-error', tokenHash, nowSeconds);
        }

        const data = parseKimiUsageApiResponse(response.body);
        if (!data) {
            writeLock(nowSeconds + LOCK_MAX_AGE_SECONDS, 'parse-error');
            return getStaleOrError('parse-error', tokenHash, nowSeconds);
        }

        try {
            fs.mkdirSync(CACHE_DIR, { recursive: true });
            fs.writeFileSync(getCacheFile(), JSON.stringify({ ...data, tokenHash }));
        } catch {
            // Usage data is still returned when the persistent cache is unavailable.
        }
        clearLock();
        return cacheInMemory(data, nowSeconds);
    } catch {
        writeLock(nowSeconds + LOCK_MAX_AGE_SECONDS, 'parse-error');
        return getStaleOrError('parse-error', tokenHash, nowSeconds);
    }
}

export const __testing = {
    getKimiUsageRequestOptions,
    parseKimiUsageApiResponse,
    resolveKimiToken
};
