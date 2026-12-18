const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '../src/trace/pages/alarm-governance');
const trace = id => require(require.resolve(id, { paths: [root] }));
const modules = new Map();
function load(filename, dependencies = {}, cache = modules) {
  const file = path.resolve(root, filename.endsWith('.tsx') ? filename : `${filename}.ts`);
  if (cache.has(file)) return cache.get(file);
  const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'vue.h',
      jsxFragmentFactory: 'vue.Fragment',
    },
    reportDiagnostics: true,
  });
  assert.equal(diagnostics.length, 0);
  const exports = {};
  cache.set(file, exports);
  new Function('require', 'exports', 'window', 'process', 'vue', outputText)(
    id => {
      if (dependencies[id]) return dependencies[id];
      if (id.startsWith('.') && id.endsWith('.scss')) {
        assert.ok(fs.existsSync(path.resolve(path.dirname(file), id)), `Missing stylesheet ${id}`);
        return {};
      }
      if (id === 'tippy.js') return trace(id);
      if (id === '@/hooks/use-match-rule-fields') {
        return load(
          '../../hooks/use-match-rule-fields',
          {
            vue: require(require.resolve('vue', { paths: [root] })),
            'trace/components/retrieval-filter/typing': { EFieldType: { keyword: 'keyword' } },
            'trace/components/time-range/utils': { handleTransformToTimestamp: () => [0, 3000000000] },
            ...dependencies,
          },
          cache
        );
      }
      if (id.startsWith('monitor-api/modules/'))
        return new Proxy(
          {},
          {
            get: (_, name) => () => {
              throw new Error(`Unexpected API request ${id}.${name}`);
            },
          }
        );
      if (id === 'lodash') return require('lodash');
      if (!id.startsWith('.')) throw new Error(`Unexpected dependency ${id}`);
      return load(path.resolve(path.dirname(file), id), dependencies, cache);
    },
    exports,
    dependencies.window,
    dependencies.process ?? process,
    dependencies.vue
  );
  return exports;
}

const { cloneRule, readRule, writeDraft, writeRule, newRule } = load('transform');
const { ruleErrors, toggleMode, validateGroup, validateRule } = load('utils/rules');
const t = (text, params) => text.replace(/\{(\w+)\}/g, (_, key) => params[key]);
const time = [0, 3000000000];

test('R2 round-trip preserves disabled ITSM, old AI, join order, empty strings and only submits writable fields', () => {
  for (const legacy of [{}, { user_groups: [] }, { user_groups: [6] }]) {
    const input = {
      id: 1,
      user_type: 'follower',
      assign_group_id: 2,
      is_enabled: false,
      user_groups: [1],
      actions: [{ action_id: 7, action_type: 'itsm', is_enabled: false }],
      conditions: [
        { field: 'tags.a_b', method: 'eq', condition: '', value: [''] },
        { field: 'x', method: 'nreg', condition: 'or', value: ['x'] },
      ],
      dispatch_config: { ai_analysis: legacy, noise: false },
      alert_severity: 0,
      additional_tags: [],
    };
    const rule = readRule(input);
    const { user_type, assign_group_id, ...expected } = input;
    assert.deepEqual(writeRule(rule), expected);
    assert.equal(validateRule(rule, t), '');
    assert.match(validateRule(cloneRule(rule), t), /企微群/);
  }
});

test('匹配条件只挂载一层提示，保留完整值、空值和 AND 关系，检索仍使用原有提示', async () => {
  const vue = trace('vue');
  const { renderToString } = trace('vue/server-renderer');
  const filter = '../../components/retrieval-filter';
  const cache = new Map();
  const deps = {
    vue,
    window: { i18n: { t } },
    '@vueuse/core': trace('@vueuse/core'),
    './kv-tag.scss': {},
    'vue-i18n': { useI18n: () => ({ t }) },
    'vue-tippy': {},
    'bkui-vue': {},
    '../store/governance': { useGovernanceStore: () => ({ fieldMap: new Map(), valueNames: new Map() }) },
    '@/components/retrieval-filter/ui-selector-options': {},
    '@/hooks/use-match-rule-fields': {},
  };
  const KvTag = load(`${filter}/kv-tag.tsx`, deps, cache).default;
  const Conditions = load(
    'components/rule-conditions.tsx',
    {
      ...deps,
      '@/components/retrieval-filter/kv-tag': { default: KvTag },
      '@/components/retrieval-filter/typing': load(`${filter}/typing`, deps, cache),
    },
    cache
  ).default;
  const values = ['alpha', '', 'beta', '<b>gamma</b>'];
  const app = vue.createSSRApp({
    render: () =>
      vue.h('main', [
        vue.h(Conditions, { value: [{ field: 'tags', method: 'issuperset', values }] }),
        vue.h(KvTag, {
          value: {
            key: { id: 'count', name: 'count' },
            method: { id: 'eq', name: 'in' },
            value: [
              { id: 0, name: 0 },
              { id: 1, name: 1 },
            ],
          },
        }),
      ]),
  });
  const defaults = [],
    tips = [];
  app.directive('tippy', {
    getSSRProps: ({ value }) => {
      tips.push(value);
    },
  });
  app.directive('bkTooltips', {
    getSSRProps: ({ value }) => {
      defaults.push(value);
    },
  });
  const html = await renderToString(app);
  assert.ok(html.includes('+1'));
  assert.match(html, />0</);
  assert.equal(tips.length, 1);
  assert.equal(tips[0].content, 'tags issuperset alpha AND - 空 - AND beta AND <b>gamma</b>');
  assert.equal(tips[0].allowHTML, false);
  assert.ok(tips[0].theme.split(' ').includes('dark'));
  assert.equal(defaults.length, 1);
  assert.match(await renderToString(defaults[0].content), /count eq 0 OR 1/);
});

