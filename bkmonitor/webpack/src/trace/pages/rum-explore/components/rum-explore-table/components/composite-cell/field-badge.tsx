import { type PropType, type SlotsType, defineComponent } from 'vue';
import type { VNode, VNodeChild } from 'vue';

import { hasFieldValue } from '../../column-builder/column-layout';
import { getRatingClass } from '../../field-presentation';
import { formatCellText, getConditionMenuClass, overflowEvents, renderFieldIcon } from '../field-value/field-renderers';
import FieldTarget from '../field-value/field-target';

import type { BadgeRule, FieldBadgeSlot, FieldHoverTools, ValueContext } from '../../../../typings';

import '../field-value/field-value.scss';

export default defineComponent({
  name: 'RumFieldBadge',
  props: {
    context: { type: Object as PropType<ValueContext<'badge'>>, required: true },
    presentation: { type: Object as PropType<BadgeRule> },
    hoverPopoverTools: { type: Object as PropType<FieldHoverTools>, required: true },
  },
  slots: Object as SlotsType<{ badge: (slot: FieldBadgeSlot) => VNodeChild }>,
  render() {
    const { context, presentation, hoverPopoverTools } = this;
    const { field, fieldName, rowId, value } = context;

    const renderBadge = (value: unknown, index?: number) => {
      const badgeContext = { ...context, value };
      const appearance = presentation?.resolve?.(value);
      const text = formatCellText(badgeContext, appearance?.text);
      const icon = renderFieldIcon(appearance?.icon);
      const target = { fieldName, index, rowId, searchable: !!field?.is_searched };
      const className = [
        'rum-field-badge',
        presentation?.className,
        icon ? 'rum-icon-text' : undefined,
        getRatingClass(field, value),
      ];
      const style = appearance?.style;
      const renderContent = () => (
        <>
          {icon}
          <span
            class='rum-field-text rum-field-text--no-ellipsis'
            {...overflowEvents(hoverPopoverTools)}
          >
            {text}
          </span>
        </>
      ) as unknown as VNode;
      const renderDefault = () => (
        <FieldTarget
          style={style}
          class={[className, getConditionMenuClass(target.searchable)]}
          fieldName={fieldName}
          index={index}
          rowId={rowId}
        >
          {renderContent()}
        </FieldTarget>
      ) as unknown as VNode;
      return this.$slots.badge
        ? this.$slots.badge({ className, context: badgeContext, style, target, renderContent, renderDefault })
        : renderDefault();
    };

    if (!Array.isArray(value)) return hasFieldValue(value) ? renderBadge(value) : null;
    return value.map((item, index) =>
      hasFieldValue(item) ? (
        <span
          key={index}
          class='rum-field-badge-item'
        >
          {renderBadge(item, index)}
        </span>
      ) : null
    );
  },
});
