window.__ModuleLoader__.load({
	id: "dsh-models-plus",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_dom = require("react-dom");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region \0dsh-css:src/client/LocalRouteCard.module.css.mjs
		const css = ".lMgkLa_localRouteControl{border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:var(--dsw-alias-bg-layer-2,#ffffff0a);border-radius:12px;flex-direction:column;gap:12px;margin-top:16px;padding:16px;display:flex}.lMgkLa_localRouteHead{justify-content:space-between;align-items:center;gap:16px;display:flex}.lMgkLa_localRouteTitle{color:var(--dsw-alias-label-primary,#fff);margin:0;font-size:14px;font-weight:600;line-height:22px}.lMgkLa_localRouteAddress{font-family:var(--ds-font-family-code,monospace);color:var(--dsw-alias-label-tertiary,#ffffff80);overflow-wrap:anywhere;margin:2px 0 0;font-size:12px;line-height:18px}.lMgkLa_routeSwitch{box-sizing:border-box;cursor:pointer;background:0 0;border:0;justify-content:center;align-items:center;width:40px;height:28px;padding:0;transition:opacity .16s ease-in-out;display:inline-flex}.lMgkLa_routeSwitch:disabled{opacity:.4;cursor:default}.lMgkLa_routeSwitch:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3,#ffffff4d);outline:none}.lMgkLa_routeSwitchTrack{background:var(--dsw-alias-border-l2,#fff3);border-radius:9px;width:34px;height:18px;transition:background-color .2s cubic-bezier(.4,0,.2,1);display:block;position:relative}.lMgkLa_routeSwitchTrack[data-on=true]{background:var(--dsw-alias-label-primary,#fff)}.lMgkLa_routeSwitchThumb{background:#fff;border-radius:50%;width:12px;height:12px;transition:transform .2s cubic-bezier(.4,0,.2,1);position:absolute;top:3px;left:3px}.lMgkLa_routeSwitchTrack[data-on=true] .lMgkLa_routeSwitchThumb{background:var(--dsw-alias-bg-layer-1,#1e1e1e);transform:translate(16px)}.lMgkLa_controlsRow{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;display:flex}.lMgkLa_routePortField{align-items:center;gap:10px;display:flex}.lMgkLa_fieldLabel{color:var(--dsw-alias-label-secondary,#ffffffb3);font-size:13px}.lMgkLa_input{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#ffffff26);background:var(--dsw-alias-bg-layer-1,#0003);height:28px;color:var(--dsw-alias-label-primary,#fff);border-radius:6px;outline:none;padding:0 8px;font-size:13px;transition:border-color .15s}.lMgkLa_input:focus{border-color:var(--dsw-alias-border-l3,#fff6)}.lMgkLa_input:disabled{opacity:.5;cursor:not-allowed}.lMgkLa_routePortInput{width:90px}.lMgkLa_routeRunning,.lMgkLa_routeStopped{margin:0;font-size:12px;line-height:18px}.lMgkLa_routeRunning{color:var(--dsw-alias-state-success-primary,#30a46c)}.lMgkLa_routeStopped{color:var(--dsw-alias-label-tertiary,#ffffff80)}.lMgkLa_error{color:var(--dsw-alias-state-danger-primary,#e54d2e);margin:0;font-size:12px;line-height:18px}.lMgkLa_panelSection{border-top:1px solid var(--dsw-alias-border-l2,#ffffff1a);margin-top:16px;padding-top:16px}.lMgkLa_panelHeading{color:var(--dsw-alias-label-primary,#fff);margin:0 0 10px;font-size:13px;font-weight:600}.lMgkLa_emptyHint{color:var(--dsw-alias-label-tertiary,#ffffff80);margin:0;font-size:12px}.lMgkLa_panelBody{flex-direction:column;gap:12px;display:flex}.lMgkLa_providerRow{flex-wrap:wrap;align-items:center;gap:10px;display:flex}.lMgkLa_providerSelectMenu{width:190px;max-width:100%}.lMgkLa_selectMenu{min-width:0;position:relative}.lMgkLa_selectTrigger{box-sizing:border-box;text-align:left;border:1px solid var(--dsw-alias-border-l2,#ffffff26);background:var(--dsw-alias-bg-layer-2,#ffffff0a);width:100%;min-width:0;height:28px;color:var(--dsw-alias-label-primary,#fff);cursor:pointer;border-radius:6px;outline:none;justify-content:space-between;align-items:center;gap:6px;padding:0 8px;font-family:inherit;font-size:12px;line-height:18px;display:flex}.lMgkLa_providerSelectMenu .lMgkLa_selectTrigger{background:var(--dsw-alias-bg-layer-1,#0003)}.lMgkLa_selectTrigger:hover{border-color:var(--dsw-alias-border-l1,#ffffff47)}.lMgkLa_selectTrigger:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4d8dff));outline-offset:1px}.lMgkLa_selectValue{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.lMgkLa_selectChevron{width:12px;height:12px;color:var(--dsw-alias-label-tertiary,#ffffff8c);flex:none;transition:transform .12s}.lMgkLa_selectChevronOpen{transform:rotate(180deg)}.lMgkLa_selectPopup{z-index:1100;box-sizing:border-box;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-menu-surface-fill,#303136a3);width:max-content;max-width:min(360px,100vw - 16px);max-height:min(280px,100vh - 16px);backdrop-filter:var(--dsw-menu-backdrop-filter,blur(40px) saturate(150%));box-shadow:var(--dsw-elevation-prominent,0 8px 24px #00000073);color:var(--dsw-alias-label-primary,#fff);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1,#ffffff29);border:0;flex-direction:column;gap:2px;margin:0;padding:4px;list-style:none;display:flex;position:fixed;overflow-y:auto}.lMgkLa_selectOption{border-radius:var(--dsw-radius-sm,8px);min-height:28px;color:var(--dsw-alias-label-primary,#fff);cursor:pointer;user-select:none;flex:none;justify-content:space-between;align-items:center;gap:12px;padding:4px 8px;font-size:12px;line-height:18px;display:flex}.lMgkLa_selectOption:hover,.lMgkLa_selectOptionActive{background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}.lMgkLa_selectOptionLabel{overflow-wrap:anywhere;min-width:0}.lMgkLa_selectCheck{flex:none;width:14px;height:14px}.lMgkLa_panelBox{border:1px solid var(--dsw-alias-border-l2,#ffffff14);background:var(--dsw-alias-bg-layer-1,#0000001a);border-radius:8px;flex-direction:column;gap:8px;padding:10px;display:flex}.lMgkLa_customizationBody{flex-direction:column;gap:8px;display:flex}.lMgkLa_customizationGrid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:10px;display:grid}.lMgkLa_columnHeading{color:var(--dsw-alias-label-primary,#fff);margin:0;font-size:13px;font-weight:600}.lMgkLa_scopeHint{color:var(--dsw-alias-label-tertiary,#ffffff80);margin:0;font-size:11px;line-height:16px}.lMgkLa_fieldHint{color:var(--dsw-alias-label-tertiary,#ffffff80);margin:3px 0 0;font-size:11px;line-height:16px}.lMgkLa_nativeRow{justify-content:space-between;align-items:center;gap:12px;margin-top:auto;display:flex}.lMgkLa_protocolField{margin-bottom:4px}.lMgkLa_protocolSelectMenu{width:100%}.lMgkLa_jsonHead{justify-content:space-between;margin-bottom:4px;display:flex}.lMgkLa_jsonInput{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#ffffff26);background:var(--dsw-alias-bg-layer-2,#ffffff0a);width:100%;color:var(--dsw-alias-label-primary,#fff);resize:vertical;border-radius:6px;outline:none;padding:6px 8px;font-family:monospace;font-size:12px}.lMgkLa_jsonInputInvalid{border-color:var(--dsw-alias-state-danger-primary,#e54d2e)}.lMgkLa_actionsRow{align-items:center;gap:10px;margin-top:4px;display:flex}.lMgkLa_saveButton{border:1px solid var(--dsw-alias-border-l2,#fff3);background:var(--dsw-alias-bg-layer-2,#ffffff14);height:28px;color:var(--dsw-alias-label-primary,#fff);cursor:pointer;border-radius:6px;padding:0 14px;font-size:12px}.lMgkLa_saveButton:disabled{opacity:.5;cursor:not-allowed}.lMgkLa_successText{color:var(--dsw-alias-state-success-primary,#30a46c);font-size:12px}";
		const tagId = "dsh-models-plus/LocalRouteCard.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-models-plus";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var LocalRouteCard_module_css_default = {
			"actionsRow": "lMgkLa_actionsRow",
			"columnHeading": "lMgkLa_columnHeading",
			"controlsRow": "lMgkLa_controlsRow",
			"customizationBody": "lMgkLa_customizationBody",
			"customizationGrid": "lMgkLa_customizationGrid",
			"emptyHint": "lMgkLa_emptyHint",
			"error": "lMgkLa_error",
			"fieldHint": "lMgkLa_fieldHint",
			"fieldLabel": "lMgkLa_fieldLabel",
			"input": "lMgkLa_input",
			"jsonHead": "lMgkLa_jsonHead",
			"jsonInput": "lMgkLa_jsonInput",
			"jsonInputInvalid": "lMgkLa_jsonInputInvalid",
			"localRouteAddress": "lMgkLa_localRouteAddress",
			"localRouteControl": "lMgkLa_localRouteControl",
			"localRouteHead": "lMgkLa_localRouteHead",
			"localRouteTitle": "lMgkLa_localRouteTitle",
			"nativeRow": "lMgkLa_nativeRow",
			"panelBody": "lMgkLa_panelBody",
			"panelBox": "lMgkLa_panelBox",
			"panelHeading": "lMgkLa_panelHeading",
			"panelSection": "lMgkLa_panelSection",
			"protocolField": "lMgkLa_protocolField",
			"protocolSelectMenu": "lMgkLa_protocolSelectMenu",
			"providerRow": "lMgkLa_providerRow",
			"providerSelectMenu": "lMgkLa_providerSelectMenu",
			"routePortField": "lMgkLa_routePortField",
			"routePortInput": "lMgkLa_routePortInput",
			"routeRunning": "lMgkLa_routeRunning",
			"routeStopped": "lMgkLa_routeStopped",
			"routeSwitch": "lMgkLa_routeSwitch",
			"routeSwitchThumb": "lMgkLa_routeSwitchThumb",
			"routeSwitchTrack": "lMgkLa_routeSwitchTrack",
			"saveButton": "lMgkLa_saveButton",
			"scopeHint": "lMgkLa_scopeHint",
			"selectCheck": "lMgkLa_selectCheck",
			"selectChevron": "lMgkLa_selectChevron",
			"selectChevronOpen": "lMgkLa_selectChevronOpen",
			"selectMenu": "lMgkLa_selectMenu",
			"selectOption": "lMgkLa_selectOption",
			"selectOptionActive": "lMgkLa_selectOptionActive",
			"selectOptionLabel": "lMgkLa_selectOptionLabel",
			"selectPopup": "lMgkLa_selectPopup",
			"selectTrigger": "lMgkLa_selectTrigger",
			"selectValue": "lMgkLa_selectValue",
			"successText": "lMgkLa_successText"
		};
		//#endregion
		//#region src/client/locales.ts
		const en = {
			localRoute: "Local Route Proxy",
			localRouteDesc: "Proxies external OpenAI/Anthropic requests to models configured in Harness.",
			localRouteEnabled: "Enable local route",
			localRoutePort: "Port",
			localRouteAddress: "http://127.0.0.1:{port}",
			localRouteStart: "Start local route",
			localRouteStop: "Stop local route",
			localRouteRunning: "Running",
			localRouteStopped: "Stopped",
			localRouteApplying: "Applying…",
			localRoutePortInvalid: "Enter a port from 1024 to 65535.",
			providerConfigHeading: "Provider Settings",
			selectProviderLabel: "Target Provider:",
			noProvidersHint: "No providers configured yet. Please add a provider above.",
			protocolConversionHeading: "Protocol Conversion",
			requestCustomizationHeading: "Request Customization",
			requestCustomizationScope: "Scope: always applies to local route proxy requests; turn on \"Apply to DSH native calls\" to also apply to DSH. Body overrides cover fetch protocols such as OpenAI / Anthropic (not WebSocket or Bedrock); DSH attribution headers take precedence.",
			nativeCustomization: "Apply to DSH native calls",
			nativeCustomizationHint: "When on, request headers and body overrides also apply to DSH's own model calls for this provider. When off, they apply only to local route proxy requests.",
			upstreamApi: "Upstream Model Protocol (Provider Format)",
			upstreamApiHint: "Actual API protocol expected by the upstream provider endpoint.",
			upstreamApiAuto: "Auto / Inherit default (Recommended)",
			localRouteClientApi: "Local Route Client Protocol (Inbound Format)",
			localRouteClientApiHint: "Protocol format accepted from external clients via local route.",
			protocolAuto: "Auto / Accept all (Recommended)",
			protocolOpenAiCompletions: "OpenAI Chat Completions (/v1/chat/completions)",
			protocolOpenAiResponses: "OpenAI Responses (/v1/responses)",
			protocolAnthropicMessages: "Anthropic Messages (/v1/messages)",
			headers: "Header overrides",
			headersPlaceholder: "JSON object, e.g. {\"X-Custom\":\"value\"}",
			headersInvalid: "Must be a JSON object mapping valid header names to string values.",
			bodyOverrides: "Body overrides",
			bodyOverridesPlaceholder: "JSON object merged into upstream request body",
			bodyOverridesInvalid: "Must be a valid JSON object.",
			saveParams: "Save Settings",
			saving: "Saving…",
			saved: "Saved successfully"
		};
		const zh = {
			localRoute: "本地路由代理",
			localRouteDesc: "将外部 OpenAI / Anthropic 协议请求代理转发至当前已配置的模型。",
			localRouteEnabled: "启用本地路由",
			localRoutePort: "监听端口",
			localRouteAddress: "http://127.0.0.1:{port}",
			localRouteStart: "启动本地路由",
			localRouteStop: "停止本地路由",
			localRouteRunning: "已启用",
			localRouteStopped: "已停止",
			localRouteApplying: "应用中…",
			localRoutePortInvalid: "请输入 1024 到 65535 之间的有效端口。",
			providerConfigHeading: "渠道设置",
			selectProviderLabel: "选择配置渠道：",
			noProvidersHint: "暂未配置任何渠道，请先在上方添加渠道或自定义模型 API。",
			protocolConversionHeading: "协议转换",
			requestCustomizationHeading: "请求定制",
			requestCustomizationScope: "作用范围：始终作用于本地路由代理；开启「应用到 DSH 原生调用」后同步到 DSH。Body 覆盖仅支持 OpenAI / Anthropic 等 fetch 协议（不含 WebSocket、Bedrock 等），DSH 归因请求头优先。",
			nativeCustomization: "应用到 DSH 原生调用",
			nativeCustomizationHint: "开启后，请求头覆盖与 Body 覆盖会同时应用到 DSH 自身调用该渠道模型的请求；关闭后仅应用于本地路由代理请求。",
			upstreamApi: "上游模型协议 (服务商实际格式)",
			upstreamApiHint: "该渠道上游服务商实际使用的 API 格式。",
			upstreamApiAuto: "自动 / 继承渠道默认 (推荐)",
			localRouteClientApi: "本地路由对外协议 (客户端调用格式)",
			localRouteClientApiHint: "外部客户端（如 Cline/Cursor）通过本地路由调用时使用的协议格式。",
			protocolAuto: "自动兼容 / 全部支持 (推荐)",
			protocolOpenAiCompletions: "OpenAI Chat Completions (/v1/chat/completions)",
			protocolOpenAiResponses: "OpenAI Responses (/v1/responses)",
			protocolAnthropicMessages: "Anthropic Messages (/v1/messages)",
			headers: "Header 覆盖 (自定义请求头)",
			headersPlaceholder: "JSON 对象，例如 {\"X-Custom-Header\":\"value\"}",
			headersInvalid: "必须是 JSON 对象，键为合法请求头名，值为字符串",
			bodyOverrides: "Body 覆盖 (自定义请求体)",
			bodyOverridesPlaceholder: "合并到上游请求体的 JSON 对象，例如 {\"temperature\":0.7}",
			bodyOverridesInvalid: "必须是合法的 JSON 对象",
			saveParams: "保存设置",
			saving: "保存中…",
			saved: "保存成功"
		};
		//#endregion
		//#region src/client/LocalRouteCard.tsx
		function resolveLocalRouteSettings(namespaces) {
			const own = namespaces?.find((n) => n.ns === "dsh-local-route");
			if (own) {
				const val = own.value;
				return {
					ns: "dsh-local-route",
					enabled: val?.enabled === true,
					port: typeof val?.port === "number" ? val.port : 8317,
					revision: own.revision ?? 0
				};
			}
			return {
				ns: "dsh-local-route",
				enabled: false,
				port: 8317,
				revision: 0
			};
		}
		function parseJsonObject(text) {
			const trimmed = text.trim();
			if (trimmed.length === 0) return {
				ok: true,
				value: void 0
			};
			try {
				const parsed = JSON.parse(trimmed);
				if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return {
					ok: true,
					value: parsed
				};
				return { ok: false };
			} catch {
				return { ok: false };
			}
		}
		const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
		function parseHeaders(text) {
			const parsed = parseJsonObject(text);
			if (!parsed.ok) return { ok: false };
			if (parsed.value === void 0) return {
				ok: true,
				value: void 0
			};
			const headers = {};
			for (const [name, value] of Object.entries(parsed.value)) {
				if (!HEADER_NAME.test(name) || typeof value !== "string" || /[\r\n\0]/.test(value)) return { ok: false };
				headers[name] = value;
			}
			return {
				ok: true,
				value: headers
			};
		}
		const VIEWPORT_MARGIN = 8;
		const MENU_GAP = 4;
		function SelectMenu({ value, options, onChange, ariaLabel, className, align = "left" }) {
			const [open, setOpen] = (0, react.useState)(false);
			const [activeIndex, setActiveIndex] = (0, react.useState)(0);
			const [anchorWidth, setAnchorWidth] = (0, react.useState)(0);
			const [position, setPosition] = (0, react.useState)(null);
			const listId = (0, react.useId)();
			const buttonRef = (0, react.useRef)(null);
			const menuRef = (0, react.useRef)(null);
			const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
			const selectedLabel = options[selectedIndex]?.label ?? "";
			const openMenu = (index) => {
				setAnchorWidth(buttonRef.current?.getBoundingClientRect().width ?? 0);
				setActiveIndex(Math.min(Math.max(index, 0), Math.max(options.length - 1, 0)));
				setPosition(null);
				setOpen(true);
			};
			const choose = (index) => {
				const option = options[index];
				if (option && option.value !== value) onChange(option.value);
				setOpen(false);
				buttonRef.current?.focus();
			};
			const findTypeahead = (char, from) => {
				for (let step = 1; step <= options.length; step++) {
					const index = (from + step) % options.length;
					if (options[index].label.toLowerCase().startsWith(char)) return index;
				}
				return -1;
			};
			(0, react.useLayoutEffect)(() => {
				if (!open) return;
				const button = buttonRef.current;
				const menu = menuRef.current;
				if (!button || !menu) return;
				const trigger = button.getBoundingClientRect();
				const surface = menu.getBoundingClientRect();
				const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - VIEWPORT_MARGIN - surface.width);
				const alignedLeft = align === "right" ? trigger.right - surface.width : trigger.left;
				const left = Math.min(Math.max(VIEWPORT_MARGIN, alignedLeft), maxLeft);
				let top = trigger.bottom + MENU_GAP;
				if (top + surface.height > window.innerHeight - VIEWPORT_MARGIN) {
					const above = trigger.top - MENU_GAP - surface.height;
					top = above >= VIEWPORT_MARGIN ? above : Math.max(VIEWPORT_MARGIN, window.innerHeight - VIEWPORT_MARGIN - surface.height);
				}
				setPosition({
					top,
					left
				});
			}, [
				open,
				align,
				anchorWidth,
				options.length
			]);
			(0, react.useEffect)(() => {
				if (!open) return;
				const closeOutside = (event) => {
					const target = event.target;
					if (!(target instanceof Node)) return;
					if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
					setOpen(false);
				};
				const closeOnViewportChange = (event) => {
					if (event.type === "scroll" && event.target instanceof Node && menuRef.current?.contains(event.target)) return;
					setOpen(false);
				};
				document.addEventListener("pointerdown", closeOutside, true);
				window.addEventListener("scroll", closeOnViewportChange, true);
				window.addEventListener("resize", closeOnViewportChange);
				window.addEventListener("blur", closeOnViewportChange);
				return () => {
					document.removeEventListener("pointerdown", closeOutside, true);
					window.removeEventListener("scroll", closeOnViewportChange, true);
					window.removeEventListener("resize", closeOnViewportChange);
					window.removeEventListener("blur", closeOnViewportChange);
				};
			}, [open]);
			(0, react.useEffect)(() => {
				if (!open || !position) return;
				menuRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
			}, [
				open,
				position,
				activeIndex
			]);
			const handleKeyDown = (event) => {
				if (options.length === 0) return;
				const lastIndex = options.length - 1;
				const char = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey ? event.key.toLowerCase() : "";
				if (!open) {
					if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
						event.preventDefault();
						openMenu(event.key === "ArrowUp" || event.key === "End" ? lastIndex : selectedIndex);
					} else if (char) {
						const match = findTypeahead(char, selectedIndex);
						if (match >= 0) {
							event.preventDefault();
							openMenu(match);
						}
					}
					return;
				}
				if (char) {
					event.preventDefault();
					const match = findTypeahead(char, activeIndex);
					if (match >= 0) setActiveIndex(match);
					return;
				}
				switch (event.key) {
					case "ArrowDown":
						event.preventDefault();
						setActiveIndex((index) => Math.min(lastIndex, index + 1));
						break;
					case "ArrowUp":
						event.preventDefault();
						setActiveIndex((index) => Math.max(0, index - 1));
						break;
					case "Home":
						event.preventDefault();
						setActiveIndex(0);
						break;
					case "End":
						event.preventDefault();
						setActiveIndex(lastIndex);
						break;
					case "Enter":
					case " ":
						event.preventDefault();
						choose(activeIndex);
						break;
					case "Escape":
						event.preventDefault();
						setOpen(false);
						break;
					case "Tab": setOpen(false);
				}
			};
			const menu = open ? (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				ref: menuRef,
				id: listId,
				role: "listbox",
				"aria-label": ariaLabel,
				className: LocalRouteCard_module_css_default.selectPopup,
				style: {
					top: position?.top ?? 0,
					left: position?.left ?? 0,
					minWidth: anchorWidth > 0 ? anchorWidth : void 0,
					visibility: position ? "visible" : "hidden"
				},
				children: options.map((option, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
					id: `${listId}-option-${index}`,
					"data-index": index,
					role: "option",
					"aria-selected": index === selectedIndex,
					className: `${LocalRouteCard_module_css_default.selectOption}${index === activeIndex ? ` ${LocalRouteCard_module_css_default.selectOptionActive}` : ""}`,
					onMouseDown: (event) => event.preventDefault(),
					onMouseEnter: () => setActiveIndex(index),
					onClick: () => choose(index),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: LocalRouteCard_module_css_default.selectOptionLabel,
						children: option.label
					}), index === selectedIndex ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
						className: LocalRouteCard_module_css_default.selectCheck,
						viewBox: "0 0 16 16",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							d: "M3.5 8.5l3 3 6-6.5",
							fill: "none",
							stroke: "currentColor",
							strokeWidth: "1.5",
							strokeLinecap: "round",
							strokeLinejoin: "round"
						})
					}) : null]
				}, option.value))
			}), document.body) : null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: `${LocalRouteCard_module_css_default.selectMenu}${className ? ` ${className}` : ""}`,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					ref: buttonRef,
					type: "button",
					role: "combobox",
					className: LocalRouteCard_module_css_default.selectTrigger,
					"aria-label": ariaLabel,
					"aria-haspopup": "listbox",
					"aria-expanded": open,
					"aria-controls": open ? listId : void 0,
					"aria-activedescendant": open ? `${listId}-option-${activeIndex}` : void 0,
					onClick: () => open ? setOpen(false) : openMenu(selectedIndex),
					onKeyDown: handleKeyDown,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: LocalRouteCard_module_css_default.selectValue,
						children: selectedLabel
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
						className: `${LocalRouteCard_module_css_default.selectChevron}${open ? ` ${LocalRouteCard_module_css_default.selectChevronOpen}` : ""}`,
						viewBox: "0 0 16 16",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							d: "M4 6l4 4 4-4",
							fill: "none",
							stroke: "currentColor",
							strokeWidth: "1.5",
							strokeLinecap: "round",
							strokeLinejoin: "round"
						})
					})]
				}), menu]
			});
		}
		function LocalRouteCard({ ctx, t: propsT }) {
			const [enabled, setEnabled] = (0, react.useState)(false);
			const [portDraft, setPortDraft] = (0, react.useState)("8317");
			const [activePort, setActivePort] = (0, react.useState)(8317);
			const [pending, setPending] = (0, react.useState)(false);
			const [failure, setFailure] = (0, react.useState)(void 0);
			const [nsInfo, setNsInfo] = (0, react.useState)(null);
			const [providerList, setProviderList] = (0, react.useState)([]);
			const [selectedProvider, setSelectedProvider] = (0, react.useState)("");
			const [inboundApi, setInboundApi] = (0, react.useState)("");
			const [outboundApi, setOutboundApi] = (0, react.useState)("");
			const [headersText, setHeadersText] = (0, react.useState)("");
			const [bodyText, setBodyText] = (0, react.useState)("");
			const [nativeCustomization, setNativeCustomization] = (0, react.useState)(true);
			const [savingProvider, setSavingProvider] = (0, react.useState)(false);
			const [providerSaveSuccess, setProviderSaveSuccess] = (0, react.useState)(false);
			const [providerError, setProviderError] = (0, react.useState)(null);
			const [piAiRevision, setPiAiRevision] = (0, react.useState)(void 0);
			const [rawProviders, setRawProviders] = (0, react.useState)({});
			const successTimerRef = (0, react.useRef)(null);
			const formDirtyRef = (0, react.useRef)(false);
			const portDirtyRef = (0, react.useRef)(false);
			const lang = ctx?.locale?.getSnapshot?.()?.active ?? "zh";
			const t = (0, react.useCallback)((key) => {
				if (typeof propsT === "function") try {
					const val = propsT(key);
					if (val) return val;
				} catch {}
				return (lang === "zh" ? zh : en)[key] ?? en[key] ?? key;
			}, [lang, propsT]);
			const refresh = (0, react.useCallback)(async () => {
				try {
					const remote = ctx?.remote;
					if (!remote?.settings?.describe) return;
					const res = await remote.settings.describe();
					if (!res?.ok || !res.value?.namespaces) return;
					const info = resolveLocalRouteSettings(res.value.namespaces);
					setNsInfo(info);
					setEnabled(info.enabled);
					setActivePort(info.port);
					if (!portDirtyRef.current) setPortDraft(String(info.port));
					const piAi = res.value.namespaces.find((n) => n.ns === "llm-pi-ai");
					setPiAiRevision(piAi?.revision ?? 0);
					const provs = piAi?.value?.providers ?? {};
					setRawProviders(provs);
					const list = Object.entries(provs).map(([id, item]) => ({
						id,
						name: item?.displayName ? `${item.displayName} (${id})` : id
					}));
					setProviderList(list);
					setSelectedProvider((prev) => prev.length > 0 && provs[prev] !== void 0 ? prev : list[0]?.id ?? "");
				} catch {}
			}, [ctx]);
			(0, react.useEffect)(() => {
				refresh();
				const off = (ctx?.remote)?.$on?.("settings/document-updated", (ns) => {
					if (ns === "dsh-local-route" || ns === "llm-pi-ai") refresh();
				});
				return () => {
					off?.();
				};
			}, [ctx, refresh]);
			(0, react.useEffect)(() => () => {
				if (successTimerRef.current) clearTimeout(successTimerRef.current);
			}, []);
			(0, react.useEffect)(() => {
				if (!selectedProvider || formDirtyRef.current) return;
				const cur = rawProviders[selectedProvider];
				if (cur === void 0) return;
				setInboundApi(cur.inboundApi ?? "");
				setOutboundApi(cur.api ?? "");
				setHeadersText(cur.headers ? JSON.stringify(cur.headers, null, 2) : "");
				setBodyText(cur.bodyOverrides ? JSON.stringify(cur.bodyOverrides, null, 2) : "");
				setNativeCustomization(cur.nativeCustomization !== false);
			}, [selectedProvider, rawProviders]);
			const handleSelectProvider = (id) => {
				if (successTimerRef.current) clearTimeout(successTimerRef.current);
				formDirtyRef.current = false;
				setProviderSaveSuccess(false);
				setProviderError(null);
				setSelectedProvider(id);
			};
			const parsedPort = /^\d+$/.test(portDraft) ? Number(portDraft) : NaN;
			const portValid = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535;
			const write = async (nextEnabled, targetPort) => {
				if (pending) return;
				setPending(true);
				setFailure(void 0);
				try {
					const remote = ctx?.remote;
					const targetNs = nsInfo?.ns ?? "dsh-local-route";
					const ops = [{
						op: "set",
						path: ["enabled"],
						value: nextEnabled
					}, {
						op: "set",
						path: ["port"],
						value: targetPort
					}];
					const res = await remote?.settings?.mutate(targetNs, ops, nsInfo?.revision);
					if (res?.ok) {
						portDirtyRef.current = false;
						setEnabled(nextEnabled);
						setActivePort(targetPort);
						setPortDraft(String(targetPort));
					} else setFailure(res?.error?.message ?? "Failed to apply configuration");
				} catch (err) {
					setFailure(err instanceof Error ? err.message : String(err));
				} finally {
					setPending(false);
					refresh();
				}
			};
			const handleToggle = () => {
				if (!portValid) {
					setFailure(t("localRoutePortInvalid"));
					return;
				}
				write(!enabled, parsedPort);
			};
			const handlePortBlur = () => {
				if (!portValid) {
					setFailure(t("localRoutePortInvalid"));
					return;
				}
				if (parsedPort !== activePort) write(enabled, parsedPort);
			};
			const headerParse = parseHeaders(headersText);
			const bodyParse = parseJsonObject(bodyText);
			const headersValid = headerParse.ok;
			const bodyValid = bodyParse.ok;
			const handleSaveProvider = async () => {
				if (!selectedProvider || !headersValid || !bodyValid || savingProvider) return;
				setSavingProvider(true);
				setProviderError(null);
				if (successTimerRef.current) clearTimeout(successTimerRef.current);
				try {
					const remote = ctx?.remote;
					const ops = [];
					const basePath = ["providers", selectedProvider];
					if (inboundApi.length > 0) ops.push({
						op: "set",
						path: [...basePath, "inboundApi"],
						value: inboundApi
					});
					else ops.push({
						op: "unset",
						path: [...basePath, "inboundApi"]
					});
					if (outboundApi.length > 0) ops.push({
						op: "set",
						path: [...basePath, "api"],
						value: outboundApi
					});
					else ops.push({
						op: "unset",
						path: [...basePath, "api"]
					});
					if (headerParse.value !== void 0) ops.push({
						op: "set",
						path: [...basePath, "headers"],
						value: headerParse.value
					});
					else ops.push({
						op: "unset",
						path: [...basePath, "headers"]
					});
					if (bodyParse.value !== void 0) ops.push({
						op: "set",
						path: [...basePath, "bodyOverrides"],
						value: bodyParse.value
					});
					else ops.push({
						op: "unset",
						path: [...basePath, "bodyOverrides"]
					});
					ops.push({
						op: "set",
						path: [...basePath, "nativeCustomization"],
						value: nativeCustomization
					});
					const res = await remote?.settings?.mutate("llm-pi-ai", ops, piAiRevision);
					if (res?.ok) {
						formDirtyRef.current = false;
						setProviderSaveSuccess(true);
						successTimerRef.current = setTimeout(() => {
							setProviderSaveSuccess(false);
						}, 3e3);
					} else setProviderError(res?.error?.message ?? "保存失败");
				} catch (e) {
					setProviderError(e.message || String(e));
				} finally {
					setSavingProvider(false);
					refresh();
				}
			};
			const editForm = (apply) => {
				formDirtyRef.current = true;
				setProviderSaveSuccess(false);
				apply();
			};
			const address = t("localRouteAddress").replace("{port}", String(portValid ? parsedPort : activePort));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: LocalRouteCard_module_css_default.localRouteControl,
				"aria-labelledby": "local-route-title",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: LocalRouteCard_module_css_default.localRouteHead,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							id: "local-route-title",
							className: LocalRouteCard_module_css_default.localRouteTitle,
							children: t("localRoute")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: LocalRouteCard_module_css_default.localRouteAddress,
							children: address
						})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							role: "switch",
							"aria-checked": enabled,
							"aria-label": t("localRouteEnabled"),
							title: enabled ? t("localRouteStop") : t("localRouteStart"),
							className: LocalRouteCard_module_css_default.routeSwitch,
							disabled: pending,
							onClick: handleToggle,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: LocalRouteCard_module_css_default.routeSwitchTrack,
								"data-on": enabled || void 0,
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: LocalRouteCard_module_css_default.routeSwitchThumb })
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: LocalRouteCard_module_css_default.controlsRow,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: LocalRouteCard_module_css_default.routePortField,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: LocalRouteCard_module_css_default.fieldLabel,
								children: t("localRoutePort")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "number",
								min: 1024,
								max: 65535,
								step: 1,
								className: `${LocalRouteCard_module_css_default.input} ${LocalRouteCard_module_css_default.routePortInput}`,
								value: portDraft,
								disabled: pending,
								onChange: (e) => {
									portDirtyRef.current = true;
									setPortDraft(e.target.value);
									setFailure(void 0);
								},
								onBlur: handlePortBlur,
								onKeyDown: (e) => {
									if (e.key === "Enter") e.currentTarget.blur();
								}
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: enabled ? LocalRouteCard_module_css_default.routeRunning : LocalRouteCard_module_css_default.routeStopped,
							children: pending ? t("localRouteApplying") : enabled ? `● ${t("localRouteRunning")}` : `○ ${t("localRouteStopped")}`
						})]
					}),
					failure !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: LocalRouteCard_module_css_default.error,
						children: failure
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: LocalRouteCard_module_css_default.panelSection,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
							className: LocalRouteCard_module_css_default.panelHeading,
							children: t("providerConfigHeading")
						}), providerList.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: LocalRouteCard_module_css_default.emptyHint,
							children: t("noProvidersHint")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: LocalRouteCard_module_css_default.panelBody,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: LocalRouteCard_module_css_default.providerRow,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: LocalRouteCard_module_css_default.fieldLabel,
									children: t("selectProviderLabel")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectMenu, {
									className: LocalRouteCard_module_css_default.providerSelectMenu,
									ariaLabel: t("selectProviderLabel"),
									value: selectedProvider,
									options: providerList.map((p) => ({
										value: p.id,
										label: p.name
									})),
									onChange: handleSelectProvider
								})]
							}), selectedProvider && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: LocalRouteCard_module_css_default.customizationBody,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: LocalRouteCard_module_css_default.customizationGrid,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: LocalRouteCard_module_css_default.panelBox,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h5", {
													className: LocalRouteCard_module_css_default.columnHeading,
													children: t("protocolConversionHeading")
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: LocalRouteCard_module_css_default.protocolField,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: LocalRouteCard_module_css_default.fieldLabel,
															children: t("upstreamApi")
														})
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectMenu, {
														className: LocalRouteCard_module_css_default.protocolSelectMenu,
														ariaLabel: t("upstreamApi"),
														value: outboundApi,
														options: [
															{
																value: "",
																label: t("upstreamApiAuto")
															},
															{
																value: "openai-completions",
																label: t("protocolOpenAiCompletions")
															},
															{
																value: "anthropic-messages",
																label: t("protocolAnthropicMessages")
															},
															{
																value: "openai-responses",
																label: t("protocolOpenAiResponses")
															}
														],
														onChange: (value) => editForm(() => {
															setOutboundApi(value);
														})
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
														className: LocalRouteCard_module_css_default.fieldHint,
														children: t("upstreamApiHint")
													})
												] }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: LocalRouteCard_module_css_default.protocolField,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: LocalRouteCard_module_css_default.fieldLabel,
															children: t("localRouteClientApi")
														})
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectMenu, {
														className: LocalRouteCard_module_css_default.protocolSelectMenu,
														ariaLabel: t("localRouteClientApi"),
														value: inboundApi,
														align: "right",
														options: [
															{
																value: "",
																label: t("protocolAuto")
															},
															{
																value: "openai-completions",
																label: t("protocolOpenAiCompletions")
															},
															{
																value: "anthropic-messages",
																label: t("protocolAnthropicMessages")
															},
															{
																value: "openai-responses",
																label: t("protocolOpenAiResponses")
															}
														],
														onChange: (value) => editForm(() => {
															setInboundApi(value);
														})
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
														className: LocalRouteCard_module_css_default.fieldHint,
														children: t("localRouteClientApiHint")
													})
												] })
											]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: LocalRouteCard_module_css_default.panelBox,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h5", {
													className: LocalRouteCard_module_css_default.columnHeading,
													children: t("requestCustomizationHeading")
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: LocalRouteCard_module_css_default.jsonHead,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: LocalRouteCard_module_css_default.fieldLabel,
														children: t("headers")
													}), !headersValid && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: LocalRouteCard_module_css_default.error,
														children: t("headersInvalid")
													})]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
													rows: 2,
													className: `${LocalRouteCard_module_css_default.jsonInput} ${headersValid ? "" : LocalRouteCard_module_css_default.jsonInputInvalid}`,
													value: headersText,
													placeholder: t("headersPlaceholder"),
													onChange: (e) => editForm(() => {
														setHeadersText(e.target.value);
													})
												})] }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: LocalRouteCard_module_css_default.jsonHead,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: LocalRouteCard_module_css_default.fieldLabel,
														children: t("bodyOverrides")
													}), !bodyValid && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: LocalRouteCard_module_css_default.error,
														children: t("bodyOverridesInvalid")
													})]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
													rows: 2,
													className: `${LocalRouteCard_module_css_default.jsonInput} ${bodyValid ? "" : LocalRouteCard_module_css_default.jsonInputInvalid}`,
													value: bodyText,
													placeholder: t("bodyOverridesPlaceholder"),
													onChange: (e) => editForm(() => {
														setBodyText(e.target.value);
													})
												})] }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: LocalRouteCard_module_css_default.nativeRow,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: LocalRouteCard_module_css_default.fieldLabel,
														children: t("nativeCustomization")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														role: "switch",
														"aria-checked": nativeCustomization,
														"aria-label": t("nativeCustomization"),
														title: t("nativeCustomizationHint"),
														className: LocalRouteCard_module_css_default.routeSwitch,
														onClick: () => editForm(() => setNativeCustomization((value) => !value)),
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: LocalRouteCard_module_css_default.routeSwitchTrack,
															"data-on": nativeCustomization || void 0,
															"aria-hidden": "true",
															children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: LocalRouteCard_module_css_default.routeSwitchThumb })
														})
													})]
												})
											]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: LocalRouteCard_module_css_default.scopeHint,
										children: t("requestCustomizationScope")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: LocalRouteCard_module_css_default.actionsRow,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: LocalRouteCard_module_css_default.saveButton,
												disabled: !headersValid || !bodyValid || savingProvider,
												onClick: handleSaveProvider,
												children: savingProvider ? t("saving") : t("saveParams")
											}),
											providerSaveSuccess && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: LocalRouteCard_module_css_default.successText,
												children: ["✓ ", t("saved")]
											}),
											providerError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: LocalRouteCard_module_css_default.error,
												children: providerError
											})
										]
									})
								]
							})]
						})]
					})
				]
			});
		}
		//#endregion
		//#region src/client/index.ts
		const NS = "dsh-models-plus";
		/**
		* Required services (cordis fiber inject).
		* Injects into slots after ui-settings-models declared extension seats.
		*/
		const inject = [
			"slots",
			"locale",
			"remote",
			"remote.settings"
		];
		/**
		* Register the local-route & provider customization card into the official Models section footer.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			const shell = ctx;
			ctx.effect(() => shell.locale.register(NS, {
				zh,
				en
			}), "dsh-models-plus: local route copy");
			shell.slots.inject("settings.models.footer", () => shell.slots.register({
				name: "settings.models.footer",
				id: "dsh-local-route-footer",
				locale: NS,
				order: 100,
				inject: () => ({ ctx })
			}, LocalRouteCard));
		}
		//#endregion
		exports.LocalRouteCard = LocalRouteCard;
		exports.apply = apply;
		exports.en = en;
		exports.inject = inject;
		exports.zh = zh;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map