test('各处优先级标签保留原值，只有规则组选择框的文件夹标签省略 P', async () => {
  const vue = trace('vue');
  const { renderToString } = trace('vue/server-renderer');
  const Badge = load('components/priority-badge.tsx', { vue }).default;
  for (const value of [-999, 0, 1, 150, 10000]) {
    for (const variant of [undefined, 'emphasis', 'folder']) {
      const html = await renderToString(vue.h(Badge, { value, variant }));
      assert.equal(html.replace(/<[^>]+>/g, ''), variant === 'folder' ? String(value) : `P${value}`);
    }
  }
});

test('通知群和追加标签复制等待实际结果，失败允许重试，空值不触发写入', async () => {
  const messages = [],
    writes = [];
  const vue = trace('vue');
  const TagInput = load(
    'components/rule-tag-input.tsx',
    {
      vue: { ...vue, useTemplateRef: () => vue.shallowRef(null) },
      '@vueuse/core': trace('@vueuse/core'),
      'vue-i18n': { useI18n: () => ({ t }) },
      'bkui-vue': { Message: value => messages.push(value) },
      'bkui-vue/lib/icon': {},
      '@/components/selection-decoder/utils/clipboard': {
        copyText: text => new Promise((resolve, reject) => writes.push({ text, resolve, reject })),
      },
    },
    new Map()
  ).default;
  const props = { value: ['001', 'WXIM900719925474099312'] };
  const field = TagInput.setup(props);
  const first = field.copy();
  await field.copy();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].text, props.value.join('\n'));
  assert.deepEqual(messages, []);
  writes[0].reject(new Error('Permission denied'));
  await first;
  assert.deepEqual(messages, [{ theme: 'error', message: '复制失败，请手动复制' }]);
  const second = field.copy();
  writes[1].resolve();
  await second;
  assert.deepEqual(messages[1], { theme: 'success', message: '复制成功' });
  props.value = [];
  await field.copy();
  assert.equal(writes.length, 2);
  assert.equal(field.copying.value, false);
});

test('列表气泡区分启用、停用和删除，取消、重复触发或目标变化均不提交', async ctx => {
  const vue = trace('vue');
  const scope = vue.effectScope();
  ctx.after(() => scope.stop());
  const events = [];
  let focused = 0;
  const button = { isConnected: true, focus: () => focused++ };
  const refs = { control: { $el: button }, panel: {} };
  const popups = new Set();
  const Confirm = load(
    'components/rule-confirm.tsx',
    {
      vue: { ...vue, useTemplateRef: name => vue.shallowRef(refs[name]) },
      'vue-i18n': { useI18n: () => ({ t }) },
      'bkui-vue': { Button: 'button', Switcher: 'switcher' },
      'vue-tippy': {
        useTippy: (target, options) => {
          assert.equal(target, button);
          assert.equal(options.content(), refs.panel);
          return { show: () => popups.add(options), destroy: () => popups.delete(options) };
        },
      },
      '../hooks/use-popup-trigger': { usePopupTrigger: () => vue.shallowRef() },
    },
    new Map()
  ).default;
  const props = vue.shallowReactive({ row: { enabled: true }, action: 'toggle', disabled: false });
  const state = scope.run(() => Confirm.setup(props, { emit: event => events.push(event) }));
  const render = () => Confirm.render.call({ ...props, ...vue.proxyRefs(state) }).children;
  const getPanel = () => render()[1].children[0];
  const actions = () => getPanel().children.find(child => child.props?.class === 'ag-confirm-footer').children;
  for (const [action, enabled, label] of [['toggle', false, '启用'], ['toggle', true, '停用'], ['remove', true, '删除']]) {
    props.action = action;
    props.row = { enabled };
    await vue.nextTick();
    const control = render()[0].props;
    const open = control.beforeChange || control.onClick;
    assert.equal(open(), false);
    await vue.nextTick();
    assert.equal(popups.size, 1);
    const [{ offset }] = popups;
    const reference = { width: action === 'toggle' ? 36 : 24 };
    assert.deepEqual(offset({ placement: 'bottom-start', reference }), [reference.width / 2 - 34, 8]);
    assert.deepEqual(offset({ placement: 'top-end', reference }), [34 - reference.width / 2, 8]);
    if (action === 'toggle') assert.equal(render()[0].props.modelValue, enabled);
    assert.equal(getPanel().props['aria-label'], `确定${label}该规则？`);
    const [submit, cancel] = actions();
    assert.equal(submit.children, label);
    assert.equal(state.trigger.value, button);
    cancel.props.onClick();
    await vue.nextTick();
    assert.equal(popups.size, 0);
    assert.equal(state.trigger.value, undefined);
    open();
    open();
    assert.equal(state.trigger.value, undefined);
    open();
    props.row = { enabled };
    await vue.nextTick();
    assert.equal(state.trigger.value, undefined);
  }
  assert.equal(focused, 3);
  assert.deepEqual(events, []);
  state.toggle();
  const [submit] = actions();
  submit.props.onClick();
  submit.props.onClick();
  assert.deepEqual(events, ['confirm']);
  props.disabled = true;
  state.toggle();
  assert.equal(state.trigger.value, undefined);
});

