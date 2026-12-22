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
/** @jsxImportSource vue */
import { type PropType, computed, defineComponent, shallowRef, watch } from 'vue';

import { dayjs } from '@blueking/date-picker';
import { type TableProps, type TableSort, PrimaryTable } from '@blueking/tdesign-ui';
import { getAlarmCenterDetailUrl } from 'monitor-common/utils/alarm-center-router';
import { useI18n } from 'vue-i18n';

import { useGovernanceStore } from '../store/governance';
import { compareHistoryAlerts, hasHistoryAttributes, reasonKeys, resolveNoiseScopes } from '../utils/matches';
import { modeNames, severityNames } from '../utils/rules';
import ResultLoadMore from './result-load-more';
import RuleConditions from './rule-conditions';
import EmptyStatus from '@/components/empty-status/empty-status';

import type { HistoryRow, ResultRow } from '../typings';

import './result-table.scss';

/** 动作键与展示文案的映射，文案值会传入 t 作为国际化键 */
const actionLabels = { notice: '告警通知', itsm: '流程套餐', ai_analysis: 'AI 分析', noise: '标记为噪声' };
const assignModeLabels = { by_rule: '按规则分派', only_notice: '策略默认通知' };
const pageSize = 50;
const notificationSourceLabels = {
  dispatch: '分派接管',
  none: '未选中',
  strategy: '策略默认通知',
  suppressed: '降噪拦截',
};

