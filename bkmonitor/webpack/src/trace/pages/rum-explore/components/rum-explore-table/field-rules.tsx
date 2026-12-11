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
import { Fragment, h } from 'vue';
import type { VNode, VNodeChild } from 'vue';

import {
  RUM_OUTCOME_TYPE_MAP,
  RUM_VIEW_LOADING_TYPE_ICONS,
  RumModeEnum,
  SESSION_ID_FIELD,
  SPAN_TYPE_FIELD,
  VIEW_ID_FIELD,
  VIEW_URL_FIELD,
} from '../../constants';
import { getRumSpanTypeLabel } from '../../utils/span-type-formatter';
import { hasFieldValue } from './column-builder/column-layout';
import ActionTargetCell from './components/action-target-cell/action-target-cell';
import CompositeUrlLink from './components/composite-cell/composite-url-link';
import RelatedDetailTrigger from './components/composite-cell/related-detail-trigger';
import CountValue from './components/field-value/count-value';
import { canOpenSpanDetail, getSpanNameTooltip } from './components/field-value/span-detail';
import {
  httpStatusBadge,
  httpStatusColumnStyle,
  kindContent,
  spanTypeContent,
  statusBadge,
  statusColumnStyle,
  statusContent,
} from './field-presentation';

import type {
  CompositeEntryContext,
  CompositeRenderRule,
  CountDrillDown,
  FieldCellContext,
  FieldContent,
  FieldRule,
  FieldRuleBadgeSlot,
  FieldRuleValueSlot,
  FieldValueRenderOptions,
} from '../../typings';

/** 页面视角下共用的计数规则，按页面 ID 下钻到 Span 视角。 */
const viewCount = countRule({ idField: VIEW_ID_FIELD, targetMode: RumModeEnum.SPAN });

/** 目标元素选择器字段：单元格按 > 切分展示，条件菜单也回取该字段原值。 */
const ACTION_TARGET_SELECTOR_FIELD = 'attributes.action.target.selector';

const outcomeContent = (value: unknown): FieldContent => {
  const meta = RUM_OUTCOME_TYPE_MAP[String(value)];
  return {
    text: meta?.label,
    icon: meta?.icon ? { icon: meta.icon, className: `prefix-icon ${meta.className}` } : undefined,
  };
};

const cacheHitContent = (value: unknown): FieldContent =>
  value === true || value === 'true' ? { text: 'HIT', icon: { icon: 'icon-mc-check-small' } } : {};

/**
 * @description 扩展字段插槽，内置节点在前，调用方节点追加在后。
 * @param rule 已登记的字段规则
 * @param extension 调用方的前后缀渲染函数
 * @returns 保留准备函数和其他字段行为的规则
 */
export function extendFieldRule(
  rule: FieldRule,
  extension: Pick<CompositeRenderRule, 'renderPrefix' | 'renderSuffix'>
): FieldRule {
  const base = rule.composite;
  return {
    ...rule,
    composite: {
      ...base,
      renderPrefix: context => h(Fragment, [base?.renderPrefix?.(context), extension.renderPrefix?.(context)]),
      renderSuffix: context => h(Fragment, [base?.renderSuffix?.(context), extension.renderSuffix?.(context)]),
    },
  };
}

/** 计数正文和标量标签复用计数组件。 */
function countRule(drillDown: CountDrillDown) {
  const renderCount = (slot: FieldRuleValueSlot | FieldRuleBadgeSlot, content: VNodeChild) => {
    const { context, ctx, target } = slot;
    const badge = 'className' in slot ? slot : undefined;
    return (
      <CountValue
        style={badge?.style}
        class={badge?.className}
        drillDown={drillDown}
        row={context.row}
        target={target}
        value={context.value}
        onDrillDown={ctx.events.onCountClick}
      >
        {content}
      </CountValue>
    ) as unknown as VNode;
  };

  return {
    columnAlign: 'right' as const,
    renderValue: (slot: FieldRuleValueSlot) =>
      renderCount(slot, slot.context.placement === 'column' ? slot.text : slot.renderText()),
    renderBadge: (slot: FieldRuleBadgeSlot) => {
      if (slot.target.index === undefined) return renderCount(slot, slot.renderContent());
    },
  };
}

/** 关联入口与 Trace 观察标记共用主行资格。 */
function hasRelatedAnchor({ rows }: FieldCellContext) {
  return rows.some(
    section => section.index === 0 && [...section.items, ...section.badges].some(item => !item.isPlaceholder)
  );
}

/** 多条关联 Trace 沿用首条，未命中也保留观察标记以启动查询。 */
function linkedTraceId(context: FieldCellContext) {
  if (!hasRelatedAnchor(context)) return '';
  const links = context.row['links.trace_id'];
  const value = Array.isArray(links) ? links[0] : links;
  return typeof value === 'string' ? value.trim() : '';
}