test('浮层识别微前端内的按钮和内容，空白点击关闭，Esc 还原焦点，卸载移除全部监听', ctx => {
  const vue = trace('vue');
  const core = trace('@vueuse/core');
  const win = new EventTarget();
  const scope = vue.effectScope();
  const original = globalThis.Element;
  globalThis.Element = class {};
  ctx.after(() => {
    scope.stop();
    if (original) globalThis.Element = original;
    else delete globalThis.Element;
  });
  const { usePopupTrigger } = load(
    'hooks/use-popup-trigger',
    {
      vue,
      window: win,
      '@vueuse/core': {
        ...core,
        onClickOutside: (target, handler, options) => core.onClickOutside(target, handler, { ...options, window: win }),
      },
    },
    new Map()
  );
  const panel = vue.shallowRef(new Element());
  let focused = 0;
  const button = Object.assign(new Element(), { isConnected: true, focus: () => focused++ });
  const dismissed = [];
  const trigger = scope.run(() =>
    usePopupTrigger(panel, reason => {
      dismissed.push(reason);
      trigger.value = undefined;
    })
  );
  const click = target => {
    // Shadow DOM 会重定向 event.target，真实点击对象只能从 composedPath 取得。
    const path = [new Element(), target, win];
    for (const type of ['pointerdown', 'click']) {
      win.dispatchEvent(Object.assign(new Event(type), { detail: 1, composedPath: () => path }));
    }
  };
  const escape = isComposing =>
    win.dispatchEvent(
      Object.assign(new Event('keydown', { cancelable: true }), {
        key: 'Escape',
        isComposing,
      })
    );
  trigger.value = button;
  click(panel.value);
  escape(true);
  assert.deepEqual(dismissed, []);
  assert.equal(escape(false), false);
  assert.deepEqual(dismissed, ['escape']);
  assert.equal(focused, 1);
  trigger.value = button;
  click(button);
  assert.equal(trigger.value, button);
  trigger.value = undefined;
  trigger.value = button;
  click(new Element());
  assert.deepEqual(dismissed, ['escape', 'outside']);
  assert.equal(focused, 1);
  trigger.value = button;
  scope.stop();
  for (const type of ['keydown', 'pointerdown', 'click']) assert.equal(getEventListeners(win, type).length, 0);
});

test('自定义维度在同一面板内切换到取值，确认前不写入，保留原条件关系与空字符串', async ctx => {
  const vue = trace('vue');
  const scope = vue.effectScope();
  ctx.after(() => scope.stop());
  const cache = new Map(),
    changes = [];
  const filter = '../../components/retrieval-filter';
  let focused = 0;
  const deps = {
    vue: {
      ...vue,
      onBeforeUnmount: vue.onScopeDispose,
      onUnmounted: vue.onScopeDispose,
      useTemplateRef: key => vue.shallowRef(key === 'valueSelector' ? { focusFn: () => focused++ } : null),
    },
    window: Object.assign(new EventTarget(), { i18n: { t } }),
    '@vueuse/core': trace('@vueuse/core'),
    'vue-i18n': { useI18n: () => ({ t }) },
    'vue-tippy': {},
    'bkui-vue': {},
    'monitor-common/utils': { random: () => 'key' },
    'monitor-common/utils/navigator': { detectOperatingSystem: () => 'macOS' },
    'trace/directive/overflow-tips': {},
    '../empty-status/empty-status': {},
    './cascade-selector': {},
    './scope-input': {},
    './value-tag-selector': {},
    './ui-selector-options.scss': {},
    '../store/governance': { useGovernanceStore: () => ({ fieldMap: new Map(), valueNames: new Map() }) },
    '@/components/retrieval-filter/kv-tag': {},
  };
  const Options = load(`${filter}/ui-selector-options.tsx`, deps, cache).default;
  const Conditions = load(
    'components/rule-conditions.tsx',
    {
      ...deps,
      '@/components/retrieval-filter/ui-selector-options': { default: Options },
      '@/components/retrieval-filter/typing': load(`${filter}/typing`, deps, cache),
    },
    cache
  ).default;
  const value = [
    { field: 'alert.metric', method: 'eq', join: '', values: ['cpu'] },
    { field: 'tags.env', method: 'eq', join: 'or', values: ['prod'] },
  ];
  const form = scope.run(() => Conditions.setup({ value, editable: true }, { emit: (_, rows) => changes.push(rows) }));
  form.open.value = true;
  form.editing.value = 1;
  const selector = scope.run(() =>
    Options.setup(
      {
        get fields() {
          return form.fields.value;
        },
        get show() {
          return form.open.value;
        },
        value: form.selected.value,
        noValueOfMethods: [],
      },
      { emit: (_, result) => form.confirm(result) }
    )
  );
  await vue.nextTick();
  deps.window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', isComposing: true }));
  assert.equal(form.open.value, true);
  focused = 0;
  selector.searchValue.value = 'no results';
  form.custom.value = '  tags.自定义  ';
  await form.useCustom(selector.selectField);
  assert.equal(form.open.value, true);
  assert.equal(form.custom.value, '');
  assert.equal(selector.searchValue.value, '');
  assert.equal(selector.checkedItem.value.name, 'tags.自定义');
  assert.equal(focused, 1);
  assert.equal(changes.length, 0);
  selector.handleValueChange([
    { id: '', name: '空字符串' },
    { id: 'x', name: 'x' },
  ]);
  await selector.handleConfirm();
  assert.equal(form.open.value, false);
  assert.deepEqual(changes, [[value[0], { field: 'tags.自定义', method: 'eq', join: 'or', values: ['', 'x'] }]]);
  assert.equal(value[1].field, 'tags.env');
});