export default defineComponent({
  name: 'GovernanceResultTable',
  props: {
    /** 命中结果行，必传 */
    rows: { type: Array as PropType<ResultRow[]>, required: true },
    /** 历史视图追加匹配规则列。 */
    history: Boolean,
    /** 是否为平铺视图（不按规则组聚合）；平铺时追加匹配规则组列 */
    flat: Boolean,
    /** 时间列展示所用时区，可选 */
    timezone: String,
  },
  setup(props) {
    /** 国际化翻译函数 */
    const { t } = useI18n();
    /** 告警治理状态仓库，用于查询告警组与流程名称及告警详情跳转 */
    const store = useGovernanceStore();
    /** 当前展示的条数上限，初始 50；加载更多时递增，数据变化后重置 */
    const limit = shallowRef(pageSize);
    /** 当前表格排序状态 */
    const sort = shallowRef<TableSort>();
    // 部分调试样本不带时间。全部缺失时禁用时间排序，混合数据无论升降序都把缺失项放在末尾。
    /** 是否至少有一条结果带有效时间戳，用于决定是否启用时间列排序 */
    const hasTimes = computed(() => props.rows.some(row => Number.isFinite(row.sample.time)));
    /** 按当前排序状态派生且不修改原始数据的结果集 */
    const sorted = computed(() => {
      const value = Array.isArray(sort.value) ? sort.value[0] : sort.value;
      if (!value) return props.rows;
      const factor = value.descending ? -1 : 1;
      return [...props.rows].sort((a, b) => {
        if (value.sortBy === 'time') {
          if (a.sample.time == null || b.sample.time == null)
            return Number(a.sample.time == null) - Number(b.sample.time == null);
          if ('history' in a && 'history' in b) return compareHistoryAlerts(a.sample, b.sample) * factor;
          return (a.sample.time - b.sample.time) * factor;
        }
        if ((a.priority == null) !== (b.priority == null))
          return Number(a.priority == null) - Number(b.priority == null);
        return ((a.priority ?? 0) - (b.priority ?? 0) || a.groupName.localeCompare(b.groupName)) * factor;
      });
    });
    watch(
      () => props.rows,
      () => {
        limit.value = pageSize;
      }
    );
    return { t, store, sort, sorted, limit, hasTimes };
  },
  render() {
    const { t, store } = this;
    /**
     * 将告警组标识列表拼接为展示名称
     * @param {number[]} ids - 告警组标识列表
     * @returns {string} 以 ', ' 连接的名称，未匹配时回退为原始标识
     */
    const team = (ids: number[]) => ids.map(id => store.teams.get(id) ?? id).join(', ');
    const level = (id: number) => (severityNames[id] ? t(severityNames[id]) : String(id));
    const formatTime = (time: number) => dayjs.unix(time).tz(this.timezone).format('YYYY-MM-DD HH:mm:ss');
    const directions = (scopes: ResultRow['sample']['noiseScopes']) =>
      scopes.map(scope => t(modeNames[scope] ?? scope)).join(', ');
    const renderHistoryDetails = ({ sample, rule }: HistoryRow) => {
      const notification = sample.evaluation?.notification;
      const attributes = sample.attributesSelected;
      const attributeStatus = attributes == null ? '未知' : attributes ? '已入选' : '未入选';
      const source = notification?.source;
      return (
        <>
          <p>
            {t('命中时间')} · {sample.matchedAt == null ? t('未知') : formatTime(sample.matchedAt)}
          </p>
          {(!rule.snapshot || !sample.complete) && (
            <p class='ag-result-suppression-reason'>
              {t(rule.snapshot ? '部分告警缺少完整的历史裁决' : '部分历史配置不可用')}
            </p>
          )}
          {(attributes != null || hasHistoryAttributes(rule)) && (
            <p>
              {t('属性裁决')} · {t(attributeStatus)}
            </p>
          )}
          <p>
            {t('普通通知来源')} · {source ? t(notificationSourceLabels[source] ?? source) : t('未知')}
          </p>
          {notification?.user_groups && (
            <p>
              {t('通知组')} · {team(notification.user_groups) || t('无')}
            </p>
          )}
          {notification?.follow_groups && (
            <p>
              {t('关注组')} · {team(notification.follow_groups) || t('无')}
            </p>
          )}
          {Object.entries(sample.itsmActions ?? {}).map(([id, groups]) => (
            <p key={id}>
              {t('流程套餐')} · {store.processes.get(Number(id)) ?? id} · {team(groups) || t('无')}
            </p>
          ))}
        </>
      );
    };
    /**
     * 渲染告警内容单元格的可展开裁决明细
     * @description 历史和调试共用告警内容展开区，按各自的裁决证据展示明细。
     * @param {ResultRow} row - 命中结果行
     * @returns {VNode} 详情折叠节点
     */
    const renderOutcome = (row: ResultRow) => {
      const { sample } = row;
      const historical = 'history' in row ? row : undefined;
      // 同一告警的最终裁决由多条规则共同产生，只用本行的生效状态和压制原因判断是否部分生效。
      const reasons = [
        ...Object.entries(sample.suppressed).map(([key, code]) => [t(actionLabels[key] ?? key), code]),
        ...Object.entries(sample.blockedScopes).map(([key, code]) => [
          `${t('降噪范围')} · ${t(modeNames[key] ?? key)}`,
          code,
        ]),
      ];
      const result = sample.result;
      const ai = result?.ai_analysis;
      const scopes = resolveNoiseScopes(result);
      // 只改属性或兼容旧配置的行也会进入 alerts，不能从空动作推断已接管普通通知。
      const hasSelectedAction =
        sample.actions.length || sample.noiseScopes.length || historical?.sample.attributesSelected === true;
      // 当前分类没有生效动作时，整条规则仍可在另一方向生效。只有 suppressed_alerts 表示完全被压制。
      const inactive = 'inactive' in sample ? sample.inactive : sample.state === 'suppressed';
      let status = hasSelectedAction ? t('生效') : t('已命中，未返回生效动作');
      if (historical?.sample.state === 'unknown') status = t('生效情况未知');
      else if (inactive) status = t('已被压制');
      else if (reasons.length) status = t('部分生效');
      return (
        <details class='ag-outcome'>
          <summary>
            {'inactive' in sample && (sample.inactive || !!reasons.length) && (
              <span class='ag-suppressed'>{status}</span>
            )}
            <span
              class='ag-result-content-preview'
              v-overflow-tips={{ theme: 'dark text-wrap', allowHTML: false }}
            >
              {sample.content || '--'}
            </span>
          </summary>
          <div class='ag-outcome-detail'>
            {sample.content && <p>{sample.content}</p>}
            {historical && renderHistoryDetails(historical)}
            {'inactive' in sample && (
              <>
                {!!sample.assignMode.length && (
                  <p>
                    {t('样本通知来源')} ·{' '}
                    {sample.assignMode
                      .map(mode => (assignModeLabels[mode] ? t(assignModeLabels[mode]) : mode))
                      .join(', ')}
                  </p>
                )}
                {!!sample.metrics.length && (
                  <p>
                    {t('指标')} · {sample.metrics.map(metric => metric.name || metric.id).join(', ')}
                  </p>
                )}
                {sample.originSeverity != null &&
                  sample.severity != null &&
                  sample.originSeverity !== sample.severity && (
                    <p>
                      {t('等级调整')} · {level(sample.originSeverity)} → {level(sample.severity)}
                    </p>
                  )}
              </>
            )}
            <p>
              {t('本条规则')} · {status} {sample.actions.map(key => t(actionLabels[key] ?? key)).join(', ')}
            </p>
            {!!sample.noiseScopes.length && (
              <p>
                {t('实际拦截')} · {directions(sample.noiseScopes)}
              </p>
            )}
            {reasons.map(([name, code], i) => (
              <p
                key={i}
                class='ag-result-suppression-reason'
              >
                {name} · {reasonKeys[code] ? t(reasonKeys[code]) : code}
              </p>
            ))}
            <b>{t('告警最终裁决')}</b>
            {scopes !== undefined ? (
              <>
                <p>
                  {t('实际拦截')} · {scopes === 'all' ? t('全部') : directions(scopes) || t('无')}
                </p>
                {ai?.alert_chat_ids && (
                  <p>
                    {t('告警分析通知给')} · {ai.alert_chat_ids.join(', ') || '--'}
                  </p>
                )}
                {ai?.incident_chat_ids && (
                  <p>
                    {t('故障分析通知给')} · {ai.incident_chat_ids.join(', ') || '--'}
                  </p>
                )}
                {ai?.user_groups && (
                  <p>
                    {t('历史告警组配置')} · {team(ai.user_groups) || '--'}
                  </p>
                )}
              </>
            ) : (
              <p>{t('暂无裁决信息')}</p>
            )}
          </div>
        </details>
      );
    };
    /** 表格列定义，按平铺与历史视图追加额外列 */
    const columns: TableProps['columns'] = [
      {
        colKey: 'name',
        title: t('告警名称'),
        width: this.history ? '17%' : '24%',
        minWidth: 180,
        cell: (_, { row }) => (
          <a
            class={['ag-alert-name', `level-${row.sample.severity}`]}
            v-overflow-tips={{ theme: 'dark text-wrap', allowHTML: false }}
            href={getAlarmCenterDetailUrl(row.sample.id, {}, store.bizId)}
            rel='noopener noreferrer'
            target='_blank'
          >
            {row.sample.name}
          </a>
        ),
      },
      {
        colKey: 'time',
        title: t('告警时间'),
        width: this.history ? 144 : 156,
        sorter: this.hasTimes,
        cell: (_, { row }) => (
          <span class='ag-result-time'>{Number.isFinite(row.sample.time) ? formatTime(row.sample.time) : '--'}</span>
        ),
      },
      { colKey: 'content', title: t('告警内容'), minWidth: 200, cell: (_, { row }) => renderOutcome(row as ResultRow) },
    ];
    if (this.flat)
      columns.push({
        colKey: 'groupName',
        title: t('匹配规则组'),
        sorter: true,
        width: this.history ? 135 : 145,
        cell: (_, { row }) => (
          <span
            class='ag-result-group-name'
            v-overflow-tips={{ theme: 'dark text-wrap', allowHTML: false }}
          >
            {row.groupName}
          </span>
        ),
      });
    if (this.history)
      columns.push({
        colKey: 'match',
        title: t('匹配规则'),
        width: 326,
        minWidth: 230,
        cell: (_, { row }) =>
          row.rule.conditions ? (
            <RuleConditions value={row.rule.conditions} />
          ) : (
            <span>
              {t('规则 ID')} · {row.rule.id}
            </span>
          ),
      });
    return (
      <div class={['ag-result-table', { 'is-history': this.history }]}>
        <PrimaryTable
          v-slots={{
            empty: () => (
              <EmptyStatus
                textMap={{ empty: t('当前范围内暂无命中') }}
                type='empty'
              />
            ),
          }}
          columns={columns}
          data={this.sorted.slice(0, this.limit)}
          needCustomScroll={false}
          rowKey='key'
          sort={this.sort}
          onSortChange={value => {
            this.sort = value;
          }}
        />
        {this.rows.length > pageSize && (
          <ResultLoadMore
            hasMore={this.rows.length > this.limit}
            onLoad={() => {
              this.limit += pageSize;
            }}
          />
        )}
      </div>
    );
  },
});
