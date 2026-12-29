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
import { type PropType, defineComponent } from 'vue';

import { Button } from 'bkui-vue';
import { useI18n } from 'vue-i18n';

import { scopeLabels } from './action-result';
import { actionLabels, effectLabels, groupTitle, matchTime, ruleReasons } from './presentation';
import RuleConfiguration from './rule-configuration';
import PriorityBadge from '@/pages/alarm-governance/components/priority-badge';

import type { RuleGroupResult } from './model';

import './rule-history.scss';
import './shared.scss';

export default defineComponent({
  name: 'GovernanceRuleHistory',
  props: {
    group: { type: Object as PropType<RuleGroupResult>, required: true },
    timezone: String,
  },
  emits: { close: () => true },
  setup() {
    const { t } = useI18n();
    return { t };
  },
  render() {
    const { group, t } = this;
    const time = matchTime(group.matchedAt, this.timezone);
    const originalName = group.rows.find(row => row.snapshot?.group_name)?.snapshot.group_name;
    return (
      <section class='adg-history'>
        <div class='adg-line'>
          <strong class='adg-heading'>{t('当时规则组')}</strong>
          {group.priority != null && <PriorityBadge value={group.priority} />}
          <span>
            {originalName || groupTitle(group, t)} (#{group.id})
          </span>
          <span class='adg-muted'>{time || t('组匹配时间未知')}</span>
          <Button
            class='adg-end'
            text
            onClick={() => this.$emit('close')}
          >
            {t('收起')}
          </Button>
        </div>
        {group.rows.map(row => {
          const { hit, rule } = row;
          const reasons = ruleReasons(row, t);
          return (
            <div
              key={hit.rule_id}
              class='adg-history-rule'
            >
              <div class='adg-line'>
                <strong class='adg-heading'>{t('规则 #{id}', { id: hit.rule_id })}</strong>
                <span class={['adg-effect', row.state]}>{t(effectLabels[row.state])}</span>
                {hit.action_types?.length > 0 && (
                  <span>
                    {t('生效动作')}：{hit.action_types.map(key => t(actionLabels[key] ?? key)).join('、')}
                  </span>
                )}
              </div>
              {row.attributes && (
                <div class='adg-note adg-line'>
                  {t('级别和标签')}：
                  {t(
                    hit.attributes_selected == null ? '是否入选未知' : hit.attributes_selected ? '入选裁决层' : '未入选'
                  )}
                </div>
              )}
              {hit.noise_scopes?.length > 0 && (
                <div class='adg-note adg-line'>
                  {t('实际拦截')}：{hit.noise_scopes.map(scope => t(scopeLabels[scope])).join('、')}
                </div>
              )}
              {reasons.map(({ name, message }) => (
                <div
                  key={name}
                  class='adg-note adg-line'
                >
                  {name} · {message}
                </div>
              ))}
              {rule ? (
                <RuleConfiguration
                  rule={rule}
                  compact
                />
              ) : (
                <div class='adg-note adg-line'>{t('当时配置不可用')}</div>
              )}
            </div>
          );
        })}
      </section>
    );
  },
});