test('快速切换字段时关闭的候选面板不能在请求返回后重新监听键盘', async ctx => {
  const vue = trace('vue');
  const scope = vue.effectScope();
  ctx.after(() => scope.stop());
  const win = Object.assign(new EventTarget(), { i18n: { t } });
  const requests = [];
  const Options = load(
    '../../components/retrieval-filter/value-options.tsx',
    {
      vue: { ...vue, useTemplateRef: () => vue.shallowRef(null) },
      window: win,
      '@vueuse/core': trace('@vueuse/core'),
      'vue-i18n': { useI18n: () => ({ t }) },
      'trace/directive/overflow-tips': {},
      '../../static/img/spinner.svg': {},
      '../empty-status/empty-status': {},
      './text-highlighter': {},
      './value-options.scss': {},
    },
    new Map()
  ).default;
  const props = vue.shallowReactive({
    isPopover: true,
    show: false,
    fieldInfo: { field: 'tags.env', isEnableOptions: true },
    selected: [],
    search: '',
    limit: 20,
    getValueFn: () => new Promise(resolve => requests.push(resolve)),
  });
  const options = [];
  const view = scope.run(() =>
    Options.setup(props, {
      emit(event, list) {
        if (event === 'getOptions') options.push(list);
      },
    })
  );
  for (const show of [true, false, true]) {
    props.show = show;
    await vue.nextTick();
  }
  requests[1]({ list: [{ id: 'new' }], count: 1 });
  await new Promise(setImmediate);
  requests[0]({ list: [{ id: 'old' }], count: 1 });
  await new Promise(setImmediate);
  assert.deepEqual(view.localOptions.value, [{ id: 'new' }]);
  assert.deepEqual(options, [[{ id: 'new' }]]);
  assert.equal(getEventListeners(win, 'keydown').length, 1);
  scope.stop();
  assert.equal(getEventListeners(win, 'keydown').length, 0);
});

test('校验提示位于控件右侧，支持键盘、纯文本内容和局部定位，恢复后不再输出错误态', () => {
  const vue = trace('vue');
  const { default: Field, focusFirstError } = load(
    'components/validation-field.tsx',
    {
      vue: { ...vue, useId: () => 'id' },
      'bkui-vue/lib/icon': { ExclamationCircleShape: 'i' },
    },
    new Map()
  );
  const control = vue.h('input');
  const render = message => Field.render.call({ ...Field.setup(), message, $slots: { default: () => [control] } });
  const message = '组名 <test> · 请检查规则';
  const wrapper = render(message);
  const tip = wrapper.children.at(-1);
  assert.equal(wrapper.props['aria-invalid'], 'true');
  assert.equal(tip.type, 'button');
  assert.equal(tip.props.type, 'button');
  assert.equal(tip.props['aria-label'], message);
  assert.equal(tip.children.at(-1).props.id, wrapper.props['aria-describedby']);
  assert.equal(tip.props['v-tippy'].content, message);
  assert.equal(tip.props['v-tippy'].allowHTML, false);
  assert.equal(tip.props['v-tippy'].placement, 'right');
  assert.match(tip.props['v-tippy'].trigger, /focus/);
  const calls = [];
  focusFirstError({
    querySelector: selector => {
      assert.equal(selector, '.ag-validation-tip');
      return { scrollIntoView: () => calls.push('scroll'), focus: () => calls.push('focus') };
    },
  });
  assert.deepEqual(calls, ['scroll', 'focus']);
  const valid = render();
  assert.equal(valid.props['aria-invalid'], undefined);
  assert.equal(valid.children.at(-1), undefined);
});

test('规则校验按控件返回原因，独立检查通知升级、标签、双群和降噪方向', () => {
  const row = {
    ...newRule(1),
    dispatch: true,
    tags: ['key:a', 'key=b'],
    notice: { enabled: true, upgrade: { enabled: true, interval: 0, teams: [] } },
    ai: { alertChatIds: ['a,b'], incidentChatIds: [] },
  };
  const issues = ruleErrors(row, t);
  assert.deepEqual(Object.keys(issues).sort(), [
    'alertChatIds',
    'conditions',
    'incidentChatIds',
    'tags',
    'teams',
    'upgradeInterval',
    'upgradeTeams',
  ]);
  assert.match(issues.alertChatIds, /告警分析/);
  assert.match(issues.incidentChatIds, /故障分析/);
  assert.equal(ruleErrors(row, t, 'actions').conditions, undefined);
  assert.deepEqual(ruleErrors(row, t, 'upgrade'), {
    upgradeInterval: '升级间隔必须为正整数',
    upgradeTeams: '请选择升级告警组',
  });
  assert.deepEqual(ruleErrors(row, t, 'teams'), { teams: '请选择告警组' });
  row.notice.upgrade.enabled = false;
  assert.deepEqual(ruleErrors(row, t, 'upgrade'), {});
  const noise = toggleMode(row, 'noise', true);
  assert.deepEqual(ruleErrors(noise, t, 'actions'), {});
  noise.noise.scopes = [];
  assert.deepEqual(ruleErrors(noise, t, 'actions'), { scopes: '请至少选择一个降噪方向' });
});

