/*
 * Tencent is pleased to support the open source community by making
 * 蓝鲸智云PaaS平台 (BlueKing PaaS) available.
 *
 * Copyright (C) 2017-2025 Tencent.  All rights reserved.
 *
 * 蓝鲸智云PaaS平台 (BlueKing PaaS) is licensed under the MIT License.
 *
 * License for 蓝鲸智云PaaS平台 (BlueKing PaaS):
 *
 * ---------------------------------------------------
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
 * to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 * THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 * CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
 * IN THE SOFTWARE.
 */
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { errorText, readFieldErrors } from '../services/source';
import { useGovernanceStore } from '../store/governance';
import { countAlerts, groupMatches, resultRows, selectHistoryRows } from '../utils/matches';
import { modes } from '../utils/rules';
import { type TimeRangeType, handleTransformToTimestamp } from '@/components/time-range/utils';
import { getDefaultTimezone } from '@/i18n/dayjs';
import { useAuthorityStore } from '@/store/modules/authority';

import type { ApiFailure, DraftErrors, HistoryResult, MatchGroup, Mode, ResultRequest, TimeWindow } from '../typings';

const historyActions = ['view_rule_v2', 'view_event_v2'];
const maxHistoryWindow = 7 * 24 * 60 * 60;

/**
 * 管理结果抽屉的查询、筛选与展开状态
 * @description 调试与历史结果分别派生，抽屉统一管理窗口、筛选条件和查询生命周期
 * @param {ResultRequest} request - 结果请求参数，包含草稿、初始样本、时间窗口与聚焦组
 * @returns 结果页状态引用、派生数据与查询方法
 */
