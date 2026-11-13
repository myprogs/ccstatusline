import type { WidgetItem } from '../types/Widget';

import { fetchKimiUsageData } from './kimi-usage-fetch';
import {
    KIMI_USAGE_WIDGET_TYPES,
    isKimiApiProvider
} from './usage-provider';

export function hasKimiUsageDependentWidgets(lines: WidgetItem[][]): boolean {
    return lines.some(line => line.some(item => KIMI_USAGE_WIDGET_TYPES.has(item.type)));
}

export async function prefetchKimiUsageDataIfNeeded(lines: WidgetItem[][]) {
    if (!isKimiApiProvider() || !hasKimiUsageDependentWidgets(lines)) {
        return null;
    }

    return fetchKimiUsageData();
}