function formHarness() {
  const vue = trace('vue');
  const group = { id: 1, name: '测试组' };
  const store = { groupMap: new Map([[1, group]]), editable: g => !!g, data: { groups: [group] } };
  const events = [],
    focused = [];
  const mocks = {
    vue: { ...vue, useTemplateRef: () => vue.shallowRef('form') },
    'vue-i18n': { useI18n: () => ({ t }) },
    'bkui-vue': {},
    './rule-fields': {},
    './priority-badge': {},
    './select-options': {},
    './action-menu': {},
    './validation-field': { focusFirstError: target => focused.push(target) },
    '../store/governance': { useGovernanceStore: () => store },
  };
  const scope = vue.effectScope();
  const setup = (file, props) =>
    scope.run(() =>
      load(`components/${file}.tsx`, mocks, new Map()).default.setup(props, {
        emit: (...args) => events.push(args),
      })
    );
  return { vue, setup, events, focused, stop: () => scope.stop() };
}

test('抽屉首次提交才标错，展开出错区块，连续提交重新定位，修改后只清除相关提示', async ctx => {
  const { vue, setup, events, focused, stop } = formHarness();
  ctx.after(stop);
  const initial = { ...newRule(), dispatch: true, ai: { alertChatIds: [], incidentChatIds: [] } };
  const props = vue.shallowReactive({ initial });
  const form = setup('rule-editor', props);
  form.collapsed.value = ['dispatch', 'ai'];
  assert.deepEqual(form.errors.value, {});
  form.submit();
  await vue.nextTick();
  assert.deepEqual(form.collapsed.value, []);
  assert.deepEqual(Object.keys(form.errors.value).sort(), [
    'alertChatIds',
    'conditions',
    'groupId',
    'incidentChatIds',
    'teams',
  ]);
  form.patch({ ...initial, groupId: 1, teams: [2], conditions: [{ field: 'ip', method: 'eq', values: [''] }] });
  assert.deepEqual(Object.keys(form.errors.value), ['alertChatIds', 'incidentChatIds']);
  form.collapsed.value = ['dispatch', 'ai'];
  form.submit();
  await vue.nextTick();
  assert.deepEqual(form.collapsed.value, ['dispatch']);
  assert.deepEqual(focused, ['form', 'form']);
  assert.ok(events.every(([name]) => name !== 'save'));
  form.patch({ ...form.row.value, ai: { alertChatIds: ['001'], incidentChatIds: ['002'] } });
  form.submit();
  assert.equal(events.at(-1)[0], 'save');
  assert.deepEqual(form.errors.value, {});
  props.fieldErrors = { teams: '无效组', alertChatIds: '无效群' };
  await vue.nextTick();
  assert.deepEqual(form.collapsed.value, []);
  form.patch({ ...form.row.value, teams: [3] });
  assert.deepEqual(form.errors.value, { alertChatIds: '无效群' });
  const actions = setup('rule-editor', {
    initial: { ...newRule(), dispatch: true },
    actionsOnly: true,
    showErrors: true,
  });
  assert.deepEqual(actions.errors.value, { teams: '请选择告警组' });
  const historical = setup('rule-editor', {
    initial: { ...newRule(), ai: { alertChatIds: ['001'], incidentChatIds: ['002'] }, tags: ['bad'] },
    actionsOnly: true,
  });
  historical.submit();
  assert.match(historical.errors.value.modes, /告警分派.*标签格式/);
  historical.patch(toggleMode(historical.row.value, 'dispatch', true));
  assert.equal(historical.errors.value.modes, undefined);
  assert.match(historical.errors.value.tags, /标签格式/);
});

