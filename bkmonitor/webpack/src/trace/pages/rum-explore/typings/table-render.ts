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
import type { CSSProperties, VNodeChild } from 'vue';

import type { CellIconConfig } from '../components/rum-explore-table/components/cell-icon/cell-icon';
import type { SPAN_KIND_MAPS } from '../constants';
import type { IRumCountDrillDown } from './common';
import type { RumModeType } from './enum';
import type { IRumSpanRecord } from './record';
import type { IRumTraceInfo } from './trace-link';
import type { IRumCompositeItem, IRumField } from './view-config';
import type { IUsePopoverTools } from '@/pages/alarm-center/components/alarm-table/hooks/use-popover';

/** 字段在复合标签位置的展示规则。 */
export interface BadgeRule {
  className?: string;
  resolve?: (value: unknown) => BadgePresentation | undefined;
}

export interface CompositeEntryContext extends FieldCellContext {
  section: Readonly<CompositeRow>;
}

/** 已解析元信息和展示条件的成员定义。 */
export interface CompositeMember {
  /** 接口字段索引中的成员元信息。 */
  field: IRumField;
  /** 当前成员是否为接口指定的主字段。 */
  isPrimary: boolean;
  /** 该成员在配置中的位置标识。 */
  key: string;
  /** 由接口 show_if 预处理得到的条件字段和允许值集合，所有字段均须命中。 */
  showIf: Array<[string, Set<string>]>;
  type?: IRumCompositeItem['type'];
}

/** 基于可见的复合行准备根节点属性，再由插槽创建入口。 */
export interface CompositeRenderRule {
  prepare?: (context: FieldCellContext) =>
    | undefined
    | {
        attributes?: Record<string, string | undefined>;
      };
  renderPrefix?: (context: CompositeEntryContext) => VNodeChild;
  renderSuffix?: (context: CompositeEntryContext) => VNodeChild;
}

/** 某条记录中最终可见的复合列行。 */
export interface CompositeRow {
  /** 位于正文后的可见标签。 */
  badges: CompositeValue[];
  /** 在接口配置中的行序号，用于区分主行和次行。 */
  index: number;
  /** 按配置顺序排列的可见正文成员。 */
  items: CompositeValue[];
  /** 两个可见正文成员之间的连接符。 */
  separator: string;
}

/** 与记录无关的复合列行布局。 */
export interface CompositeSection {
  /** 按配置顺序解析的标签成员。 */
  badges: CompositeMember[];
  /** 在原始 sections 配置中的位置。 */
  index: number;
  /** 按配置顺序解析的正文成员。 */
  items: CompositeMember[];
  /** 正文成员之间的连接符。 */
  separator: string;
}

/** 已定位到当前原始行的复合成员。 */
export interface CompositeValue {
  /** 成员的字段元信息。 */
  field: IRumField;
  /** 主字段无值时保留该成员的位置。 */
  isPlaceholder: boolean;
  /** 由成员位置生成的键，同一字段重复出现时依然唯一。 */
  key: string;
  type?: IRumCompositeItem['type'];
  /** 原始行中该字段的值。 */
  value: unknown;
}

/** 当前视角下计数字段的下钻目标。 */
export interface CountDrillDown extends Pick<IRumCountDrillDown, 'spanType' | 'targetMode'> {
  /** 从当前行读取筛选值并用于下钻条件的 ID 字段。 */
  idField: string;
}

/** 点击列头分析入口时打开的字段及其可切换范围。 */
export interface FieldAnalysisSelection {
  /** 复合列中支持分析的字段，按布局顺序排列。 */
  candidates: IRumField[];
  /** 初始分析字段，优先使用复合列的 primary。 */
  field: IRumField;
}

/** 单元格准备与插槽渲染共用的数据，不携带请求或可变表格状态。 */
export interface FieldCellContext {
  ctx: RumRenderContext;
  field?: IRumField;
  fieldName: string;
  row: IRumSpanRecord;
  rowId: string;
  rows: readonly CompositeRow[];
}

/** 字段正文的图标和备用文案。 */
export interface FieldContent {
  /** 字段默认图标。 */
  icon?: CellIconConfig;
  /** 枚举和格式化规则未提供文案时使用的文本。 */
  text?: string;
}

/** 表格共用的悬浮层控制器。 */
export type FieldHoverTools = Pick<IUsePopoverTools, 'clearPopoverTimer' | 'hidePopover' | 'showPopover'>;

/** 字段在表格中的展示位置，影响标签样式和可用的点击动作。 */
export type FieldPlacement = 'badge' | 'column' | 'item';

/** 标准字段值渲染所用的展示配置。 */
export interface FieldPresentation {
  /** 复合列标签的展示配置。 */
  badge?: BadgeRule;
  /** 字段出现在复合列正文时附加的文本样式类。 */
  itemTextClass?: string;
  /** 自定义字段展示文本，返回 undefined 时使用通用格式化。 */
  formatText?: (context: ValueContext<'column' | 'item'>) => string | undefined;
  /** 根据原始值解析独立列和复合正文的图标及备用文案。 */
  resolveContent?: (value: unknown) => FieldContent;
  /** 配置存在时，独立列使用标签样式。 */
  columnTag?: {
    resolveStyle?: (value: unknown) => CSSProperties | undefined;
  };
}

