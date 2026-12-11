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
import { h } from 'vue';

import {
  RUM_HTTP_STATUS_CODE_MAP,
  RUM_STATUS_CODE_MAP,
  RumHttpStatusCodeGroupEnum,
  SPAN_KIND_MAPS,
  SPAN_TYPE_META,
} from '../../constants';

import type { FieldContent, IRumField, SpanKindPrefixIcon } from '../../typings';
import type { CellIconConfig } from './components/cell-icon/cell-icon';

/**
 * @description 按接口阈值顺序匹配数值评级，未命中时取最后一档。
 * @param field 包含评级阈值的字段元信息
 * @param value 字段原始值
 * @returns 评级样式类，数组、非有限数值或无有效评级时返回空串
 */
export const getRatingClass = (field: IRumField | undefined, value: unknown) => {
  const thresholds = field?.rating_config;
  const number = Number(value);
  if (!thresholds?.length || Array.isArray(value) || !Number.isFinite(number)) return '';
  const rating = (thresholds.find(item => item.value === undefined || number <= item.value) ?? thresholds.at(-1))
    ?.rating;
  if (!['good', 'needs_improvement', 'poor'].includes(rating)) return '';
  return `rum-rating-value is-${rating.replace('_', '-')}`;
};

/**
 * @description 将旧字库类名拆成图标名和样式类，字库基础类由 CellIcon 提供。
 * @param fontClasses 包含图标名和样式类的字库类名
 * @param className 调用方补充的图标样式类
 * @returns CellIcon 配置，无图标名时返回 undefined
 */
const toFontIconConfig = (fontClasses: string, className: string): CellIconConfig | undefined => {
  const [icon, ...styleClasses] = fontClasses
    .trim()
    .split(/\s+/)
    .filter(name => name !== 'icon-monitor');
  return icon ? { icon, className: [className, ...styleClasses].join(' ') } : undefined;
};

/**
 * @description 判断 Trace 的 kind 图标是否可直接用于 RUM 字段。
 * @param icon Trace 的 kind 图标类名或渲染回调
 * @returns 回调无需表格上下文时返回 true
 */
const isContextFreeKindIcon = (
  icon: SpanKindPrefixIcon | undefined
): icon is () => ReturnType<Exclude<SpanKindPrefixIcon, string>> => typeof icon === 'function' && icon.length === 0;

/**
 * @description 按 HTTP 状态码分组选取复合标签底色。
 * @param value 原始 HTTP 状态码
 * @returns 标签色变量，未知分组返回 undefined
 */
export function httpStatusBadge(value: unknown) {
  const group = Math.floor(Number(value) / 100);
  const config = RUM_HTTP_STATUS_CODE_MAP[group];
  if (!config) return;
  const tint = group === RumHttpStatusCodeGroupEnum.SUCCESS ? '#23ad89' : config.tagBgColor;
  return { style: { '--rum-badge-tint': tint } };
}

/**
 * @description 为独立列标签提供 HTTP 状态码前景与背景色。
 * @param value 原始 HTTP 状态码
 * @returns 分组配色，未知分组沿用默认样式
 */
export function httpStatusColumnStyle(value: unknown) {
  const config = RUM_HTTP_STATUS_CODE_MAP[Math.floor(Number(value) / 100)];
  if (config) return { color: config.tagColor, backgroundColor: config.tagBgColor };
}

/**
 * @description 复用 Trace 的 kind 枚举别名及图标。
 * @param value 原始 kind 值
 * @returns 适配 CellIcon 的图标和备用文案
 */
export function kindContent(value: unknown): FieldContent {
  const meta = SPAN_KIND_MAPS[Number(value)];
  const icon = meta?.prefixIcon;
  if (typeof icon === 'string') return { text: meta.alias, icon: toFontIconConfig(icon, 'prefix-icon') };
  return { text: meta?.alias, icon: isContextFreeKindIcon(icon) ? { icon } : undefined };
}

/**
 * @description 读取 Span 类型的展示元数据，优先使用图片图标，其次使用字库图标。
 * @param value 原始 Span 类型
 * @returns 类型对应的图标和备用文案
 */
export function spanTypeContent(value: unknown): FieldContent {
  const { icon: source, fontIcon, label } = SPAN_TYPE_META[String(value)] ?? {};
  if (source) return { text: label, icon: { icon: () => h('img', { class: 'span-type-icon', alt: '', src: source }) } };
  return {
    text: label,
    icon: fontIcon ? toFontIconConfig(fontIcon, 'span-type-font-icon') : undefined,
  };
}

/** 复合标签逐值解析 Span 状态文案和标签色变量。 */
export function statusBadge(value: unknown) {
  const config = RUM_STATUS_CODE_MAP[Number(value)];
  if (config) return { text: config.alias, style: { '--rum-badge-tint': config.tagColor } };
}

/** 独立列标签使用状态映射中的前景色和背景色。 */
export function statusColumnStyle(value: unknown) {
  const config = RUM_STATUS_CODE_MAP[Number(value)];
  if (config) return { color: config.tagColor, backgroundColor: config.tagBgColor };
}

/** 按 Span 状态码提供备用文案，接口枚举别名仍优先展示。 */
export function statusContent(value: unknown): FieldContent {
  return { text: RUM_STATUS_CODE_MAP[Number(value)]?.alias };
}