test('批量校验只检查实际变更行，冲突定位到正在批改的控件，并保留规则组及行标识', async ctx => {
  const { vue, setup, events, focused, stop } = formHarness();
  ctx.after(stop);
  const row = {
    ...newRule(1),
    id: 123,
    dispatch: true,
    teams: [1],
    notice: { enabled: true, upgrade: { enabled: true, interval: 5, teams: [2] } },
  };
  const noise = toggleMode({ ...newRule(1), id: 99 }, 'noise', true);
  const rows = [noise, row];
  const form = setup('batch-edit', { field: 'teams', rows });
  form.form.value = { ...form.form.value, teams: [2] };
  assert.deepEqual(form.errors.value, {});
  form.save();
  await vue.nextTick();
  assert.equal(form.targets.value.length, 1);
  assert.match(form.errors.value.teams, /测试组 · #123 · .*重复/);
  assert.deepEqual(focused, ['form']);
  assert.equal(events.length, 0);
  form.form.value = { ...form.form.value, teams: [1] };
  form.save();
  assert.deepEqual(form.errors.value, {});
  assert.equal(events.length, 0);
  form.form.value = { ...form.form.value, teams: [3] };
  form.save();
  assert.deepEqual(events[0][1], [row]);
  assert.deepEqual(events[0][2][0].teams, [3]);
  const ai = setup('batch-edit', { field: 'ai', rows });
  ai.save();
  assert.deepEqual(Object.keys(ai.errors.value), ['alertChatIds', 'incidentChatIds']);
});

test('unchanged legacy priority is preserved, group renames and priorities respect R2 constraints', () => {
  const original = { id: 1, name: 'Existing', priority: -999 };
  const groups = [original, { id: 3, name: 'Taken', priority: 61 }];
  const check = patch => validateGroup({ ...original, ...patch }, groups, original, t);
  assert.equal(check({ name: 'Renamed' }), '');
  for (const name of ['  ', 'Taken ', 'Datalink BuiltIn Test', 'a'.repeat(129)]) assert.ok(check({ name }));
  for (const priority of [0, -1, 1.1, 61, 10001]) assert.ok(check({ priority }));
  assert.equal(check({ priority: 10000 }), '');
});

test('real adapter requests complete groups and keeps sample parameters out of R2 writes', async () => {
  const group = { id: 1, bizId: 2, name: 'Group', priority: 1, settings: {}, version: 2, editable: true };
  const row = readRule({ id: 1, assign_group_id: group.id, bk_biz_id: group.bizId, is_enabled: true });
  const rule = { ...writeRule(row), assign_group_id: group.id, bk_biz_id: group.bizId };
  const requests = [];
  let response = { data: [rule], result: true };
  let settings;
  function record(method, result) {
    return async (data, options) => {
      requests.push({ method, data, options });
      return result();
    };
  }
  const { realSource } = load('services/real', {
    'monitor-api/modules/assign': {
      matchDebugV2: record('debug', () => []),
      batchUpdateV2: record('save', () => ({ rules: [rule.id] })),
    },
    'monitor-api/modules/iam': {
      checkAllowedByActionIds: record('permissions', () => [{ action_id: 'view_rule_v2', is_allowed: true }]),
    },
    'monitor-api/modules/model': {
      listAssignRule: record('rules', () => response),
      retrieveAssignGroup: async () => ({ id: 1, bk_biz_id: 2, settings }),
      listUsersUser: record('users', () => ({ count: 1, results: [{ username: 'demo_user', display_name: 'Demo' }] })),
    },
  });
  const controller = new AbortController();
  const source = realSource(2, t, controller.signal);
  assert.equal(source.history, undefined);
  assert.deepEqual(await source.permissions(), { view: true, manage: false, teams: false });
  assert.deepEqual(await source.rules([]), []);
  await source.rules([1, 3]);
  await source.rules([1]);
  assert.deepEqual(requests[1].data, { bk_biz_id: 2, assign_group_ids: '[1,3]' });
  assert.deepEqual(requests[2].data, { bk_biz_id: 2, assign_group_id: 1 });
  assert.equal(requests[2].options.needRes, true);
  await assert.rejects(source.group(1), /设置不完整/);
  settings = { public_conditions: true, extra: { preserve_me: 'yes' } };
  const returned = await source.group(1);
  assert.deepEqual(returned.settings, settings);
  assert.notEqual(returned.settings, settings);
  assert.deepEqual(await source.users('d e+m', 20), { count: 1, list: [{ id: 'demo_user', name: 'Demo' }] });
  assert.deepEqual(requests.at(-1).data, {
    bk_biz_id: 2,
    app_code: 'bk-magicbox',
    page: 1,
    page_size: 20,
    fuzzy_lookups: 'd e+m',
  });
  for (response of [
    { data: [rule], _meta: { count: 9999 } },
    { data: [], result: false },
    { data: [rule, rule] },
    { data: [{ ...rule, id: -1 }] },
    { data: [{ ...rule, actions: undefined }] },
    { data: [{ ...rule, assign_group_id: 2 }] },
    { data: [{ ...rule, bk_biz_id: 3 }] },
  ])
    await assert.rejects(source.rules([1]), /不完整/);
  const draft = { group, rules: [row] };
  await source.debug(time);
  await source.debug(time, draft);
  await source.save(writeDraft(draft));
  const preview = { start_time: time[0], end_time: time[1], max_alert_count: 1000 };
  assert.deepEqual(requests.at(-3).data, { ...preview, bk_biz_id: 2 });
  assert.deepEqual(requests.at(-2).data, { ...preview, ...writeDraft(draft) });
  assert.deepEqual(requests.at(-1).data, writeDraft(draft));
  assert.ok(requests.every(req => req.options.signal === controller.signal && !req.options.needBiz));
});

test('condition adapter retains OR boundaries on editing and deleting within an expression', () => {
  const { replaceCondition, removeCondition, validateConditions } = load('utils/rules');
  const a = { field: 'tags.custom', method: 'eq', values: [''], join: '' };
  const b = { ...a, field: 'dynamic_group', values: ['dynamic-1'], join: 'or' };
  const c = { ...a, field: 'ip', values: ['192.0.2.64'], join: 'and' };
  const conditions = [a, b, c];
  assert.equal(validateConditions(conditions, t), '');
  assert.ok(validateConditions([{ ...b, method: 'neq' }], t));
  assert.equal(replaceCondition(conditions, 1, { ...c, join: 'and' })[1].join, 'or');
  assert.equal(removeCondition(conditions, 1)[1].join, 'or');
  assert.equal(removeCondition(conditions, 0)[0].join, '');
  assert.deepEqual(
    conditions.map(item => item.join),
    ['', 'or', 'and']
  );
  assert.deepEqual(replaceCondition([], 0, a), [a]);
});

test('Pinia rejects old space responses, applies permissions and reports read errors', async () => {
  const vue = require(require.resolve('vue', { paths: [root] }));
  const pinia = require(require.resolve('pinia', { paths: [root] }));
  const requests = [];
  let release;
  const deps = {
    vue,
    pinia,
    process: { env: { NODE_ENV: 'production' } },
    '../services/real': {
      realSource(id, _t, signal) {
        requests.push({ id, signal });
        const permissions = () =>
          id === 31
            ? new Promise(resolve => {
                release = resolve;
              })
            : Promise.resolve({ view: id !== 32, manage: true, teams: true });
        return {
          permissions,
          async groups() {
            if (id === 33) throw new Error('offline');
            return [{ id: 1, bizId: id, version: 2, editable: true }];
          },
          rules: async () => [],
          lookups: async () => ({ teams: [], processes: [] }),
          createFields: () => ({
            fields: vue.shallowRef([]),
            valueMap: vue.shallowRef(new Map()),
            fetchAllData: async () => {},
          }),
        };
      },
    },
  };
  const { useGovernanceStore } = load('store/governance', deps, new Map());
  const store = useGovernanceStore(pinia.createPinia());
  const first = store.start(31, t, false);
  await store.start(32, t, false);
  assert.equal(requests[0].signal.aborted, true);
  release({ view: true, manage: true, teams: true });
  await first;
  assert.equal(store.access.view, false);
  assert.equal(store.data.groups.length, 0);
  await store.start(33, t, false);
  assert.equal(store.error, 'offline');
  assert.equal(store.data.groups.length, 0);
  await store.start(34, t, true);
  assert.equal(store.access.view, true);
  assert.equal(store.access.manage, false);
  assert.equal(store.data.groups[0].bizId, 34);
  assert.equal(store.editable(store.data.groups[0]), false);
  assert.deepEqual(
    requests.map(request => request.id),
    [31, 32, 33, 34]
  );
  store.stop();
  assert.equal(requests.at(-1).signal.aborted, true);
  assert.equal(store.source, undefined);
});

test('development entry requests governance APIs and recovers from candidate failures without reloading the catalog', async () => {
  const vue = require(require.resolve('vue', { paths: [root] }));
  const pinia = require(require.resolve('pinia', { paths: [root] }));
  const catalogRequests = [];
  let finishLookups;
  let finishFields;
  let lookupAttempts = 0;
  let fieldAttempts = 0;
  let releaseGroups;
  const { useGovernanceStore } = load(
    'store/governance',
    {
      vue,
      pinia,
      process: { env: { NODE_ENV: 'development' } },
      '@/hooks/use-match-rule-fields': {
        useMatchRuleFields(bizId) {
          assert.equal(bizId, 51);
          return {
            fields: vue.shallowRef([]),
            valueMap: vue.shallowRef(new Map()),
            fetchAllData: () => {
              fieldAttempts++;
              if (fieldAttempts === 1) {
                return new Promise((_, reject) => {
                  finishFields = () => reject(new Error('fields unavailable'));
                });
              }
              return Promise.resolve();
            },
          };
        },
      },
      'monitor-api/modules/iam': {
        async checkAllowedByActionIds(params) {
          catalogRequests.push(['permissions', params.bk_biz_id]);
          return [{ action_id: 'view_rule_v2', is_allowed: true }];
        },
      },
      'monitor-api/modules/model': {
        listAssignGroup(params) {
          catalogRequests.push(['groups', params.bk_biz_id]);
          return new Promise(resolve => {
            releaseGroups = () =>
              resolve([{ id: 1, bk_biz_id: 51, name: 'Group', priority: 1, dispatch_config_version: 2 }]);
          });
        },
        async listAssignRule(params) {
          catalogRequests.push(['rules', params.bk_biz_id, params.assign_group_id]);
          return { result: true, data: [] };
        },
        listActionConfig() {
          lookupAttempts++;
          if (lookupAttempts === 1) {
            return new Promise((_, reject) => {
              finishLookups = () => reject({ data: { message: 'workflows unavailable' } });
            });
          }
          return Promise.resolve([{ id: 1, name: 'Workflow', plugin_type: 'itsm' }]);
        },
      },
    },
    new Map()
  );
  const store = useGovernanceStore(pinia.createPinia());
  const starting = store.start(51, t, false);
  assert.equal(store.loading, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.lookupsLoading, true);
  assert.equal(store.fieldsLoading, true);
  releaseGroups();
  await starting;
  assert.equal(store.loading, false);
  assert.equal(store.access.manage, false);
  assert.equal(store.data.groups[0].name, 'Group');
  assert.deepEqual(catalogRequests, [['permissions', 51], ['groups', 51], ['rules', 51, 1]]);
  assert.equal(store.lookupsLoading, true);
  assert.equal(store.fieldsLoading, true);

  finishLookups();
  finishFields();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.error, '');
  assert.equal(store.lookupError, 'workflows unavailable');
  assert.equal(store.fieldError, 'fields unavailable');
  assert.equal(store.lookupsLoading, false);
  assert.equal(store.fieldsLoading, false);
  const retries = [store.loadLookups(), store.loadFields()];
  assert.equal(store.lookupsLoading, true);
  assert.equal(store.fieldsLoading, true);
  await Promise.all(retries);
  assert.equal(store.lookupError, '');
  assert.equal(store.fieldError, '');
  assert.equal(store.processes.get(1), 'Workflow');
  assert.equal(catalogRequests.length, 3);
  store.stop();
});

