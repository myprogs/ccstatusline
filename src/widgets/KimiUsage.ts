import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import type { KimiUsageData } from '../utils/kimi-usage-fetch';
import {
    resolveKimiMonthlyUsageWindow,
    resolveKimiSessionUsageWindow
} from '../utils/kimi-usage-windows';
import { isKimiApiProvider } from '../utils/usage-provider';
import type { UsageWindowMetrics } from '../utils/usage-types';
import { getUsageErrorMessage } from '../utils/usage-windows';

import { makeTimerProgressBar } from './shared/progress-bar';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    cycleUsageDisplayMode,
    getUsageDisplayMode,
    getUsageDisplayModifierText,
    getUsagePercentCustomKeybinds,
    getUsageProgressBarWidth,
    isUsageCursorEnabled,
    isUsageInverted,
    isUsageProgressMode,
    isUsageSliderMode,
    makeSliderBar,
    toggleUsageCursor,
    toggleUsageInverted
} from './shared/usage-display';

abstract class KimiUsagePercentWidget implements Widget {
    abstract getDisplayName(): string;
    abstract getDescription(): string;
    protected abstract getLabelBase(): string;
    protected abstract getPreviewPercent(): number;
    protected abstract getUsage(data: KimiUsageData): number | undefined;
    protected abstract resolveWindow(data: KimiUsageData): UsageWindowMetrics | null;

    getDefaultColor(): string { return 'brightBlue'; }
    getCategory(): string { return 'Usage'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageDisplayModifierText(item, { showUsageDirection: true })
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            return cycleUsageDisplayMode(item, [], true, true);
        }
        if (action === 'toggle-invert') {
            return toggleUsageInverted(item);
        }
        if (action === 'toggle-cursor') {
            return toggleUsageCursor(item);
        }
        return null;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const displayMode = getUsageDisplayMode(item);
        const inverted = isUsageInverted(item);
        const showCursor = isUsageCursorEnabled(item);
        const label = `${this.getLabelBase()}: `;

        if (context.isPreview) {
            const renderedPercent = inverted ? 100 - this.getPreviewPercent() : this.getPreviewPercent();
            if (isUsageProgressMode(displayMode)) {
                const progressBar = makeTimerProgressBar(
                    renderedPercent,
                    getUsageProgressBarWidth(displayMode),
                    showCursor ? { cursorPercent: 50 } : undefined
                );
                return formatRawOrLabeledValue(item, label, `[${progressBar}] ${renderedPercent.toFixed(1)}%`);
            }
            if (isUsageSliderMode(displayMode)) {
                const slider = makeSliderBar(renderedPercent, undefined, showCursor ? { cursorPercent: 50 } : undefined);
                const display = displayMode === 'slider' ? `${slider} ${renderedPercent.toFixed(1)}%` : slider;
                return formatRawOrLabeledValue(item, label, display);
            }
            return formatRawOrLabeledValue(item, label, `${renderedPercent.toFixed(1)}%`);
        }

        if (!isKimiApiProvider()) {
            return null;
        }

        const data = context.kimiUsageData ?? {};
        const usage = this.getUsage(data);
        if (usage === undefined) {
            return data.error ? getUsageErrorMessage(data.error) : null;
        }

        const percent = Math.max(0, Math.min(100, usage));
        const renderedPercent = inverted ? 100 - percent : percent;
        const getCursorOptions = (): { cursorPercent: number } | undefined => {
            if (!showCursor) {
                return undefined;
            }
            const window = this.resolveWindow(data);
            return window ? { cursorPercent: window.elapsedPercent } : undefined;
        };

        if (isUsageProgressMode(displayMode)) {
            const progressBar = makeTimerProgressBar(renderedPercent, getUsageProgressBarWidth(displayMode), getCursorOptions());
            return formatRawOrLabeledValue(item, label, `[${progressBar}] ${renderedPercent.toFixed(1)}%`);
        }
        if (isUsageSliderMode(displayMode)) {
            const slider = makeSliderBar(renderedPercent, undefined, getCursorOptions());
            const display = displayMode === 'slider' ? `${slider} ${renderedPercent.toFixed(1)}%` : slider;
            return formatRawOrLabeledValue(item, label, display);
        }
        return formatRawOrLabeledValue(item, label, `${renderedPercent.toFixed(1)}%`);
    }

    getNumericValue(context: RenderContext): number | null {
        if (!isKimiApiProvider()) {
            return null;
        }
        return this.getUsage(context.kimiUsageData ?? {}) ?? null;
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getUsagePercentCustomKeybinds(item);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}

export class KimiSessionUsageWidget extends KimiUsagePercentWidget {
    getDisplayName(): string { return 'Kimi 5h Usage'; }
    getDescription(): string { return 'Shows Kimi five-hour API usage percentage'; }
    protected getLabelBase(): string { return 'Kimi 5h'; }
    protected getPreviewPercent(): number { return 20; }
    protected getUsage(data: KimiUsageData): number | undefined { return data.sessionUsage; }
    protected resolveWindow(data: KimiUsageData): UsageWindowMetrics | null { return resolveKimiSessionUsageWindow(data); }
}

export class KimiMonthlyUsageWidget extends KimiUsagePercentWidget {
    getDisplayName(): string { return 'Kimi Monthly Usage'; }
    getDescription(): string { return 'Shows Kimi monthly API usage percentage'; }
    protected getLabelBase(): string { return 'Kimi Month'; }
    protected getPreviewPercent(): number { return 12; }
    protected getUsage(data: KimiUsageData): number | undefined { return data.monthlyUsage; }
    protected resolveWindow(data: KimiUsageData): UsageWindowMetrics | null { return resolveKimiMonthlyUsageWindow(data); }
}