/** 详情占用左键，条件菜单显式交给右键，继续复用默认正文和定位属性。 */
function renderDetail(
  { context, ctx, renderDefault }: FieldRuleValueSlot,
  enabled: boolean,
  options?: FieldValueRenderOptions
) {
  if (!enabled) return renderDefault(options);
  return renderDefault({
    ...options,
    class: 'rum-field-detail-trigger',
    menuTrigger: 'contextmenu',
    onClick: event => {
      event.stopPropagation();
      ctx.events.onOpenDetail(context.row);
    },
  });
}

/** 首行按 Session、Trace 的顺序渲染，命中读取保留响应式依赖。 */
function renderRelated(context: CompositeEntryContext, includeTrace = false) {
  const { row, section, ctx } = context;
  if (section.index !== 0 || !hasRelatedAnchor(context)) return null;
  const rawId = row[SESSION_ID_FIELD];
  const sessionId = ctx.mode !== RumModeEnum.SESSION && typeof rawId === 'string' ? rawId.trim() : '';
  const traceId = includeTrace ? linkedTraceId(context) : '';
  const trace = traceId ? ctx.getTraceInfo(traceId) : undefined;
  if (!sessionId && !trace) return null;
  return (
    <span class='rum-composite-actions'>
      {sessionId && (
        <RelatedDetailTrigger
          hoverPopoverTools={ctx.hoverPopoverTools}
          label='Session'
          tooltip={window.i18n.t('查看 Session')}
          onClick={() => ctx.events.onOpenSessionDetail(row, sessionId)}
        />
      )}
      {trace && (
        <RelatedDetailTrigger
          hoverPopoverTools={ctx.hoverPopoverTools}
          label='Trace'
          tooltip={window.i18n.t('查看 Trace')}
          onClick={() => ctx.events.onOpenTraceDetail(trace)}
        />
      )}
    </span>
  ) as unknown as VNode;
}

/** Span 悬浮提示与详情资格独立。名称提示在悬浮时按当前记录生成。 */
function renderSpanName(slot: FieldRuleValueSlot) {
  const { context, ctx, text } = slot;
  return renderDetail(slot, canOpenSpanDetail(context), {
    overflowTooltip: false,
    onMouseenter: event => {
      const { content, tippyOptions } = getSpanNameTooltip(context, text);
      ctx.hoverPopoverTools.showPopover(event, content, tippyOptions);
    },
    onMouseleave: ctx.hoverPopoverTools.clearPopoverTimer,
  });
}

/** URL 外链仅在接口声明为 link 且协议可用时展示。 */
function renderUrl({ section, ctx }: CompositeEntryContext) {
  const url = section.items.find(item => item.type === 'link' && !item.isPlaceholder)?.value;
  if (typeof url !== 'string') return null;
  try {
    if (!['http:', 'https:'].includes(new URL(url).protocol)) return null;
  } catch {
    return null;
  }
  return (
    <CompositeUrlLink
      hoverPopoverTools={ctx.hoverPopoverTools}
      tooltip={window.i18n.t('前往')}
      url={url}
    />
  ) as unknown as VNode;
}