test('governance host routes require IAM permissions in every environment', () => {
  for (const env of ['production', 'development', 'test']) {
    const routes = load(
      '../../../monitor-pc/router/manager/alarm-governance',
      {
        process: { env: { NODE_ENV: env } },
      },
      new Map()
    ).default;
    assert.deepEqual(
      routes.map(route => route.meta.authority?.page),
      ['view_rule_v2', 'manage_rule_v2', 'manage_rule_v2']
    );
  }
});

// Vue2 主站的加载周期与 trace 的页面周期不同。分别控制 HTML 请求和后续异步 mount 的完成顺序。
function createHost(loadApp) {
  const fileName = path.resolve(__dirname, '../src/monitor-pc/pages/alarm-governance/alarm-governance.tsx');
  const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      experimentalDecorators: true,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'h',
    },
    reportDiagnostics: true,
  });
  assert.equal(diagnostics.length, 0);
  const calls = { loaded: [], mounted: [], unmounted: [], unloaded: [], committed: [] };
  const dependencies = {
    'vue-property-decorator': {
      Component: Object.assign(component => component, { registerHooks() {} }),
      Ref: () => () => {},
    },
    'vue-tsx-support': { Component: class {} },
    '@blueking/bk-weweb': {
      loadApp(options) {
        calls.loaded.push(options);
        return loadApp(options);
      },
      mount: (id, container, ready) => calls.mounted.push({ id, container, ready }),
      unmount: id => calls.unmounted.push(id),
      unload: url => calls.unloaded.push(url),
    },
    '@/components/ai-whale/ai-whale-bridge': { getAiWhaleHandle: () => ({}) },
    '@/store/modules/ai-whale': { enableAiAssistant: false },
    './alarm-governance.scss': {},
  };
  const output = {};
  new Function('require', 'exports', 'location', 'process', outputText)(
    id => dependencies[id],
    output,
    { hash: '#/trace/alarm-governance' },
    { env: { NODE_ENV: 'development', devHost: 'localhost' } }
  );
  const page = new output.default();
  page.$nextTick = () => Promise.resolve();
  page.container = { shadowRoot: {} };
  page.$store = { getters: { bizId: 7 }, commit: (...args) => calls.committed.push(args) };
  return { calls, page };
}