export function useResults(request: ResultRequest) {
  const { t } = useI18n();
  const store = useGovernanceStore();
  const authorityStore = useAuthorityStore();
  /** 当前空间绑定的数据源引用 */
  const source = store.source;
  /** 当前展示的按组归集命中样本 */
  const groups = shallowRef<MatchGroup[]>(request.initial ?? []);
  const history = shallowRef<HistoryResult>();
  const historyFailure = shallowRef<'permission' | 'unsupported'>();
  /** 查询时间范围；预览窗口为秒级时间戳并转为毫秒，缺省最近 7 天；展开保存摘要时固定为 A5 预览实际使用的窗口，避免相对时间随确认时长变化 */
  const time = shallowRef<TimeRangeType>(request.range?.map(seconds => seconds * 1000) ?? ['now-7d', 'now']);
  /** 时间展示所用时区 */
  const timezone = shallowRef(getDefaultTimezone());
  /** 当前选中的处理方式页签 */
  const mode = shallowRef<Mode>('dispatch');
  /** 结果搜索关键字 */
  const search = shallowRef('');
  /** 查询加载状态 */
  const loading = shallowRef(false);
  /** 查询错误信息 */
  const error = shallowRef('');
  /** 时间范围校验提示 */
  const timeError = shallowRef('');
  /** 草稿相关的字段级错误 */
  const draftErrors = shallowRef<DraftErrors>();
  /** 是否按组聚合展示；历史查询默认关闭 */
  const aggregate = shallowRef(!request.history);
  /** 当前展开的分组标识列表 */
  const expanded = shallowRef<number[]>([]);
  // 三个页签共用同一批样本。搜索先过滤明细，再分别按告警 ID 去重计数，切换页签不重新调试。
  /** 各页签对应的结果行集合 */
  const debugRowsByTab = computed(
    () => new Map(modes.map(key => [key, resultRows(groups.value, key, search.value, store)]))
  );
  const historySelection = computed(() => selectHistoryRows(history.value?.groups ?? [], search.value, store));
  const rowsFor = (key: Mode) => request.history ? historySelection.value.rows[key] : debugRowsByTab.value.get(key);
  /** 各页签去重后的告警计数 */
  const totals = computed(() => new Map(modes.map(key => [key, countAlerts(rowsFor(key))])));
  /** 当前页签的结果行 */
  const rows = computed(() => rowsFor(mode.value));
  /** 当前筛选条件下按组聚合的展示面板 */
  const panels = computed(() => groupMatches(groups.value, debugRowsByTab.value.get(mode.value), mode.value, search.value));
  const historyMeta = computed(() => history.value?.meta);
  const completeEmpty = computed(() => historyMeta.value?.history_complete && !history.value.groups.length);
  const unclassifiedHistory = computed(() => historySelection.value.unclassified);
  /** 查询序号，用于丢弃乱序返回的旧结果 */
  let sequence = 0;
  let pendingHistory: AbortController | undefined;

  /**
   * 聚焦展开指定的结果分组
   * @description 找不到目标分组时默认展开第一项，无结果时清空展开状态
   */
  function focus() {
    const index = panels.value.findIndex(group => group.id === request.focus);
    expanded.value = panels.value.length ? [Math.max(0, index)] : [];
  }
  /**
   * 选择首次展示的处理方式页签
   * @description 优先选择当前组存在结果明细的处理方式，无样本时按规则配置中启用的方式回退，最后兜底 dispatch
   */
  function chooseInitialTab() {
    const target = groups.value.find(group => group.id === request.focus);
    // 先找当前组有明细的处理方式，完全被压制的记录也可以查看。无样本时再按规则配置选页签。
    const candidates = target ? [target] : groups.value;
    const preferred = modes.find(key => resultRows(candidates, key).length > 0);
    mode.value = preferred ?? modes.find(key => target?.matches.some(item => !!item.rule[key])) ?? 'dispatch';
  }
  watch([panels, aggregate], focus, { immediate: true });

  /**
   * 按时间范围查询命中结果
   * @description 校验并转换时间范围，以请求序号淘汰乱序返回，按入口分别处理查询失败
   * @param {TimeRangeType} [value] - 时间范围，默认取当前选择值
   * @param {boolean} [initial] - 是否为首次查询，首次成功后选择初始页签
   */
  async function query(value = time.value, initial = false) {
    // 先递增序号，即使新的时间范围无效，也能阻止上一次请求继续更新列表。
    /** 本次查询序号，用于丢弃乱序返回的旧结果 */
    const seq = ++sequence;
    pendingHistory?.abort();
    if (request.history) {
      historyFailure.value = undefined;
      error.value = '';
      time.value = [...value];
    }
    timeError.value = '';
    /** 转换后的调试时间窗口 */
    let range: TimeWindow;
    try {
      if (value?.length === 2) range = handleTransformToTimestamp(value);
    } catch {
      // 无法解析的时间与起止顺序错误都在时间控件上提示，保留上一次有效查询。
    }
    if (range?.length !== 2 || !range.every(Number.isFinite) || range[0] >= range[1]) {
      timeError.value = t('请选择有效的时间范围');
      loading.value = false;
      return;
    }
    if (request.history) {
      const validSeconds = range.every(seconds => Number.isSafeInteger(seconds) && seconds > 0 && seconds < 1e10);
      if (!validSeconds || range[1] - range[0] > maxHistoryWindow) {
        timeError.value = t(validSeconds ? '历史命中查询时间范围不能超过 7 天' : '请选择有效的时间范围');
        loading.value = false;
        return;
      }
      history.value = undefined;
    }
    error.value = '';
    draftErrors.value = undefined;
    loading.value = true;
    const controller = request.history ? new AbortController() : undefined;
    pendingHistory = controller;
    try {
      time.value = [...value];
      if (controller) {
        const result = await source.history(range, controller.signal);
        if (seq !== sequence) return;
        history.value = result;
      } else {
        const result = await source.debug(range, request.draft);
        if (seq !== sequence) return;
        groups.value = result;
        if (initial) chooseInitialTab();
      }
    } catch (e) {
      if (seq !== sequence || controller?.signal.aborted) return;
      if (request.history) {
        const failure = e as ApiFailure;
        const status = failure?.status ?? failure?.data?.status;
        if (status === 403 || status === 499) historyFailure.value = 'permission';
        else if (status === 404) historyFailure.value = 'unsupported';
      } else {
        groups.value = [];
        if (request.draft && !request.initial) draftErrors.value = readFieldErrors(e, request.draft);
      }
      error.value = errorText(e, request.history ? t('历史命中查询失败') : t('调试失败，请重试'), request.draft, t);
    } finally {
      if (seq === sequence) {
        loading.value = false;
        pendingHistory = undefined;
      }
    }
  }
  if (request.initial) chooseInitialTab();
  else void query(time.value, true);
  onBeforeUnmount(() => {
    sequence++;
    pendingHistory?.abort();
  });

  function applyHistoryPermission() {
    const bizId = store.bizId;
    return authorityStore.getIntanceAuthDetail(historyActions, [{ id: bizId, type: 'space' }], bizId);
  }

  return {
    /** 当前选中的处理方式页签 */
    mode,
    /** 结果搜索关键字 */
    search,
    /** 各页签去重后的告警计数 */
    totals,
    /** 当前页签的结果行 */
    rows,
    /** 当前筛选条件下按组聚合的展示面板 */
    panels,
    /** 当前展开的分组标识列表 */
    expanded,
    /** 是否按组聚合展示 */
    aggregate,
    /** 查询加载状态 */
    loading,
    /** 查询错误信息 */
    error,
    /** 时间范围校验提示 */
    timeError,
    /** 草稿相关的字段级错误 */
    draftErrors,
    historyFailure,
    historyMeta,
    completeEmpty,
    unclassifiedHistory,
    applyHistoryPermission,
    /** 查询时间范围 */
    time,
    /** 时间展示所用时区 */
    timezone,
    /** 按时间范围查询命中结果 */
    query,
  };
}