/** 按真实字段名登记列表中的特殊展示与交互，未登记的字段走接口元数据。 */
const fieldRules: Readonly<Record<string, FieldRule>> = {
  /** Span 名称的悬浮提示和详情资格分别判定。 */
  span_name: {
    byMode: { [RumModeEnum.SPAN]: { renderValue: renderSpanName } },
    columnEllipsisClass: 'rum-plain-ellipsis',
    composite: {
      prepare: context => ({ attributes: { 'data-trace-id': linkedTraceId(context) || undefined } }),
      renderPrefix: context => (context.row[SPAN_TYPE_FIELD] === 'view' ? renderUrl(context) : null),
      renderSuffix: context => renderRelated(context, true),
    },
  },
  /** 会话视角中有行标识的会话 ID 可打开详情。 */
  [SESSION_ID_FIELD]: {
    byMode: {
      [RumModeEnum.SESSION]: {
        renderValue: slot => renderDetail(slot, !!slot.context.rowId),
      },
    },
  },
  /** 页面视角中通过页面 ID 判定 URL 字段能否打开详情。 */
  [VIEW_URL_FIELD]: {
    byMode: {
      [RumModeEnum.VIEW]: {
        renderValue: slot => renderDetail(slot, hasFieldValue(slot.context.row[VIEW_ID_FIELD])),
      },
    },
    composite: {
      renderPrefix: renderUrl,
      renderSuffix: context => renderRelated(context),
    },
  },
  [SPAN_TYPE_FIELD]: {
    badge: { resolve: spanTypeContent },
    resolveContent: spanTypeContent,
    formatText: ({ placement, value }) =>
      placement === 'column' && typeof value === 'string' ? getRumSpanTypeLabel(value) : undefined,
  },
  kind: { badge: { resolve: kindContent }, resolveContent: kindContent },
  'attributes.outcome.type': {
    badge: { resolve: outcomeContent },
    resolveContent: outcomeContent,
  },
  'attributes.resource.cache.hit': {
    badge: { resolve: cacheHitContent },
    resolveContent: cacheHitContent,
  },
  'status.code': {
    badge: { resolve: statusBadge },
    columnTag: { resolveStyle: statusColumnStyle },
    resolveContent: statusContent,
  },
  'attributes.http.response.status_code': {
    badge: { resolve: httpStatusBadge },
    columnTag: { resolveStyle: httpStatusColumnStyle },
  },
  'attributes.http.request.method': { columnTag: {} },
  'attributes.action.frustration.type': { badge: { className: 'rum-badge-long-task' } },
  [ACTION_TARGET_SELECTOR_FIELD]: {
    byMode: {
      [RumModeEnum.SPAN]: {
        renderValue: ({ context: { placement, row, rowId } }) => {
          const selector = row[ACTION_TARGET_SELECTOR_FIELD];
          if (
            placement !== 'item' ||
            row[SPAN_TYPE_FIELD] !== 'action' ||
            typeof selector !== 'string' ||
            !selector.trim()
          )
            return;

          return (
            <ActionTargetCell
              colId={ACTION_TARGET_SELECTOR_FIELD}
              rowId={rowId}
              selector={selector}
            />
          ) as unknown as VNode;
        },
      },
    },
  },
  'attributes.action.type': { badge: { className: 'rum-badge-action' } },
  'attributes.long_task.entry_type': { badge: { className: 'rum-badge-long-task' } },
  'attributes.resource.type': { badge: { className: 'rum-badge-resource' } },
  'attributes.view.loading_type': {
    badge: {
      className: 'rum-badge-view',
      /**
       * @description 按页面加载类型选择复合标签图标。
       * @param value 单个标签对应的原始加载类型
       * @returns 已登记的图标配置，未知类型返回 undefined
       */
      resolve(value) {
        const type = String(value) as keyof typeof RUM_VIEW_LOADING_TYPE_ICONS;
        if (Object.hasOwn(RUM_VIEW_LOADING_TYPE_ICONS, type)) {
          return { icon: { icon: RUM_VIEW_LOADING_TYPE_ICONS[type], className: 'rum-field-badge-icon' } };
        }
      },
    },
  },
  'events.attributes.exception.type': { badge: { className: 'rum-badge-error' } },
  /** 视口尺寸在复合标签中使用固定图标。 */
  'virtual.viewport': {
    badge: { resolve: () => ({ icon: { icon: 'icon-chuangkou', className: 'rum-field-badge-icon is-viewport' } }) },
  },
  'attributes.view.url': { itemTextClass: 'rum-field-full-url' },
  'attributes.url.full': { itemTextClass: 'rum-field-full-url' },
  action_count: {
    byMode: {
      [RumModeEnum.SESSION]: countRule({ idField: SESSION_ID_FIELD, targetMode: RumModeEnum.SPAN, spanType: 'action' }),
      [RumModeEnum.VIEW]: viewCount,
    },
  },
  error_count: {
    byMode: {
      [RumModeEnum.SESSION]: countRule({ idField: SESSION_ID_FIELD, targetMode: RumModeEnum.SPAN, spanType: 'error' }),
      [RumModeEnum.VIEW]: viewCount,
    },
  },
  view_count: {
    byMode: { [RumModeEnum.SESSION]: countRule({ idField: SESSION_ID_FIELD, targetMode: RumModeEnum.VIEW }) },
  },
  request_count: { byMode: { [RumModeEnum.VIEW]: viewCount } },
};

/** 普通字段沿用通用渲染和接口元数据。 */
const defaultRule: FieldRule = { composite: { renderPrefix: renderUrl } };

/**
 * @description 查找字段登记的展示和交互规则。
 * @param fieldName 列或复合成员对应的真实字段名
 * @param extension 调用方追加的复合列插槽
 * @returns 字段专用规则，未登记时返回默认规则
 */
export function getFieldRule(
  fieldName: string,
  extension?: Pick<CompositeRenderRule, 'renderPrefix' | 'renderSuffix'>
): FieldRule {
  const rule = Object.hasOwn(fieldRules, fieldName) ? fieldRules[fieldName] : defaultRule;
  const resolved = rule.composite ? rule : { ...rule, composite: defaultRule.composite };
  return extension ? extendFieldRule(resolved, extension) : resolved;
}