test('leaving the host while loading releases the cache and cannot mount the stale application', async () => {
  let release;
  const { calls, page } = createHost(
    () =>
      new Promise(resolve => {
        release = resolve;
      })
  );
  const loading = page.load();
  await Promise.resolve();
  const [request] = calls.loaded;
  assert.equal(request.url, 'http://localhost:7002/?bizId=7#/trace/alarm-governance');
  page.beforeDestroy();
  release();
  await loading;
  let cleaned = 0;
  request.data.setUnmountCallback(() => cleaned++);
  assert.equal(cleaned, 1);
  assert.deepEqual(calls.unmounted, [request.id]);
  assert.deepEqual(calls.unloaded, [request.url]);
  assert.equal(calls.mounted.length, 0);
  assert.equal(calls.committed.length, 0);
});

test('host retry installs fresh guards and a late mount tears down only its own sandbox', async () => {
  let attempts = 0;
  const { calls, page } = createHost(async () => {
    if (!attempts++) throw new Error('unavailable');
  });
  await page.load();
  assert.equal(page.failed, true);
  const [failed] = calls.loaded;
  assert.deepEqual(calls.unloaded, [failed.url]);
  await Promise.all([page.load(), page.load()]);
  const [, current] = calls.loaded;
  assert.equal(page.failed, false);
  assert.equal(calls.loaded.length, 2);
  assert.notEqual(failed.id, current.id);
  assert.equal(calls.mounted.length, 1);
  assert.equal(calls.mounted[0].container, page.container.shadowRoot);
  const guards = [];
  current.data.registerBeforeLeave(async (space = false) => {
    guards.push(space);
    return false;
  });
  failed.data.registerBeforeLeave(async () => true);
  let next;
  await page.beforeRouteLeave({}, {}, value => {
    next = value;
  });
  assert.equal(next, false);
  assert.equal(await page.beforeSpaceChange(), false);
  assert.deepEqual(guards, [false, true]);
  let cleaned = 0;
  current.data.setUnmountCallback(() => cleaned++);
  page.beforeDestroy();
  page.beforeDestroy();
  let stopped = 0;
  calls.mounted[0].ready({ unmount: () => stopped++ });
  assert.equal(stopped, 1);
  assert.equal(cleaned, 1);
  assert.deepEqual(calls.unmounted, [failed.id, current.id]);
  assert.deepEqual(calls.unloaded, [failed.url, current.url]);
});
