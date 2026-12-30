// 客户端侧等价适配区：本文件是 UM 单入口（window.__ModuleLoader__.load 的 factory 只吃 require），
// 无法 import lib/host，故宿主作用域成员访问统一收进文件内的 createClientHost——
// 它是 lib/host/port.js 在客户端侧的等价适配：八个方法是本文件访问宿主 API 的唯一通道，
// 宿主 API 变更只改这一个函数。本文件禁止 import lib/host 与宿主包。
window.__ModuleLoader__.load({
  id: "dsh-extra-plan",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");

    // 技术 ID 与 ConfigForms namespace 保持兼容；bundle slot key 是包名，不能当作 namespace。
    const NS = "dsh-extra-plan-settings";
    const BUNDLE_NAME = "dsh-extra-plan";

    const zh = {
      cardTitle: "按需规划模式全局管理",
      cardDescription: "统一管理按需规划模式的配置、预设核对与界面加载",
      proSection: "子代理相关",
      generalSection: "通用设置",
      plannerModel: "规划者 | 使用模型",
      plannerReasoningEffort: "推理等级",
      modelDefault: "默认（跟随主会话）",
      effortDefault: "默认（跟随主会话）",
      modelCatalogUnavailable: "模型目录暂不可用",
      crossProviderPlannerModel: "跨提供方",
      plannerPromptSuffix: "规划者 | 额外引导",
      exploreBudget: "规划者 | 探查额度",
      modelProbeTimeoutSeconds: "超时时长",
      otherAgentModel: "其他子代理 | 使用模型",
      otherAgentReasoningEffort: "推理等级",
      reviewerUsesPlannerModel: "验收者 | 使用规划者模型/推理等级",
      anchoredBootstrap: "首轮引导开关",
      creativeMode: "创造模式开关",
      runcodeCatchGate: "run_code 容错检查",
      toolPresentationMode: "工具执行器",
      toolPresentationModeNative: "默认",
      toolPresentationModePtc: "PTC模式",
      save: "保存",
      saving: "保存中…",
      saved: "已保存",
      savedPartial: "保存失败",
      loading: "加载中…",
      unavailable: "该配置命名空间当前未由宿主提供，暂时无法编辑",
      readOnly: "本部署的设置为只读",
      trueValue: "开启",
      falseValue: "关闭"
    };

    const en = {
      cardTitle: "Extra Plan Global Manager",
      cardDescription: "Manage configuration, preset checks, and UI loading for Extra Plan",
      proSection: "Sub-agents",
      generalSection: "General Settings",
      plannerModel: "Planner | Model",
      plannerReasoningEffort: "Reasoning Effort",
      modelDefault: "Default (follow main session)",
      effortDefault: "Default (follow main session)",
      modelCatalogUnavailable: "Model catalog unavailable",
      crossProviderPlannerModel: "Cross-Provider Planner Model",
      plannerPromptSuffix: "Planner | Extra Prompt Suffix",
      exploreBudget: "Planner | Explore Budget",
      modelProbeTimeoutSeconds: "Timeout (seconds)",
      otherAgentModel: "Other Agents | Model",
      otherAgentReasoningEffort: "Reasoning Effort",
      reviewerUsesPlannerModel: "Reviewer | Use Planner Model + Effort",
      anchoredBootstrap: "Anchored Bootstrap",
      creativeMode: "Creative Mode",
      runcodeCatchGate: "RunCode Catch Guard",
      toolPresentationMode: "Tool Executor",
      toolPresentationModeNative: "Native",
      toolPresentationModePtc: "Pure PTC",
      save: "Save",
      saving: "Saving…",
      saved: "Saved",
      savedPartial: "Save failed",
      loading: "Loading…",
      unavailable: "The Host does not serve this settings namespace right now",
      readOnly: "This deployment stores settings read-only",
      trueValue: "True",
      falseValue: "False"
    };

    // 字段元数据由生成链维护，两个 Tab 共用同一 ConfigForms namespace。
    // BEGIN GENERATED SETTINGS FIELDS
    const EXTRA_FIELDS = Object.freeze([
      {"key":"anchoredBootstrap","control":"select","options":[true,false],"locale":"anchoredBootstrap","section":"general","hint":"首轮极简工具 + 提示词 ｜ 新会话/新子代理生效"},
      {"key":"creativeMode","control":"select","options":[true,false],"locale":"creativeMode","section":"general","hint":"是否开启dsh官方创造模式 ｜ 立即生效"},
      {"key":"runcodeCatchGate","control":"select","options":[true,false],"locale":"runcodeCatchGate","section":"general","hint":"PTC模式下，增加每个工具调用需要try catch的闸门。通过限制+建议的模式保障仅单个调用报错 ｜ 立即生效"},
      {"key":"crossProviderPlannerModel","control":"select","options":[true,false],"locale":"crossProviderPlannerModel","section":"pro","hint":"允许跨提供方选择模型。开启时将以 其他提供方 - 主会话提供方 - deepseek官方 的顺序，获取可用模型。关闭时仅从主会话提供方获取。默认关闭 ｜ 新会话/新子代理生效"},
      {"key":"plannerModel","control":"model-select","locale":"plannerModel","section":"pro","hint":"规划者默认使用模型。未匹配/置空时：使用主会话模型 ｜ 新会话/新子代理生效"},
      {"key":"plannerPromptSuffix","control":"textarea","locale":"plannerPromptSuffix","section":"pro","hint":"在主会话发送给规划者的任务结尾，拼接上的内容。可能能增加规划者的智商（未验证）。可置空 ｜ 立即生效"},
      {"key":"exploreBudget","control":"number","locale":"exploreBudget","section":"pro","min":1,"step":1,"hint":"允许规划者调用工具的次数，避免后台无限制调用。同时限制一次runcode内可调用的工具上限数 ｜ 立即生效"},
      {"key":"modelProbeTimeoutSeconds","control":"number","locale":"modelProbeTimeoutSeconds","section":"pro","min":1,"max":30,"step":1,"hint":"子代理选路时，等待供应商列表、模型目录和候选验证的最长时间（秒）｜立即生效"},
      {"key":"otherAgentModel","control":"model-select","locale":"otherAgentModel","section":"pro","hint":"其他子代理默认使用模型。未匹配/置空时：使用主会话模型 ｜ 新会话/新子代理生效"},
      {"key":"plannerReasoningEffort","control":"reasoning-effort","locale":"plannerReasoningEffort","section":"pro"},
      {"key":"otherAgentReasoningEffort","control":"reasoning-effort","locale":"otherAgentReasoningEffort","section":"pro"},
      {"key":"reviewerUsesPlannerModel","control":"select","options":[true,false],"locale":"reviewerUsesPlannerModel","section":"pro","hint":"验收者模型与推理等级都改用规划者设置。默认关闭 ｜ 新会话/新子代理生效"},
    ]);

    const HOST_ROW_FIELDS = Object.freeze([
      {"key":"toolPresentationMode","control":"select","options":["native","ptc"],"optionLocale":{"native":"toolPresentationModeNative","ptc":"toolPresentationModePtc"},"locale":"toolPresentationMode","section":"general","hint":"工具执行器切换（默认/PTC模式）｜ 重启生效"},
    ]);
    const ALL_FIELDS = Object.freeze(EXTRA_FIELDS.concat(HOST_ROW_FIELDS));
    // END GENERATED SETTINGS FIELDS

    const SETTINGS_TABS = [
      { key: "general", label: "generalSection", fields: [
        ...ALL_FIELDS.filter((field) => field.section === "general" && field.key !== "runcodeCatchGate"),
        ...ALL_FIELDS.filter((field) => field.key === "runcodeCatchGate")
      ] },
      { key: "pro", label: "proSection", fields: EXTRA_FIELDS.filter((field) => field.section === "pro") }
    ];

    // 模型与力度成对渲染在同一行；未列出的字段仍按单字段渲染。
    const FIELD_ROWS = Object.freeze([
      Object.freeze({ key: "planner", fields: Object.freeze(["plannerModel", "plannerReasoningEffort"]) }),
      Object.freeze({ key: "otherAgent", fields: Object.freeze(["otherAgentModel", "otherAgentReasoningEffort"]) })
    ]);

    function pairedFieldKey(key) {
      for (const row of FIELD_ROWS) {
        if (row.fields.includes(key)) return row.fields.find((other) => other !== key);
      }
      return undefined;
    }

    const css =
      '.esp-wrap{display:flex;flex-direction:column;gap:20px;max-width:760px;color:var(--dsw-alias-label-primary)}' +
      '.esp-section{border:.5px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-layer-3);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:0}' +
      '.esp-tabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l2)}' +
      '.esp-tab{background:none;border:none;border-bottom:2px solid transparent;padding:6px 10px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer}' +
      '.esp-tab[aria-selected=true]{border-bottom-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-label-primary);font-weight:600}' +
      '.esp-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}' +
      '.esp-tab:disabled{cursor:default}' +
      '.esp-tabPanel{display:flex;flex-direction:column;gap:12px;min-width:0}' +
      '.esp-field{display:flex;flex-direction:column;gap:6px;padding:12px 0}' +
      '.esp-fieldHead{display:flex;align-items:center;gap:8px}' +
      '.esp-label{font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}' +
      '.esp-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:16px;align-items:start;min-width:0}' +
      '.esp-row > .esp-field{min-width:0}' +
      '.esp-field + .esp-field,.esp-field + .esp-row,.esp-row + .esp-field,.esp-row + .esp-row{border-top:.5px solid var(--dsw-alias-border-l2)}' +
      '.esp-row > .esp-field + .esp-field{border-top:0}' +
      '.esp-input,.esp-select{height:34px;border:.5px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font:inherit;font-size:13px;width:100%;box-sizing:border-box}' +
      '.esp-textarea{border:.5px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);border-radius:8px;padding:8px 12px;font:inherit;font-size:13px;width:100%;box-sizing:border-box;resize:vertical;min-height:80px}' +
      '.esp-input:focus-visible,.esp-textarea:focus-visible{border-color:transparent;outline:2px solid var(--dsw-alias-brand-primary,Highlight);outline-offset:-2px}' +
      '.esp-select:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}' +
      '.esp-model{position:relative;min-width:0}' +
      '.esp-modelField{position:relative}' +
      '.esp-modelInput{padding-right:34px}' +
      '.esp-modelToggle{position:absolute;inset-inline-end:0;top:0;height:34px;width:32px;border:0;background:transparent;color:inherit;cursor:pointer}' +
      '.esp-modelToggle:disabled{cursor:default;opacity:.55}' +
      '.esp-modelPopup{position:absolute;inset-inline:0;top:100%;z-index:2;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;background:var(--dsw-alias-bg-layer-3);padding:4px}' +
      '.esp-modelList{margin:0;padding:0;list-style:none;overflow:auto;max-height:240px}' +
      '.esp-modelOption{padding:6px 8px;border-radius:4px;cursor:pointer;font-size:13px;overflow-wrap:anywhere}' +
      '.esp-modelOption:hover,.esp-modelOption[data-active=true]{background:color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)}' +
      '.esp-modelOption[aria-selected=true]{font-weight:600}' +
      '.esp-modelStatus{padding:4px 8px}' +
      '.esp-cardFooter{border-top:.5px solid var(--dsw-alias-border-l2);padding:12px 0 4px;display:flex;align-items:center;gap:8px}' +
      '.esp-actions{display:flex;justify-content:flex-end;gap:8px;margin-left:auto}' +
      '.esp-btn{appearance:none;font:inherit;cursor:pointer;border:.5px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:5px 12px;font-size:13px;white-space:nowrap}' +
      '.esp-btnPrimary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}' +
      '.esp-btn:disabled{opacity:.5;cursor:default}' +
      '.esp-ok{color:var(--dsw-alias-brand-primary);font-size:12px;margin:0}' +
      '.esp-err{color:var(--dsw-alias-label-error);font-size:12px;margin:0}' +
      '.esp-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5;margin:0}' +
      '.esp-rowHint{grid-column:1/-1}' +
      '.esp-empty{color:var(--dsw-alias-label-tertiary);font-size:13px;margin:0}' +
      '.esp-panelTitle{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary);line-height:1.5;margin:0}' +
      '.esp-panelHint{font-size:13px;color:var(--dsw-alias-label-tertiary);line-height:1.5;margin:0}' +
      '@media(max-width:640px){.esp-row{grid-template-columns:minmax(0,1fr)}.esp-row > .esp-field + .esp-field{border-top:.5px solid var(--dsw-alias-border-l2)}}';

    // 客户端侧等价适配区（UM 单入口不能 import lib/host）：宿主作用域成员只在本函数内读取，
    // 返回冻结对象，八个方法全部同步、函数体内不做任何异步等待。
    function createClientHost(ctx) {
      return Object.freeze({
        onDispose: function (execute, label) { return ctx.effect(execute, label); },
        translate: function (namespace) { return ctx.locale.bind(namespace); },
        registerDictionary: function (namespace, dictionaries) { return ctx.locale.register(namespace, dictionaries); },
        formOf: function (namespace) { return ctx.configForms.get(namespace); },
        whileServedForms: function (namespaces, run) { return ctx.configForms.whileServed(namespaces, run); },
        slotInject: function (name, register) { return ctx.slots.inject(name, register); },
        slotRegister: function (spec, component) { return ctx.slots.register(spec, component); },
        remoteModels: function () { return ctx.get?.("remote:models"); },
      });
    }

    function apply(ctx) {
      const host = createClientHost(ctx);
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-extra-plan-settings";
      tag.textContent = css;
      document.head.appendChild(tag);
      host.onDispose(() => () => tag.remove(), "dsh-extra-plan-settings: css");
      const el = React.createElement;
      const t = host.translate(NS);
      const sharedForm = host.formOf(NS);


      host.onDispose(() => host.registerDictionary(NS, { zh, en }), "dsh-extra-plan-settings: dictionaries");

      function useSharedConfigForm() {
        const [snapshot, setSnapshot] = React.useState(function () { return sharedForm.getSnapshot(); });
        React.useEffect(function () {
          const update = function () { setSnapshot(sharedForm.getSnapshot()); };
          update();
          return sharedForm.subscribe(update);
        }, []);
        return {
          state: snapshot,
          read: function () { setSnapshot(sharedForm.getSnapshot()); },
          mutate: function (ops, revision) { return sharedForm.mutate(ops, revision); }
        };
      }

      function optionLabel(field, option) {
        const localeKey = field.optionLocale && field.optionLocale[String(option)];
        if (localeKey) return t(localeKey);
        if (typeof option === "boolean") return option ? t("trueValue") : t("falseValue");
        return String(option);
      }

      function optionValue(field, raw) {
        if (!Array.isArray(field.options)) return raw;
        for (const option of field.options) if (String(option) === raw) return option;
        return raw;
      }

      async function loadModelCatalog() {
        const models = host.remoteModels();
        if (typeof models?.catalog !== "function") throw new Error("Model catalog unavailable");
        const response = await models.catalog();
        if (response?.ok !== true) throw new Error("Model catalog unavailable");
        const catalog = response.value;
        if (!Array.isArray(catalog?.groups)) throw new Error("Invalid model catalog");
        const ids = new Set();
        const reasoningByModel = new Map();
        for (const group of catalog.groups) {
          if (!Array.isArray(group?.models)) continue;
          for (const model of group.models) {
            if (typeof model?.id !== "string" || model.id.trim() === "") continue;
            ids.add(model.id);
            let efforts = reasoningByModel.get(model.id);
            if (efforts === undefined) {
              efforts = [];
              reasoningByModel.set(model.id, efforts);
            }
            const source = Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : [];
            for (const effort of source) {
              if (typeof effort?.id !== "string" || effort.id.trim() === "") continue;
              if (efforts.some((existing) => existing.id === effort.id)) continue;
              efforts.push({ id: effort.id, name: typeof effort.name === "string" && effort.name !== "" ? effort.name : effort.id });
            }
          }
        }
        if (ids.size === 0 && catalog.failures?.length > 0) throw new Error("Model catalog unavailable");
        return {
          ids: [...ids].sort(),
          defaultModel: typeof catalog.default?.model === "string" ? catalog.default.model : "",
          reasoningByModel
        };
      }

      // 力度选项来自配对模型（空串回落到宿主目录默认模型）的 reasoning.efforts；多提供方同名模型已在目录读取时取并集。
      function ReasoningEffortSelect({ field, value, model, disabled, onChange, originalValue, pendingModelEdits }) {
        async function loadOptions() {
          const found = await loadModelCatalog();
          const paired = typeof model === "string" ? model.trim() : "";
          const fallback = typeof found.defaultModel === "string" ? found.defaultModel.trim() : "";
          const target = paired === "" ? fallback : paired;
          const efforts = found.reasoningByModel instanceof Map ? (found.reasoningByModel.get(target) ?? []) : [];
          return [{ id: "", label: t("effortDefault") }, ...efforts.map(function (effort) { return { id: effort.id, label: effort.id }; })];
        }
        return el(CatalogPicker, {
          field: field, value: value, disabled: disabled, onChange: onChange,
          originalValue: originalValue, pendingModelEdits: pendingModelEdits,
          placeholderKey: "effortDefault", loadOptions: loadOptions, keyboardSelect: true
        });
      }

      function CatalogPicker({ field, value, disabled, onChange, originalValue, pendingModelEdits, placeholderKey, loadOptions, keyboardSelect }) {
        return el(PickerCombobox, {
          field: field, value: value, disabled: disabled, onChange: onChange,
          originalValue: originalValue, pendingModelEdits: pendingModelEdits,
          options: [{ id: "", label: t(placeholderKey) }], placeholder: t(placeholderKey), onExpand: loadOptions, keyboardSelect: keyboardSelect
        });
      }

      // 两种 picker 共用 onChange(next, cancelled, confirmedFrom, confirmedEffort)：键入仅传值，撤销传原值和 true；确认时第 3 位是模型比较基线，第 4 位标记档位确认。
      function PickerCombobox({ field, value, disabled, onChange, originalValue, pendingModelEdits: pendingPickerCancels, options, placeholder, onExpand, keyboardSelect }) {
        const [menu, setMenu] = React.useState(null);
        const [filter, setFilter] = React.useState(false);
        const [active, setActive] = React.useState(-1);
        const request = React.useRef(0);
        const opened = React.useRef(false);
        const editing = React.useRef(false);
        const editBase = React.useRef("");
        const keyboardTarget = React.useRef(null);
        const boundary = React.useRef(null);
        const input = React.useRef(null);
        const list = React.useRef(null);
        const open = menu !== null && !disabled;
        const text = value === undefined || value === null ? "" : String(value);
        const items = Array.isArray(menu?.options) ? menu.options : (Array.isArray(options) ? options : []);
        const displayText = text;
        const visibleOptions = items.filter((option) => option.id === "" || option.id.toLowerCase().includes(filter ? text.trim().toLowerCase() : ""));
        const listId = NS + "-list-" + field.key;
        const labelId = NS + "-label-" + field.key;

        React.useEffect(function () {
          return function () {
            request.current += 1;
            pendingPickerCancels.delete(field.key);
          };
        }, [pendingPickerCancels, field.key]);
        React.useEffect(function () {
          if (open && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
        }, [open, active]);
        React.useEffect(function () { if (disabled && menu !== null) close(); }, [disabled, menu]);
        React.useEffect(function () {
          function onOutsideMouseDown(event) {
            if (disabled || !editing.current || !input.current || document.activeElement !== input.current || event.button !== 0) return;
            if (boundary.current?.contains(event.target)) return;
            finishEdit(true);
          }
          // A click on non-focusable content may not deliver blur.
          document.addEventListener("mousedown", onOutsideMouseDown, true);
          return function () { document.removeEventListener("mousedown", onOutsideMouseDown, true); };
        }, [disabled, originalValue, onChange, pendingPickerCancels, field.key]);

        function close() {
          keyboardTarget.current = null;
          if (!opened.current) return;
          opened.current = false;
          request.current += 1;
          setMenu(null);
        }

        async function expand(filterOnOpen, initialActive = -1) {
          if (disabled || opened.current) return;
          opened.current = true;
          const sequence = ++request.current;
          setFilter(filterOnOpen);
          setActive(initialActive);
          const baseOptions = Array.isArray(options) ? options : [];
          if (typeof onExpand === "function") {
            setMenu({ status: "loading", options: baseOptions });
            try {
              const found = await onExpand();
              if (sequence === request.current) setMenu({ status: "ready", options: Array.isArray(found) ? found : baseOptions });
            } catch {
              if (sequence === request.current) setMenu({ status: "unavailable", options: baseOptions });
            }
            return;
          }
          setMenu({ status: "ready" });
        }

        function clearManualEdit() {
          editing.current = false;
          pendingPickerCancels.delete(field.key);
        }

        function finishEdit(restore, blurInput = true) {
          const confirmedFrom = editing.current && field.control === "model-select" ? editBase.current : undefined;
          const confirmedEffort = editing.current && field.control === "reasoning-effort";
          clearManualEdit();
          if (restore) onChange(originalValue, true);
          else if (confirmedFrom !== undefined || confirmedEffort) onChange(text, false, confirmedFrom, confirmedEffort);
          close();
          if (blurInput) input.current?.blur();
        }

        function select(next) {
          if (disabled) return;
          const confirmedFrom = field.control === "model-select" ? (editing.current ? editBase.current : text) : undefined;
          clearManualEdit();
          onChange(next, false, confirmedFrom, field.control === "reasoning-effort");
          close();
          input.current?.focus();
        }

        function activateOption(index) {
          setActive(index);
          if (keyboardSelect) keyboardTarget.current = visibleOptions[index]?.id ?? null;
        }

        function onInputKeyDown(event) {
          if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return;
          if (event.key === "Tab") {
            // Confirm first, but leave forward and backward focus navigation to the browser.
            finishEdit(false, false);
            return;
          }
          if (event.key === "Enter" || (event.key === "Escape" && editing.current)) {
            event.preventDefault();
            event.stopPropagation();
            const target = keyboardTarget.current;
            if (event.key === "Enter" && keyboardSelect && open && target !== null && visibleOptions[active]?.id === target) return select(target);
            finishEdit(event.key === "Escape");
            return;
          }
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            event.stopPropagation();
            if (keyboardSelect) keyboardTarget.current = options?.[0]?.id ?? null;
            return expand(false, 0);
          }
          if (!open) return;
          switch (event.key) {
            case "ArrowDown": activateOption(Math.min(active + 1, visibleOptions.length - 1)); break;
            case "ArrowUp": activateOption(active <= 0 ? visibleOptions.length - 1 : active - 1); break;
            case "Escape": close(); break;
            default: return;
          }
          event.preventDefault();
          event.stopPropagation();
        }

        return el("div", { ref: boundary, className: "esp-model", onBlur: function (event) {
          if (event.currentTarget.contains(event.relatedTarget)) return;
          finishEdit(editing.current, false);
        } },
          el("div", { className: "esp-modelField" },
            el("input", {
              ref: input, type: "text", role: "combobox", className: "esp-input esp-modelInput", disabled: disabled,
              value: displayText, placeholder: placeholder, autoComplete: "off",
              "aria-labelledby": labelId, "aria-autocomplete": "list", "aria-expanded": open,
              "aria-controls": open ? listId : undefined,
              "aria-activedescendant": open && active >= 0 && active < visibleOptions.length ? listId + "-" + active : undefined,
              onChange: function (event) {
                if (disabled) return;
                if (!editing.current) editBase.current = text;
                editing.current = true;
                keyboardTarget.current = null;
                pendingPickerCancels.set(field.key, function () { finishEdit(true); });
                onChange(event.target.value);
                if (!open) return expand(true);
                setFilter(true);
                setActive(-1);
              },
              onClick: function () { return expand(false); },
              onKeyDown: onInputKeyDown
            }),
            el("button", {
              type: "button", className: "esp-modelToggle", tabIndex: -1, disabled: disabled,
              "aria-labelledby": labelId, "aria-haspopup": "listbox", "aria-expanded": open,
              "aria-controls": open ? listId : undefined,
              onMouseDown: function (event) { event.preventDefault(); },
              onClick: function () { input.current?.focus(); return opened.current ? close() : expand(false); }
            }, "▾")
          ),
          open ? el("div", { className: "esp-modelPopup" },
            el("ul", { ref: list, id: listId, className: "esp-modelList", role: "listbox", "aria-labelledby": labelId },
              visibleOptions.map(function (option, index) {
                return el("li", { key: option.id, id: listId + "-" + index, role: "option", className: "esp-modelOption",
                  "aria-selected": text === option.id, "data-active": index === active,
                  onMouseDown: function (event) { event.preventDefault(); }, onClick: function () { select(option.id); }
                }, option.label);
              })
            ),
            typeof onExpand === "function" && menu.status !== "ready" ? el("p", { className: "esp-hint esp-modelStatus", role: "status" }, t(menu.status === "loading" ? "loading" : "modelCatalogUnavailable")) : null
          ) : null
        );
      }

      // 使用模型仅保留模型专属的目录读取与文案，交互全部委托给共享外壳。
      function ModelSelect({ field, value, disabled, onChange, originalValue, pendingModelEdits }) {
        async function loadOptions() {
          const found = await loadModelCatalog();
          return [{ id: "", label: t("modelDefault") }, ...found.ids.map(function (id) { return { id: id, label: id }; })];
        }
        return el(CatalogPicker, {
          field: field, value: value, disabled: disabled, onChange: onChange,
          originalValue: originalValue, pendingModelEdits: pendingModelEdits,
          placeholderKey: "modelDefault", loadOptions: loadOptions
        });
      }

      function renderControl(field, value, disabled, onChange, modelProps, effortProps) {
        if (field.control === "model-select") return el(ModelSelect, { field, value, disabled, onChange, ...modelProps });
        if (field.control === "reasoning-effort") return el(ReasoningEffortSelect, { field, value, disabled, onChange, ...effortProps });
        if (field.control === "textarea") return el("textarea", {
          className: "esp-textarea", disabled: disabled,
          value: value === undefined || value === null ? "" : String(value),
          onChange: function (e) { onChange(e.target.value); }
        });
        if (field.control === "number") return el("input", {
          className: "esp-input", type: "number", disabled: disabled,
          min: field.min === undefined ? undefined : String(field.min),
          max: field.max === undefined ? undefined : String(field.max),
          step: field.step === undefined ? undefined : String(field.step),
          value: value === undefined || value === null ? "" : String(value),
          onChange: function (e) { onChange(e.target.value); }
        });
        if (field.control === "select") return el("select", {
          className: "esp-select", disabled: disabled,
          value: value === undefined || value === null ? "" : String(value),
          onChange: function (e) { onChange(optionValue(field, e.target.value)); }
        }, field.options.map(function (option) {
          return el("option", { key: String(option), value: String(option) }, optionLabel(field, option));
        }));
        return el("input", {
          className: "esp-input", type: "text", disabled: disabled,
          value: value === undefined || value === null ? "" : String(value),
          onChange: function (e) { onChange(e.target.value); }
        });
      }

      function ExtraPlanForm({ configForm }) {
        const [active, setActive] = React.useState(0);
        const [saving, setSaving] = React.useState(false);
        const writePending = React.useRef(false);
        const tabs = React.useRef([]);
        const tab = SETTINGS_TABS[active];

        function selectTab(index) {
          if (index === active || saving || writePending.current) return;
          configForm.read();
          setActive(index);
        }

        function onTabKeyDown(event, index) {
          const last = SETTINGS_TABS.length - 1;
          let next;
          if (event.key === "Home") next = 0;
          else if (event.key === "End") next = last;
          else if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
          else if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
          else return;
          event.preventDefault();
          selectTab(next);
          tabs.current[next]?.focus();
        }

        async function mutatePage(ops, revision) {
          if (writePending.current) return;
          writePending.current = true;
          setSaving(true);
          try { return await configForm.mutate(ops, revision); }
          finally { writePending.current = false; setSaving(false); }
        }

        return el(React.Fragment, null,
          el("div", { className: "esp-tabs", role: "tablist", "aria-label": t("cardTitle") },
            SETTINGS_TABS.map((item, index) => el("button", {
              key: item.key, id: NS + "-tab-" + item.key, type: "button", role: "tab", className: "esp-tab",
              "aria-selected": index === active, "aria-controls": index === active ? NS + "-panel-" + item.key : undefined,
              tabIndex: index === active ? 0 : -1, disabled: saving,
              ref: (node) => { tabs.current[index] = node; },
              onClick: () => selectTab(index), onKeyDown: (event) => onTabKeyDown(event, index)
            }, t(item.label)))
          ),
          el("div", { className: "esp-tabPanel", id: NS + "-panel-" + tab.key, role: "tabpanel", "aria-labelledby": NS + "-tab-" + tab.key },
            el(SettingsTabForm, { key: tab.key, fields: tab.fields, snapshot: configForm.state, saving, mutatePage })
          )
        );
      }

      function SettingsTabForm({ fields, snapshot, saving, mutatePage }) {
        const { value, writable, revision, status } = snapshot;
        const [draft, setDraft] = React.useState(null);
        const [message, setMessage] = React.useState({ kind: "", text: "" });
        const [modelRestoreValues, setModelRestoreValues] = React.useState(null);
        const latestDraft = React.useRef(null);
        const cancelledDraftKeys = React.useRef(new Set()).current;
        const effortResetOrigins = React.useRef(new Map()).current;
        const pendingPickerCancels = React.useRef(new Map()).current;
        const mounted = React.useRef(false);

        function updateDraft(next) {
          latestDraft.current = next;
          setDraft(next);
        }

        React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

        React.useEffect(function () {
          if (modelRestoreValues !== null || status !== "ready" || value == null) return;
          setModelRestoreValues({ plannerModel: value.plannerModel ?? "", otherAgentModel: value.otherAgentModel ?? "", plannerReasoningEffort: value.plannerReasoningEffort ?? "", otherAgentReasoningEffort: value.otherAgentReasoningEffort ?? "" });
        }, [modelRestoreValues, status, value]);

        React.useEffect(function () {
          cancelledDraftKeys.clear();
          effortResetOrigins.clear();
          const next = {};
          for (const field of fields) next[field.key] = value?.[field.key] ?? "";
          updateDraft(next);
        }, [fields, value]);

        if (status === "loading" || draft === null || (status === "ready" && modelRestoreValues === null)) return el("div", { className: "esp-section" }, el("p", { className: "esp-empty" }, t("loading")));
        if (status === "unavailable") return el("div", { className: "esp-section" }, el("p", { className: "esp-empty" }, t("unavailable")));

        function changeField(field, next, cancelled, confirmedFrom, confirmedEffort) {
          const { key, control } = field;
          if (cancelled && control === "reasoning-effort") next = effortResetOrigins.has(key) ? "" : modelRestoreValues[key] ?? "";
          if (confirmedEffort && effortResetOrigins.has(key)) effortResetOrigins.set(key, "explicit");
          if (cancelled && !effortResetOrigins.has(key)) cancelledDraftKeys.add(key);
          else cancelledDraftKeys.delete(key);
          const updated = { ...latestDraft.current, [key]: next };
          const effort = control === "model-select" ? pairedFieldKey(key) : undefined;
          if (effort !== undefined && cancelled && effortResetOrigins.get(effort) === "automatic") {
            updated[effort] = modelRestoreValues[effort] ?? "";
            effortResetOrigins.delete(effort);
            cancelledDraftKeys.add(effort);
          } else if (effort !== undefined && !cancelled && confirmedFrom !== undefined && next !== confirmedFrom) {
            updated[effort] = "";
            effortResetOrigins.set(effort, "automatic");
            cancelledDraftKeys.delete(effort);
          }
          updateDraft(updated);
        }

        function fieldValue(field, sourceDraft) {
          const raw = sourceDraft[field.key];
          if (field.control === "number") {
            const number = Number(raw);
            return Number.isFinite(number) ? number : raw;
          }
          return raw;
        }

        async function savePage() {
          if (!mounted.current || saving || !writable || status !== "ready") return;
          // Save may be activated before blur's React update has rendered.
          for (const cancel of [...pendingPickerCancels.values()]) cancel();
          const submission = latestDraft.current;
          const ops = [];
          for (const field of fields) {
            if (cancelledDraftKeys.has(field.key)) continue;
            const next = fieldValue(field, submission);
            const current = value?.[field.key] ?? "";
            if (next === current) continue;
            if (field.control === "number" && field.max !== undefined) {
              if (submission[field.key] === current) continue;
              if (!Number.isInteger(next) || next < field.min || next > field.max) {
                setMessage({ kind: "error", text: t("savedPartial") });
                return;
              }
            }
            ops.push({ op: "set", path: [field.key], value: next });
          }
          if (ops.length === 0) return;
          setMessage({ kind: "", text: "" });
          let accepted;
          try { accepted = await mutatePage(ops, revision); } catch { accepted = false; }
          if (!mounted.current || accepted === undefined) return;
          if (accepted === true) {
            const savedModels = {};
            for (const { path: [key], value: saved } of ops) {
              if (Object.hasOwn(modelRestoreValues, key)) savedModels[key] = saved;
            }
            effortResetOrigins.clear();
            if (Object.keys(savedModels).length) setModelRestoreValues((current) => ({ ...current, ...savedModels }));
          }
          setMessage(accepted === true ? { kind: "ok", text: t("saved") } : { kind: "error", text: t("savedPartial") });
        }

        function renderField(field, current, disabled, hintInline = true) {
          const model = field.control === "model-select";
          const effort = field.control === "reasoning-effort";
          const picker = model || effort;
          const pairedKey = effort ? pairedFieldKey(field.key) : undefined;
          const pairedModel = pairedKey === undefined ? "" : draft[pairedKey];
          const children = [
            el("span", { className: "esp-fieldHead" }, el("span", { className: "esp-label", id: picker ? NS + "-label-" + field.key : undefined }, t(field.locale))),
            renderControl(field, current, disabled, function (next, cancelled, confirmedFrom, confirmedEffort) {
              changeField(field, next, cancelled, confirmedFrom, confirmedEffort);
              setMessage({ kind: "", text: "" });
            }, model ? { originalValue: modelRestoreValues?.[field.key] ?? "", pendingModelEdits: pendingPickerCancels } : undefined,
            effort ? { originalValue: effortResetOrigins.has(field.key) ? "" : modelRestoreValues?.[field.key] ?? "", pendingModelEdits: pendingPickerCancels, model: pairedModel } : undefined)
          ];
          if (hintInline && typeof field.hint === "string" && field.hint !== "") children.push(el("p", { className: "esp-hint" }, field.hint));
          return el(picker ? "div" : "label", { className: "esp-field", key: field.key }, ...children);
        }

        const disabled = saving || !writable;
        const timeoutField = fields.find((field) => field.key === "modelProbeTimeoutSeconds");
        const displayFields = timeoutField && fields.some((field) => field.key === "reviewerUsesPlannerModel")
          ? fields.flatMap((field) => field === timeoutField ? [] : field.key === "reviewerUsesPlannerModel" ? [field, timeoutField] : [field])
          : fields;
        const displayed = new Set();
        const renderRows = [];
        for (const field of displayFields) {
          if (displayed.has(field.key)) continue;
          const row = FIELD_ROWS.find((entry) => entry.fields.includes(field.key));
          const members = row
            ? row.fields.map((key) => displayFields.find((item) => item.key === key)).filter(Boolean)
            : [field];
          for (const member of members) displayed.add(member.key);
          renderRows.push(members.length > 1 ? { key: "row-" + row.key, members } : { key: field.key, members: [field] });
        }
        return el(React.Fragment, null,
          el("div", { className: "esp-section" }, renderRows.map(function (row) {
            if (row.members.length === 1) return renderField(row.members[0], draft[row.members[0].key], disabled);
            return el("div", { className: "esp-row", key: row.key },
              ...row.members.map(function (field) { return renderField(field, draft[field.key], disabled, false); }),
              ...row.members.filter(function (field) { return typeof field.hint === "string" && field.hint !== ""; }).map(function (field) {
                return el("p", { className: "esp-hint esp-rowHint", key: "hint-" + field.key, "data-hint-for": field.key }, field.hint);
              })
            );
          })),
          el("div", { className: "esp-cardFooter" },
            writable ? null : el("p", { className: "esp-hint" }, t("readOnly")),
            message.text ? el("p", { className: message.kind === "ok" ? "esp-ok" : "esp-err", role: "status" }, message.text) : null,
            el("div", { className: "esp-actions" }, el("button", {
              type: "button", className: "esp-btn esp-btnPrimary", disabled, onClick: savePage
            }, saving ? t("saving") : t("save")))
          )
        );
      }

      function SettingsCard(props) {
        const copy = props.translate !== undefined && props.translate !== null ? props.translate : function (key) { return key; };

        return el("section", { className: "esp-wrap", "data-plugin-section": "dsh-extra-plan-settings-global" },
          el("h4", { className: "esp-panelTitle" }, copy("cardTitle")),
          el("p", { className: "esp-panelHint" }, copy("cardDescription")),
          el(ExtraPlanForm, { configForm: props.configForm })
        );
      }

      function BundleConfigSection() {
        const configForm = useSharedConfigForm();
        return el(SettingsCard, { configForm: configForm, translate: t });
      }

      function safeInject(name, register) {
        try { return host.slotInject(name, register); } catch { return undefined; }
      }

      function registerClientSurfaces() {
        const configOff = safeInject("plugins.bundle.config", function () {
          return host.slotRegister({ name: "plugins.bundle.config", key: BUNDLE_NAME, locale: NS }, BundleConfigSection);
        });
        return function () {
          if (typeof configOff === "function") configOff();
        };
      }

      // 设置表单仅经 plugins.bundle.config 按包名渲染于本包详情页「设置」页签。
      host.onDispose(() => host.whileServedForms([NS], registerClientSurfaces), "dsh-extra-plan-settings: same-page config surfaces");
    }

    exports.apply = apply;
    exports.inject = ["slots", "locale", "configForms", "remote:models"];
    return module.exports;
  }
});
