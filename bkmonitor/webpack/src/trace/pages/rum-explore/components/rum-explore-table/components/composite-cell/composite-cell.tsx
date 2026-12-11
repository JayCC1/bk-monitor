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
import { type PropType, type SlotsType, defineComponent } from 'vue';
import type { VNodeChild } from 'vue';

import { ARRAY_ITEM_EMPTY_PLACEHOLDER } from '../../../../utils/array-field-formatter';
import FieldValue from '../field-value/field-value';
import FieldBadge from './field-badge';

import type { RumEllipsisModeType } from '../../../../constants';
import type {
  CompositeRow,
  CompositeValue,
  FieldBadgeSlot,
  FieldHoverTools,
  FieldPresentation,
  FieldValueSlot,
  IRumSpanRecord,
} from '../../../../typings';

import './composite-cell.scss';

export default defineComponent({
  name: 'RumCompositeCell',
  props: {
    ellipsisMode: { type: String as PropType<RumEllipsisModeType>, required: true },
    getPresentation: { type: Function as PropType<(fieldName: string) => FieldPresentation>, required: true },
    hoverPopoverTools: { type: Object as PropType<FieldHoverTools>, required: true },
    record: { type: Object as PropType<IRumSpanRecord>, required: true },
    rowId: { type: String, required: true },
    /** 已按当前记录解析的可见行，保留协议中的顺序和分隔符。 */
    rows: { type: Array as PropType<CompositeRow[]>, required: true },
  },
  slots: Object as SlotsType<{
    /** 可替换单个标签，或调用 renderDefault 复用默认标签。 */
    badge: (slot: FieldBadgeSlot) => VNodeChild;
    /** 可替换单个正文字段，或调用 renderDefault 复用默认正文。 */
    item: (slot: FieldValueSlot) => VNodeChild;
    /** 在当前行正文前插入入口。 */
    prefix: (row: CompositeRow) => VNodeChild;
    /** 在当前行标签后插入入口。 */
    suffix: (row: CompositeRow) => VNodeChild;
  }>,
  render() {
    if (!this.rows.length) {
      return <div class='explore-col rum-composite-col rum-empty-text'>{ARRAY_ITEM_EMPTY_PLACEHOLDER}</div>;
    }

    const renderMember = ({ field, isPlaceholder, value }: CompositeValue, placement: 'badge' | 'item') => {
      if (isPlaceholder) return <span class='rum-empty-text'>{ARRAY_ITEM_EMPTY_PLACEHOLDER}</span>;
      const context = { field, fieldName: field.name, row: this.record, rowId: this.rowId, value };
      const presentation = this.getPresentation(field.name);
      if (placement === 'badge') {
        return (
          <FieldBadge
            v-slots={this.$slots.badge && { badge: this.$slots.badge }}
            context={{ ...context, placement }}
            hoverPopoverTools={this.hoverPopoverTools}
            presentation={presentation.badge}
          />
        );
      }
      return (
        <FieldValue
          v-slots={this.$slots.item && { value: this.$slots.item }}
          context={{ ...context, placement }}
          ellipsisMode={this.ellipsisMode}
          hoverPopoverTools={this.hoverPopoverTools}
          presentation={presentation}
        />
      );
    };

    return (
      <div class='explore-col rum-composite-col'>
        {this.rows.map(row => (
          <div
            key={row.index}
            class={['rum-composite-line', { 'is-secondary': row.index > 0 }]}
          >
            {this.$slots.prefix?.(row)}
            {row.items.length > 0 && (
              <span class='rum-composite-main'>
                {row.items.map((item, index) => (
                  <span
                    key={item.key}
                    class='rum-composite-member'
                  >
                    {index > 0 && row.separator && <span class='rum-composite-separator'>{row.separator}</span>}
                    {renderMember(item, 'item')}
                  </span>
                ))}
              </span>
            )}
            {row.badges.length > 0 && (
              <span class='rum-composite-badges'>
                {row.badges.map(badge => (
                  <span
                    key={badge.key}
                    class='rum-composite-badge'
                  >
                    {renderMember(badge, 'badge')}
                  </span>
                ))}
              </span>
            )}
            {this.$slots.suffix?.(row)}
          </div>
        ))}
      </div>
    );
  },
});