/** 按字段名登记的 RUM 表格展示和交互规则。 */
export interface FieldRule extends FieldPresentation {
  /** 随当前检索视角变化的独立列布局和字段插槽。 */
  byMode?: Partial<Record<RumModeType, FieldModeRule>>;
  /** 独立列正文的自定义省略样式。 */
  columnEllipsisClass?: string;
  /** 复合列与正文、标签并列的入口配置。 */
  composite?: CompositeRenderRule;
}

/** 规则适配层向正文插槽提供的表格能力。 */
export interface FieldRuleValueSlot extends FieldValueSlot {
  ctx: RumRenderContext;
}

/** 规则适配层向标签插槽提供的表格能力。 */
export interface FieldRuleBadgeSlot extends FieldBadgeSlot {
  ctx: RumRenderContext;
}

/** 条件菜单定位字段值所需的行和字段信息。 */
export interface FieldTargetInfo {
  /** 值实际所属的字段名。 */
  fieldName: string;
  /** 数组标签在原始数组中的下标。 */
  index?: number;
  /** 当前记录的表格行标识。 */
  rowId: string;
  /** 是否允许对该字段打开检索条件菜单。 */
  searchable: boolean;
}

/** 插槽复用默认正文时显式提供的节点属性和事件。 */
export interface FieldValueRenderOptions {
  class?: string;
  menuTrigger?: 'click' | 'contextmenu';
  /** 默认复用正文溢出提示，插槽提供自己的提示时可关闭。 */
  overflowTooltip?: boolean;
  onClick?: (event: MouseEvent) => void;
  onMouseenter?: (event: MouseEvent) => void;
  onMouseleave?: (event: MouseEvent) => void;
}

/** 正文插槽可完整替换节点，也可复用带条件菜单定位的默认正文。 */
export interface FieldValueSlot {
  context: ValueContext<'column' | 'item'>;
  target: FieldTargetInfo;
  text: string;
  renderDefault: (options?: FieldValueRenderOptions) => VNodeChild;
  renderText: () => VNodeChild;
}

/** 单个标签的插槽参数，数组项的原始下标保存在 target 中。 */
export interface FieldBadgeSlot {
  className: Array<string | undefined>;
  context: ValueContext<'badge'>;
  style?: CSSProperties;
  target: FieldTargetInfo;
  renderContent: () => VNodeChild;
  renderDefault: () => VNodeChild;
}

/** 当前表格实例的能力契约。视角由 getter 读取，避免捕获旧上下文。 */
export interface RumRenderContext {
  events: RumRenderEvents;
  hoverPopoverTools: FieldHoverTools;
  readonly mode: RumModeType;
  getTraceInfo: (traceId: string) => IRumTraceInfo | undefined;
  isActive: (rowId: string, fieldName: string) => boolean;
}

/** 表格提供的业务事件，渲染函数只负责绑定，页面负责执行。 */
export interface RumRenderEvents {
  onColumnSort: (order: RumSortOrder, field?: string) => void;
  onCountClick: (payload: IRumCountDrillDown) => void;
  onEventsCellClick: (row: IRumSpanRecord, fieldName: string) => void;
  onFieldAnalysis: (trigger: Element, selection: FieldAnalysisSelection) => void;
  onOpenDetail: (row: IRumSpanRecord) => void;
  onOpenSessionDetail: (row: IRumSpanRecord, sessionId: string) => void;
  onOpenTraceDetail: (trace: IRumTraceInfo) => void;
}

/** 表头排序状态，空串表示未排序。 */
export type RumSortOrder = '' | 'asc' | 'desc';

/** Trace 的 kind 图标定义兼容通用的表格渲染回调。 */
export type SpanKindPrefixIcon = (typeof SPAN_KIND_MAPS)[number]['prefixIcon'];

/** 独立列和复合成员共用的字段渲染参数。 */
export interface ValueContext<Placement extends FieldPlacement = FieldPlacement> {
  /** 用于枚举、单位和权限推导的字段元信息。 */
  field?: IRumField;
  /** 当前值所对应的真实字段名。 */
  fieldName: string;
  /** 当前字段在单元格中的展示位置。 */
  placement: Placement;
  /** 提供详情、下钻和按行确定单位的原始记录。 */
  row: IRumSpanRecord;
  /** 单元格菜单回溯原始记录所用的行标识。 */
  rowId: string;
  /** 未经展示格式化的原始字段值。 */
  value: unknown;
}

interface BadgePresentation extends FieldContent {
  style?: CSSProperties;
}

/** 字段在单个检索视角下的布局和内容渲染。 */
interface FieldModeRule {
  /** 只应用于独立列，与单元格有没有点击动作无关。 */
  columnAlign?: 'center' | 'left' | 'right';
  /** 复合标签插槽。返回 undefined 时使用默认标签，null 表示不渲染。 */
  renderBadge?: (slot: FieldRuleBadgeSlot) => VNodeChild;
  /** 独立列或复合正文插槽。返回 undefined 时使用默认正文，null 表示不渲染。 */
  renderValue?: (slot: FieldRuleValueSlot) => VNodeChild;
}
