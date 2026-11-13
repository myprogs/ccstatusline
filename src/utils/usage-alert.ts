import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { RenderContext } from '../types/RenderContext';
import type { WidgetItem } from '../types/Widget';

import { loadSettings } from './config';
import { prefetchKimiUsageDataIfNeeded } from './kimi-usage-prefetch';
import { prefetchUsageDataIfNeeded } from './usage-prefetch';
import { filterUsageProviderWidgets } from './usage-provider';
import {
    evaluateValueAlerts,
    getAlertLevels,
    type AlertState,
    type ValueAlert
} from './value-thresholds';

interface SessionStartHookInput {
    hook_event_name?: string;
    source?: string;
}

// /clear and compaction also fire SessionStart, but are not a fresh look at
// the session, so they stay silent.
const ANNOUNCE_SOURCES = new Set(['startup', 'resume', 'fork']);
const STATE_FILE = path.join(os.homedir(), '.cache', 'ccstatusline', 'alert-state.json');
const MACOS_SOUNDS_DIR = '/System/Library/Sounds';
const DEFAULT_ALERT_SOUND = 'Sosumi';
const DEFAULT_EXHAUSTED_SOUND = 'Basso';
const EXHAUSTED_LEVEL = 100;

export function formatUsageAlertMessage(alerts: ValueAlert[]): string {
    const details = alerts
        .map(alert => `${alert.label} ${alert.value.toFixed(0)}%${alert.value >= EXHAUSTED_LEVEL ? ' (exhausted)' : ''}`)
        .join(' · ');
    return `⚠ Limits running low: ${details}`;
}

function loadAlertState(): AlertState {
    try {
        const parsed: unknown = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return {};
        }

        const state: AlertState = {};
        for (const [type, entry] of Object.entries(parsed as Record<string, Partial<AlertState[string]> | null>)) {
            if (typeof entry?.reached === 'number' && typeof entry.alertedAt === 'number') {
                state[type] = {
                    reached: entry.reached,
                    alertedAt: entry.alertedAt,
                    resetAt: typeof entry.resetAt === 'number' ? entry.resetAt : undefined
                };
            }
        }
        return state;
    } catch {
        return {};
    }
}

function saveAlertState(state: AlertState): void {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    // Rename keeps concurrent statusline processes from reading a torn file.
    const tempFile = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(state));
    fs.renameSync(tempFile, STATE_FILE);
}

// Sound precedence: the level's own sound, then -- for an exhausted limit --
// CCSTATUSLINE_EXHAUSTED_SOUND or its default so 100% is told apart by ear,
// then the column's `alertSound`, CCSTATUSLINE_ALERT_SOUND, and the default.
// "off" at the winning step silences that alert.
export function resolveAlertSound(alert: ValueAlert, env: NodeJS.ProcessEnv = process.env): string | null {
    const exhaustedSound = alert.level >= EXHAUSTED_LEVEL
        ? (env.CCSTATUSLINE_EXHAUSTED_SOUND?.trim() ?? DEFAULT_EXHAUSTED_SOUND)
        : undefined;
    const sound = [alert.levelSound, exhaustedSound, alert.columnSound, env.CCSTATUSLINE_ALERT_SOUND?.trim()]
        .find(candidate => candidate) ?? DEFAULT_ALERT_SOUND;
    if (sound.toLowerCase() === 'off') {
        return null;
    }
    return path.isAbsolute(sound) ? sound : path.join(MACOS_SOUNDS_DIR, `${sound}.aiff`);
}

// One sound per alerting column, played back to back so they can be counted.
function playAlertSounds(alerts: ValueAlert[]): void {
    const soundPaths = alerts.map(alert => resolveAlertSound(alert)).filter((soundPath): soundPath is string => soundPath !== null);
    if (soundPaths.length === 0) {
        return;
    }

    try {
        if (process.platform === 'darwin') {
            // Detached so the statusline/hook returns while the sounds play;
            // paths travel as arguments, never through the shell string.
            spawn('/bin/sh', ['-c', 'for f in "$@"; do afplay "$f"; done', 'sh', ...soundPaths], {
                detached: true,
                stdio: 'ignore'
            }).unref();
            return;
        }

        // Elsewhere fall back to the terminal bell; stdout is captured by the
        // caller, so it has to go to the controlling terminal.
        fs.writeFileSync('/dev/tty', '\x07'.repeat(soundPaths.length));
    } catch { /* an alert must never break the statusline or session start */ }
}

function runValueAlerts(lines: WidgetItem[][], context: RenderContext, announceAll: boolean): ValueAlert[] {
    const evaluation = evaluateValueAlerts(lines, context, loadAlertState(), Date.now(), { announceAll });
    if (evaluation.changed) {
        // Persist before playing so a concurrent render sees the level as handled.
        saveAlertState(evaluation.state);
    }
    playAlertSounds(evaluation.alerts);
    return evaluation.alerts;
}

// Live check on every statusline render: sounds when a column newly reaches
// one of its alert levels.
export function processLiveUsageAlerts(lines: WidgetItem[][], context: RenderContext): void {
    if (context.isPreview) {
        return;
    }

    try {
        const alertItems = lines.flat().filter(item => getAlertLevels(item).length > 0);
        if (alertItems.length > 0) {
            runValueAlerts([alertItems], context, false);
        }
    } catch { /* never break rendering */ }
}

// SessionStart hook: announces every column that is above an alert level.
export async function handleUsageAlertHook(input: string | null): Promise<void> {
    if (!input) {
        return;
    }

    try {
        const data = JSON.parse(input) as SessionStartHookInput;
        if (data.hook_event_name !== 'SessionStart' || !ANNOUNCE_SOURCES.has(data.source ?? '')) {
            return;
        }

        const settings = await loadSettings();
        const alertItems = filterUsageProviderWidgets(settings.lines).flat().filter(item => getAlertLevels(item).length > 0);
        if (alertItems.length === 0) {
            return;
        }

        const [usageData, kimiUsageData] = await Promise.all([
            prefetchUsageDataIfNeeded([alertItems]),
            prefetchKimiUsageDataIfNeeded([alertItems])
        ]);
        const alerts = runValueAlerts([alertItems], { usageData, kimiUsageData }, true);
        if (alerts.length === 0) {
            return;
        }

        // systemMessage is shown to the user; plain stdout would instead be
        // injected into the model's context on SessionStart.
        console.log(JSON.stringify({ systemMessage: formatUsageAlertMessage(alerts) }));
    } catch { /* ignore malformed input and fetch failures */ }
}
