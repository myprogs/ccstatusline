import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import * as os from 'os';
import * as path from 'path';
import { z } from 'zod';

export interface OpenRouterBalanceData { balance?: number }

interface CachedOpenRouterBalanceData { balance: number; tokenHash?: string }

interface OpenRouterBalanceLock { blockedUntil: number }

const CACHE_DIR = path.join(os.homedir(), '.cache', 'ccstatusline');
const CACHE_FILE = path.join(CACHE_DIR, 'openrouter-balance.json');
const LOCK_FILE = path.join(CACHE_DIR, 'openrouter-balance.lock');
const CACHE_MAX_AGE_SECONDS = 300;
const LOCK_MAX_AGE_SECONDS = 30;
const REQUEST_TIMEOUT_MS = 2000;
const OPENROUTER_API_HOST = 'openrouter.ai';
const OPENROUTER_CREDITS_API_PATH = '/api/v1/credits';
const OPENROUTER_KEYCHAIN_SERVICE = 'openrouter-api-key';

const OpenRouterCreditsApiResponseSchema = z.looseObject({
    data: z.looseObject({
        total_credits: z.number(),
        total_usage: z.number()
    })
});

const CachedOpenRouterBalanceDataSchema = z.looseObject({
    balance: z.number(),
    tokenHash: z.string().optional()
});

const OpenRouterBalanceLockSchema = z.looseObject({ blockedUntil: z.number() });

function nonEmptyTrimmed(value: string | undefined): string | null {
    const trimmed = value?.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed;
}

function readKeychainToken(): string | null {
    if (process.platform !== 'darwin') {
        return null;
    }

    try {
        const account = os.userInfo().username;
        return execFileSync(
            'security',
            ['find-generic-password', '-a', account, '-s', OPENROUTER_KEYCHAIN_SERVICE, '-w'],
            { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
        ).trim() || null;
    } catch {
        return null;
    }
}

function resolveOpenRouterToken(env: NodeJS.ProcessEnv = process.env): string | null {
    return nonEmptyTrimmed(env.OPENROUTER_API_KEY)
        ?? nonEmptyTrimmed(env.ANTHROPIC_AUTH_TOKEN)
        ?? readKeychainToken();
}

function fingerprintToken(token: string): string {
    return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function getOpenRouterCreditsRequestOptions(token: string, env: NodeJS.ProcessEnv = process.env): https.RequestOptions {
    const proxyUrl = env.HTTPS_PROXY?.trim();
    return {
        hostname: OPENROUTER_API_HOST,
        path: OPENROUTER_CREDITS_API_PATH,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        timeout: REQUEST_TIMEOUT_MS,
        ...(proxyUrl ? { agent: new HttpsProxyAgent(proxyUrl) } : {})
    };
}

function parseOpenRouterCreditsApiResponse(rawJson: string): OpenRouterBalanceData | null {
    try {
        const result = OpenRouterCreditsApiResponseSchema.safeParse(JSON.parse(rawJson));
        if (!result.success) {
            return null;
        }

        return { balance: result.data.data.total_credits - result.data.data.total_usage };
    } catch {
        return null;
    }
}

async function fetchFromOpenRouterCreditsApi(token: string): Promise<string | null> {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (body: string | null): void => {
            if (!settled) {
                settled = true;
                resolve(body);
            }
        };

        let request: ReturnType<typeof https.request>;
        try {
            request = https.request(getOpenRouterCreditsRequestOptions(token), (response) => {
                if (response.statusCode !== 200) {
                    response.resume();
                    finish(null);
                    return;
                }

                let body = '';
                response.setEncoding('utf8');
                response.on('data', (chunk: string) => { body += chunk; });
                response.on('end', () => { finish(body || null); });
                response.on('error', () => { finish(null); });
            });
        } catch {
            finish(null);
            return;
        }

        request.on('error', () => { finish(null); });
        request.on('timeout', () => {
            request.destroy();
            finish(null);
        });
        request.end();
    });
}

function readCache(): CachedOpenRouterBalanceData | null {
    try {
        const parsed = CachedOpenRouterBalanceDataSchema.safeParse(JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

function cacheMatchesToken(cached: CachedOpenRouterBalanceData, tokenHash: string | null): boolean {
    return tokenHash === null || cached.tokenHash === tokenHash;
}

function readFreshCache(tokenHash: string | null, nowSeconds: number): OpenRouterBalanceData | null {
    try {
        const stat = fs.statSync(CACHE_FILE);
        if (nowSeconds - Math.floor(stat.mtimeMs / 1000) >= CACHE_MAX_AGE_SECONDS) {
            return null;
        }
    } catch {
        return null;
    }

    const cached = readCache();
    return cached && cacheMatchesToken(cached, tokenHash) ? { balance: cached.balance } : null;
}

function readStaleCache(tokenHash: string | null): OpenRouterBalanceData | null {
    const cached = readCache();
    return cached && cacheMatchesToken(cached, tokenHash) ? { balance: cached.balance } : null;
}

function readActiveLock(nowSeconds: number): OpenRouterBalanceLock | null {
    try {
        const parsed = OpenRouterBalanceLockSchema.safeParse(JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')));
        return parsed.success && parsed.data.blockedUntil > nowSeconds ? parsed.data : null;
    } catch {
        return null;
    }
}

function writeLock(blockedUntil: number): void {
    try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(LOCK_FILE, JSON.stringify({ blockedUntil }));
    } catch {
        // A missing lock must not prevent a balance request.
    }
}

function clearLock(): void {
    try {
        fs.unlinkSync(LOCK_FILE);
    } catch {
        // The lock may already have expired or been removed by another process.
    }
}

function writeCache(data: OpenRouterBalanceData, tokenHash: string | null): void {
    try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(CACHE_FILE, JSON.stringify({ ...data, tokenHash }));
    } catch {
        // Balance data is still returned when the persistent cache is unavailable.
    }
}

export async function fetchOpenRouterBalanceData(): Promise<OpenRouterBalanceData> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = resolveOpenRouterToken();
    const tokenHash = token ? fingerprintToken(token) : null;
    const freshCache = readFreshCache(tokenHash, nowSeconds);
    if (freshCache) {
        return freshCache;
    }

    const staleCache = readStaleCache(tokenHash);
    if (!token || readActiveLock(nowSeconds)) {
        return staleCache ?? {};
    }

    writeLock(nowSeconds + LOCK_MAX_AGE_SECONDS);
    try {
        const body = await fetchFromOpenRouterCreditsApi(token);
        const data = body ? parseOpenRouterCreditsApiResponse(body) : null;
        if (!data) {
            return staleCache ?? {};
        }

        writeCache(data, tokenHash);
        clearLock();
        return data;
    } catch {
        return staleCache ?? {};
    }
}

export const __testing = {
    getOpenRouterCreditsRequestOptions,
    parseOpenRouterCreditsApiResponse,
    resolveOpenRouterToken
};
