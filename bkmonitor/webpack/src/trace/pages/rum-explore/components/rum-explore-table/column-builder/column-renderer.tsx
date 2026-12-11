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
import { type RumEllipsisModeType, EVENTS_FIELD_PREFIX, RumModeEnum } from '../../../constants';
import { ARRAY_ITEM_EMPTY_PLACEHOLDER } from '../../../utils/array-field-formatter';
import ColumnHeader from '../components/column-header/column-header';
import CompositeCell from '../components/composite-cell/composite-cell';
import EventsCell from '../components/events-cell/events-cell';
import FieldValue from '../components/field-value/field-value';
import { getFieldRule } from '../field-rules';
import { hasFieldValue, resolveFieldCell } from './column-layout';

import type {
  BaseTableColumn,
  TableCellRenderContext,
} from '../../../../trace-explore/components/trace-explore-table/typing';
import type {
  CompositeValue,
  FieldValueSlot,
  IRumField,
  IRumSpanRecord,
  RumModeType,
  RumRenderContext,
  RumSortOrder,
  ValueContext,
} from '../../../typings';
import type { resolveColumnLayout } from './column-layout';
import type { SlotReturnValue } from 'tdesign-vue-next';

/**
 * @description 为 CommonTable 创建表头和单元格的渲染回调。
 * @param column 基础列配置
 * @param field 展示列的字段元信息
 * @param layout 已解析的复合布局和分析字段
 * @param mode 当前检索视角
 * @param renderCtx 表格业务事件与共享能力
 * @param ellipsisMode 单元格文本省略方式
 * @param columnSort 复合列的分类排序状态，非复合列不传
 * @returns 接入共享表格的列渲染属性
 */
export const buildRumColumnRenderer = (
  column: BaseTableColumn,
  field: IRumField | undefined,
  layout: ReturnType<typeof resolveColumnLayout>,
  mode: RumModeType,
  renderCtx: RumRenderContext,
  ellipsisMode: RumEllipsisModeType,
  columnSort?: { field: string; order: RumSortOrder }
): Pick<BaseTableColumn, 'align' | 'cellRenderer' | 'title'> => {
  const fieldName = column.colKey;
  const fieldRule = getFieldRule(fieldName);
  const { events, hoverPopoverTools } = renderCtx;
  const columnAlign = layout.sections ? undefined : fieldRule.byMode?.[mode]?.columnAlign;
  const rightAligned = columnAlign === 'right';
  const renderFieldValue = (context: ValueContext) => {
    const rule = context.fieldName === fieldName ? fieldRule : getFieldRule(context.fieldName);
    const renderValue = context.placement !== 'badge' ? rule.byMode?.[mode]?.renderValue : undefined;
    return (
      <FieldValue
        v-slots={
          renderValue && {
            value: (slot: FieldValueSlot) => {
              const content = renderValue({ ...slot, ctx: renderCtx });
              return content === undefined ? slot.renderDefault() : content;
            },
          }
        }
        context={context}
        ellipsisMode={ellipsisMode}
        hoverPopoverTools={hoverPopoverTools}
        presentation={rule}
      />
    );
  };
  return {
    align: columnAlign ?? column.align,
    title: () =>
      (
        <ColumnHeader
          class={layout.sections && 'rum-composite-header'}
          analysis={layout.analysisField && { field: layout.analysisField, candidates: layout.analysisFields }}
          colKey={fieldName}
          field={field}
          sort={columnSort?.order}
          sortField={columnSort?.field}
          onFieldAnalysis={events.onFieldAnalysis}
          onSortChange={events.onColumnSort}
        />
      ) as unknown as SlotReturnValue,
    cellRenderer: (row: IRumSpanRecord, column: BaseTableColumn, ctx: TableCellRenderContext) => {
      const rowId = ctx.getRowId(row);
      if (layout.sections) {
        const { attributes, rows, slots } = resolveFieldCell({
          ctx: renderCtx,
          field,
          fieldName,
          row,
          rowId,
          rule: fieldRule,
          sections: layout.sections,
        });
        /**
         * @description 渲染复合列成员，保留主字段占位并按标签位置应用展示配置。
         * @param {CompositeValue} member 当前记录解析出的字段和值
         * @param {'badge' | 'item'} placement 成员在复合行中的位置
         * @returns 当前成员的渲染节点
         */
        const renderMember = (member: CompositeValue, placement: 'badge' | 'item') => {
          if (member.isPlaceholder) return <span class='rum-empty-text'>{ARRAY_ITEM_EMPTY_PLACEHOLDER}</span>;
          return renderFieldValue({
            field: member.field,
            fieldName: member.field.name,
            placement,
            row,
            rowId,
            value: member.value,
          });
        };

        return (
          <CompositeCell
            {...attributes}
            v-slots={{
              ...slots,
              item: (item: CompositeValue) => renderMember(item, 'item'),
              badge: (badge: CompositeValue) => renderMember(badge, 'badge'),
            }}
            rows={rows}
          />
        ) as unknown as SlotReturnValue;
      }
      if (mode === RumModeEnum.SPAN && fieldName.startsWith(EVENTS_FIELD_PREFIX)) {
        return (
          <EventsCell
            active={renderCtx.isActive(rowId, fieldName)}
            column={column}
            ctx={ctx}
            field={field}
            row={row}
            onOpen={() => events.onEventsCellClick(row, fieldName)}
          />
        ) as unknown as SlotReturnValue;
      }

      const value = row[fieldName];
      const content = (
        <div class={fieldRule.columnEllipsisClass ?? ctx.isEnabledCellEllipsis(column)}>
          {hasFieldValue(value) ? (
            renderFieldValue({ field, fieldName, placement: 'column', row, rowId, value })
          ) : (
            <span class='rum-empty-text'>{ARRAY_ITEM_EMPTY_PLACEHOLDER}</span>
          )}
        </div>
      );
      return (
        <div
          class={[
            'explore-col explore-text-col',
            { 'is-align-right': rightAligned, 'is-align-with-title': rightAligned && !!column.sorter },
          ]}
        >
          {content}
        </div>
      ) as unknown as SlotReturnValue;
    },
  };
};
