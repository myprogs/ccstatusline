import type { WidgetItem } from '../types/Widget';

import { fetchOpenRouterBalanceData } from './openrouter-balance-fetch';
import {
    OPENROUTER_BALANCE_WIDGET_TYPES,
    isOpenRouterApiProvider
} from './usage-provider';

export function hasOpenRouterBalanceDependentWidgets(lines: WidgetItem[][]): boolean {
    return lines.some(line => line.some(item => OPENROUTER_BALANCE_WIDGET_TYPES.has(item.type)));
}

export async function prefetchOpenRouterBalanceDataIfNeeded(lines: WidgetItem[][]) {
    if (!isOpenRouterApiProvider() || !hasOpenRouterBalanceDependentWidgets(lines)) {
        return null;
    }

    return fetchOpenRouterBalanceData();
}
