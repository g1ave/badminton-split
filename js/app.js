/**
 * 羽账 (Badminton Split) - 主应用交互与三步向导控制器
 */
(function () {
  'use strict';

  const Calc = window.BadmintonCalc;
  const Store = window.BadmintonStorage;
  const Poster = window.BadmintonPoster;

  const TAG_META = {
    male: { label: '男', cls: 'tag-male' },
    female: { label: '女', cls: 'tag-female' },
    beginner: { label: '新手', cls: 'tag-beginner' },
    guest: { label: '嘉宾', cls: 'tag-guest' },
  };
  const TAG_ORDER = ['male', 'female', 'beginner', 'guest'];

  const RULE_OPTIONS = [
    { value: 'normal', label: '正常 AA', desc: '按人数或时长均摊', icon: '⚖️', pillCls: '' },
    { value: 'discount_amount', label: '减免金额', desc: '减免固定元数（如女生减10）', icon: '➖', pillCls: 'rule-active-discount' },
    { value: 'discount_percent', label: '折扣比例', desc: '按折数分摊（如8折）', icon: '🏷️', pillCls: 'rule-active-discount' },
    { value: 'fixed', label: '一口价', desc: '固定金额，不随总价浮动', icon: '📌', pillCls: 'rule-active-fixed' },
    { value: 'free', label: '免单', desc: '本场免费（¥0）', icon: '🎁', pillCls: 'rule-active-free' },
  ];
  const RULE_MAP = Object.fromEntries(RULE_OPTIONS.map((o) => [o.value, o]));

  let state = Store.loadState();
  let activeTab = 'calc';
  let currentStep = 1; // 1: 选球友, 2: 记费用, 3: 结算分享
  let expenseCategory = 'all'; // 'all' | 'court' | 'shuttle' | 'misc'
  let inlineShareTab = 'text'; // 'text' | 'poster'
  let metaExpanded = false;
  let openRulePlayerId = null;

  let activeBillContext = null; // 历史账单弹窗上下文
  let modalPosterDataUrl = '';
  let inlinePosterDataUrl = '';
  let toastTimer = null;

  // ---------- 工具方法 ----------
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function persist() {
    Store.saveState(state);
  }

  function buildPayerOptions(selectedId) {
    const participants = state.draft.participants || [];
    if (participants.length === 0) {
      return '<option value="">无球友</option>';
    }
    const validId = participants.some((p) => p.id === selectedId) ? selectedId : participants[0].id;
    return participants
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${p.id === validId ? 'selected' : ''}>${escapeHtml(
            p.name || '未命名'
          )}</option>`
      )
      .join('');
  }

  function syncPayerDropdownLabels() {
    const participants = state.draft.participants || [];
    const nameMap = new Map(participants.map((p) => [p.id, p.name || '未命名']));
    document.querySelectorAll('select[data-payer-select]').forEach((sel) => {
      Array.from(sel.options).forEach((opt) => {
        if (nameMap.has(opt.value)) {
          opt.textContent = nameMap.get(opt.value);
        }
      });
    });
  }

  function getRuleDesc(ruleType, ruleValue) {
    if (ruleType === 'free') return '免单';
    if (ruleType === 'fixed') return `一口价 ¥${ruleValue || 0}`;
    if (ruleType === 'discount_amount') return `减免 ¥${ruleValue || 0}`;
    if (ruleType === 'discount_percent') return `${ruleValue || 10}折`;
    return '正常 AA';
  }

  function getPlayerShortTags(pr, splitByTime) {
    const tags = [];
    if (splitByTime) tags.push(`${pr.hours}h`);
    const tagMeta = TAG_META[pr.tag];
    if (tagMeta && pr.tag !== 'male') tags.push(tagMeta.label);
    if (pr.ruleType === 'free') tags.push('免单');
    else if (pr.ruleType === 'fixed') tags.push('一口价');
    else if (pr.ruleType === 'discount_amount' && pr.ruleValue > 0) tags.push(`减¥${pr.ruleValue}`);
    else if (pr.ruleType === 'discount_percent' && pr.ruleValue > 0) tags.push(`${pr.ruleValue}折`);
    return tags.join(' · ');
  }

  // ---------- 顶部 Tab 与 三步向导导航 ----------
  function switchTab(tabName) {
    closeRuleDropdown();
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
    document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    const sticky = $('stickyCheckout');
    const stepper = $('wizardStepper');
    const main = $('appMain');
    const headerActions = $('headerActions');

    if (tabName === 'calc') {
      sticky.classList.remove('hidden');
      stepper.classList.remove('hidden');
      main.classList.remove('no-sticky-bar');
      headerActions.classList.remove('hidden');
      renderCalcFull();
    } else {
      sticky.classList.add('hidden');
      stepper.classList.add('hidden');
      main.classList.add('no-sticky-bar');
      headerActions.classList.add('hidden');
      if (tabName === 'history') renderHistory();
      if (tabName === 'settings') renderSettings();
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function goToStep(step, scrollTop = true) {
    closeRuleDropdown();
    const target = Math.max(1, Math.min(3, Number(step) || 1));
    currentStep = target;

    document.querySelectorAll('.wizard-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `step-${currentStep}`);
    });

    document.querySelectorAll('#wizardStepper .step-tab').forEach((btn) => {
      const s = Number(btn.dataset.step);
      btn.classList.toggle('active', s === currentStep);
      btn.classList.toggle('done', s < currentStep);
      btn.setAttribute('aria-selected', s === currentStep ? 'true' : 'false');
    });

    updateStickyBarButtons();

    if (currentStep === 2) {
      // 确保第 2 步的垫付人与指定杂费名单反映第 1 步最新球友
      renderCourts();
      renderShuttles();
      renderMiscs();
      applyExpenseCategoryFilter();
    } else if (currentStep === 3) {
      const result = recalcAndUpdateNumbers();
      renderStep3ShareArea(result);
    }

    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function updateStickyBarButtons() {
    const prevBtn = $('btnPrevStep');
    const saveBtn = $('btnSaveHistory');
    const nextBtn = $('btnNextStep');

    if (currentStep === 1) {
      prevBtn.classList.add('hidden');
      saveBtn.classList.add('hidden');
      nextBtn.textContent = '下一步：记费用 →';
    } else if (currentStep === 2) {
      prevBtn.classList.remove('hidden');
      saveBtn.classList.add('hidden');
      nextBtn.textContent = '下一步：看结算 →';
    } else {
      prevBtn.classList.remove('hidden');
      saveBtn.classList.remove('hidden');
      nextBtn.textContent = inlineShareTab === 'poster' ? '⬇️ 下载账单图' : '📋 复制微信账单';
    }
  }

  function applyExpenseCategoryFilter() {
    document.querySelectorAll('#expenseCategoryTabs .expense-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === expenseCategory);
    });
    document.querySelectorAll('.expense-section').forEach((sec) => {
      const show = expenseCategory === 'all' || sec.dataset.expSection === expenseCategory;
      sec.classList.toggle('hidden', !show);
    });
  }

  // ---------- Tab 1: 算账各步骤渲染 ----------
  function renderSessionMeta() {
    const d = state.draft;
    $('sessionTitle').value = d.title || '';
    $('sessionDate').value = d.date || Store.todayStr();
    $('sessionVenue').value = d.venue || '';
    $('toggleSplitByTime').checked = Boolean(d.splitByTime);
    $('editingBadge').textContent = d.historyId ? '编辑历史' : '当前场次';

    updateMetaSummaryLine();

    $('metaExpandBody').classList.toggle('hidden', !metaExpanded);
    $('metaToggleText').textContent = metaExpanded ? '收起 ▴' : '修改 ▾';

    document.querySelectorAll('#roundingSegmented .segmented-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === (d.roundingMode || 'cent'));
    });
  }

  function updateMetaSummaryLine() {
    const d = state.draft;
    $('metaSummaryTitle').textContent = d.title || '羽毛球活动';
    const subParts = [d.date || Store.todayStr(), d.venue || '未填球馆'].filter(Boolean);
    $('metaSummarySub').textContent = subParts.join(' · ');
  }

  function renderCourts() {
    const list = state.draft.courts || [];
    const container = $('courtList');
    if (list.length === 0) {
      container.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);padding:6px 2px;">暂无场地费，点击右上角“+ 加场地”添加</div>';
      return;
    }

    container.innerHTML = list
      .map((c) => {
        const isFixed = c.mode === 'fixed';
        const cents = Calc.calcCourtItemCents(c);
        return `
          <div class="expense-item" data-court-id="${escapeHtml(c.id)}">
            <div class="expense-item-top">
              <input class="input input-sm" data-field="name" value="${escapeHtml(c.name || '')}" placeholder="如：1号场" style="flex:1;" />
              <div class="segmented" style="width:auto;flex-shrink:0;">
                <button type="button" class="segmented-btn ${!isFixed ? 'active' : ''}" data-action="court-mode" data-mode="hourly">按小时</button>
                <button type="button" class="segmented-btn ${isFixed ? 'active' : ''}" data-action="court-mode" data-mode="fixed">填总价</button>
              </div>
              <button type="button" class="btn-icon" data-action="remove-court" title="删除">✕</button>
            </div>
            ${
              isFixed
                ? `<div class="expense-item-grid cols-2">
                    <div class="field" style="grid-column: span 2;">
                      <label>场地总价 (元)</label>
                      <input class="input input-sm num" type="number" min="0" step="1" data-field="amount" value="${c.amount ?? ''}" placeholder="请输入金额" />
                    </div>
                  </div>`
                : `<div class="expense-item-grid cols-2">
                    <div class="field">
                      <label>时长 (小时)</label>
                      <input class="input input-sm num" type="number" min="0" step="0.5" data-field="hours" value="${c.hours ?? 2}" />
                    </div>
                    <div class="field">
                      <label>单价 (元/小时)</label>
                      <input class="input input-sm num" type="number" min="0" step="1" data-field="unitPrice" value="${c.unitPrice ?? ''}" placeholder="如 80" />
                    </div>
                  </div>`
            }
            <div class="expense-item-footer">
              <div class="payer-picker">
                <span>垫付人</span>
                <select class="select select-sm" data-payer-select data-field="payerId">${buildPayerOptions(c.payerId)}</select>
              </div>
              <span class="item-total-pill num" data-court-subtotal="${escapeHtml(c.id)}">${Calc.formatMoney(
          Calc.fromCents(cents)
        )}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderShuttles() {
    const list = state.draft.shuttles || [];
    const container = $('shuttleList');
    if (list.length === 0) {
      container.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);padding:6px 2px;">暂无用球记录，点击右上角“+ 加用球”添加</div>';
      return;
    }

    container.innerHTML = list
      .map((s) => {
        const res = Calc.calcShuttleItem(s);
        return `
          <div class="expense-item" data-shuttle-id="${escapeHtml(s.id)}">
            <div class="expense-item-top">
              <input class="input input-sm" data-field="name" value="${escapeHtml(s.name || '')}" placeholder="如：亚狮龙5号" style="flex:1;" />
              <span class="unit-hint num" data-shuttle-unit="${escapeHtml(s.id)}">≈¥${res.unitPrice.toFixed(2)}/颗</span>
              <button type="button" class="btn-icon" data-action="remove-shuttle" title="删除">✕</button>
            </div>
            <div class="expense-item-grid">
              <div class="field">
                <label>整桶价 (元)</label>
                <input class="input input-sm num" type="number" min="0" step="1" data-field="tubePrice" value="${s.tubePrice ?? 130}" />
              </div>
              <div class="field">
                <label>每桶 (颗)</label>
                <input class="input input-sm num" type="number" min="1" step="1" data-field="perTube" value="${s.perTube ?? 12}" />
              </div>
              <div class="field">
                <label>用球颗数</label>
                <div class="stepper">
                  <button type="button" data-action="shuttle-step" data-delta="-1">−</button>
                  <input class="num" type="number" min="0" step="1" data-field="usedCount" value="${s.usedCount ?? 0}" />
                  <button type="button" data-action="shuttle-step" data-delta="1">+</button>
                </div>
              </div>
            </div>
            <div class="expense-item-footer">
              <div class="payer-picker">
                <span>带球/垫付</span>
                <select class="select select-sm" data-payer-select data-field="payerId">${buildPayerOptions(s.payerId)}</select>
              </div>
              <span class="item-total-pill num" data-shuttle-subtotal="${escapeHtml(s.id)}">${Calc.formatMoney(
          res.amount
        )}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderMiscs() {
    const list = state.draft.miscs || [];
    const participants = state.draft.participants || [];
    const container = $('miscList');
    if (list.length === 0) {
      container.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);padding:6px 2px;">暂无饮料/杂费，如需分摊水费或教练费可点击“+ 加杂费”</div>';
      return;
    }

    container.innerHTML = list
      .map((m) => {
        const isSelectedScope = m.splitScope === 'selected';
        const selectedSet = new Set(Array.isArray(m.participantIds) ? m.participantIds : []);
        const chipsHtml = isSelectedScope
          ? `<div class="target-chips">
              ${participants
                .map(
                  (p) =>
                    `<button type="button" class="chip ${selectedSet.has(p.id) ? 'selected' : ''}" data-action="toggle-misc-target" data-player-id="${escapeHtml(
                      p.id
                    )}">${selectedSet.has(p.id) ? '✓ ' : ''}${escapeHtml(p.name || '未命名')}</button>`
                )
                .join('')}
            </div>`
          : '';

        return `
          <div class="expense-item" data-misc-id="${escapeHtml(m.id)}">
            <div class="expense-item-top">
              <input class="input input-sm" data-field="name" value="${escapeHtml(m.name || '')}" placeholder="如：矿泉水 / 电解质水" style="flex:1;" />
              <input class="input input-sm num" type="number" min="0" step="1" data-field="amount" value="${m.amount ?? 0}" style="width:92px;" placeholder="金额" />
              <button type="button" class="btn-icon" data-action="remove-misc" title="删除">✕</button>
            </div>
            <div class="expense-item-footer" style="margin-top:0;padding-top:6px;">
              <div class="payer-picker">
                <span>垫付人</span>
                <select class="select select-sm" data-payer-select data-field="payerId">${buildPayerOptions(m.payerId)}</select>
              </div>
              <div class="segmented" style="width:auto;flex-shrink:0;">
                <button type="button" class="segmented-btn ${!isSelectedScope ? 'active' : ''}" data-action="misc-scope" data-scope="all">全体AA</button>
                <button type="button" class="segmented-btn ${isSelectedScope ? 'active' : ''}" data-action="misc-scope" data-scope="selected">指定人</button>
              </div>
            </div>
            ${chipsHtml}
          </div>
        `;
      })
      .join('');
  }

  function renderQuickRosterStrip() {
    const strip = $('quickRosterStrip');
    const roster = state.roster || [];
    if (roster.length === 0) {
      strip.innerHTML = '';
      return;
    }
    const existingNames = new Set((state.draft.participants || []).map((p) => p.name));
    strip.innerHTML =
      '<span class="roster-strip-label">常用：</span>' +
      roster
        .map((r) => {
          const inSession = existingNames.has(r.name);
          const color = r.color || Store.pickColor(r.name);
          return `
            <button type="button" class="chip ${inSession ? 'selected' : ''}" data-action="quick-roster" data-roster-id="${escapeHtml(
            r.id
          )}">
              <span class="chip-avatar" style="background:${color};">${escapeHtml((r.name || '?').slice(0, 1))}</span>
              ${escapeHtml(r.name)}
              ${inSession ? ' ✓' : ''}
            </button>
          `;
        })
        .join('');
  }

  function renderPlayers() {
    const participants = state.draft.participants || [];
    const splitByTime = Boolean(state.draft.splitByTime);
    const container = $('playerList');

    renderQuickRosterStrip();

    if (participants.length === 0) {
      container.innerHTML =
        '<div style="text-align:center;padding:18px 10px;color:var(--text-light);font-size:13px;">还没有参与球友，点上方常用球友或“+ 手动添加”开始</div>';
      return;
    }

    container.innerHTML = participants
      .map((p) => {
        const tagInfo = TAG_META[p.tag] || TAG_META.male;
        const color = Store.pickColor(p.name);
        const ruleType = p.ruleType || 'normal';
        const showRuleVal =
          ruleType === 'discount_amount' || ruleType === 'discount_percent' || ruleType === 'fixed';
        const valUnit =
          ruleType === 'discount_percent' ? '折' : '元';
        const valPrefix =
          ruleType === 'discount_amount' ? '减' : ruleType === 'fixed' ? '¥' : '';

        return `
          <div class="player-card" data-player-id="${escapeHtml(p.id)}">
            <div class="player-row-top">
              <div class="player-identity">
                <div class="avatar" style="background:${color};">${escapeHtml((p.name || '?').slice(0, 1))}</div>
                <input class="player-name-input" data-field="name" value="${escapeHtml(p.name || '')}" placeholder="姓名" />
                <button type="button" class="tag-pill ${tagInfo.cls}" data-action="cycle-tag" title="点击切换标签">${
          tagInfo.label
        }</button>
              </div>
              <div class="player-amount-box">
                <div class="player-should-pay num" data-player-pay="${escapeHtml(p.id)}">¥0.00</div>
                <div class="player-net num" data-player-net="${escapeHtml(p.id)}"></div>
              </div>
            </div>
            <div class="player-controls">
              ${
                splitByTime
                  ? `<div class="stepper" title="参与时长(小时)">
                      <button type="button" data-action="player-hour-step" data-delta="-0.5">−</button>
                      <input class="num" type="number" min="0" step="0.5" data-field="hours" value="${p.hours ?? 2}" />
                      <button type="button" data-action="player-hour-step" data-delta="0.5">+</button>
                    </div>
                    <span style="font-size:11px;color:var(--text-muted);">h</span>`
                  : ''
              }
              <button type="button" class="rule-picker-btn ${(RULE_MAP[ruleType] || RULE_OPTIONS[0]).pillCls} ${
                openRulePlayerId === p.id ? 'open' : ''
              }" data-action="open-rule-menu" aria-haspopup="listbox" aria-expanded="${
                openRulePlayerId === p.id ? 'true' : 'false'
              }">
                <span class="rule-picker-dot"></span>
                <span>${escapeHtml((RULE_MAP[ruleType] || RULE_OPTIONS[0]).label)}</span>
                <svg class="rule-picker-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
              ${
                showRuleVal
                  ? `<label class="rule-val-wrap">
                      <span>${valPrefix}</span>
                      <input class="num" type="number" min="0" step="${
                        ruleType === 'discount_percent' ? '0.5' : '1'
                      }" data-field="ruleValue" value="${p.ruleValue ?? 0}" />
                      <span>${valUnit}</span>
                    </label>`
                  : ''
              }
              <button type="button" class="btn-icon" data-action="remove-player" style="margin-left:auto;" title="移出本次">✕</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  /**
   * 仅重算并更新页面中的金额、步骤条徽章、统计条与结算方案（不重建输入框，不丢焦点）
   */
  function recalcAndUpdateNumbers() {
    const result = Calc.calculateSession(state.draft);

    // 顶部三步向导状态摘要
    $('stepSubPlayers').textContent = `${result.playerResults.length}人`;
    $('stepSubCost').textContent = `¥${result.totalCost % 1 === 0 ? result.totalCost.toFixed(0) : result.totalCost.toFixed(1)}`;
    $('stepSubTransfers').textContent = `${result.transfers.length}笔`;

    // 步骤2 费用分类胶囊小计
    $('expTabAll').textContent = Calc.formatMoney(result.totalCost);
    $('courtSubtotal').textContent = Calc.formatMoney(result.courtTotal);
    $('shuttleSubtotal').textContent = Calc.formatMoney(result.shuttleTotal);
    $('miscSubtotal').textContent = Calc.formatMoney(result.miscTotal);

    result.courtDetails.forEach((c) => {
      const el = document.querySelector(`[data-court-subtotal="${CSS.escape(c.id)}"]`);
      if (el) el.textContent = Calc.formatMoney(c.amount);
    });

    result.shuttleDetails.forEach((s) => {
      const subEl = document.querySelector(`[data-shuttle-subtotal="${CSS.escape(s.id)}"]`);
      if (subEl) subEl.textContent = Calc.formatMoney(s.amount);
      const unitEl = document.querySelector(`[data-shuttle-unit="${CSS.escape(s.id)}"]`);
      if (unitEl) unitEl.textContent = `≈¥${s.unitPrice.toFixed(2)}/颗`;
    });

    // 步骤1 每位球友实时金额
    result.playerResults.forEach((pr) => {
      const payEl = document.querySelector(`[data-player-pay="${CSS.escape(pr.id)}"]`);
      if (payEl) payEl.textContent = Calc.formatMoney(pr.shouldPay);

      const netEl = document.querySelector(`[data-player-net="${CSS.escape(pr.id)}"]`);
      if (netEl) {
        if (pr.paidCents > 0) {
          if (pr.netCents > 0) {
            netEl.textContent = `垫${Calc.formatMoney(pr.paid)} · 应收${Calc.formatMoney(pr.net)}`;
            netEl.className = 'player-net num net-receive';
          } else if (pr.netCents < 0) {
            netEl.textContent = `垫${Calc.formatMoney(pr.paid)} · 需转${Calc.formatMoney(-pr.net)}`;
            netEl.className = 'player-net num net-owe';
          } else {
            netEl.textContent = `垫${Calc.formatMoney(pr.paid)} · 已平账`;
            netEl.className = 'player-net num net-zero';
          }
        } else {
          netEl.textContent = pr.targetedMiscCents > 0 ? `含指定杂费 ¥${pr.targetedMiscAmount.toFixed(2)}` : '';
          netEl.className = 'player-net num net-zero';
        }
      }
    });

    // 步骤3 汇总头卡 + 占比条 + 转账方案 + 个人清单
    $('resultHeroTotal').textContent = Calc.formatMoney(result.totalCost);
    $('resultHeroCount').textContent = `${result.playerResults.length}人`;
    $('resultHeroAvg').textContent = `¥${result.averagePerPerson.toFixed(1)}`;

    const warnEl = $('calcWarnings');
    warnEl.innerHTML = result.warnings.map((w) => `<div class="alert-box">⚠️ ${escapeHtml(w)}</div>`).join('');

    const total = result.totalCostCents || 1;
    $('barCourt').style.width = `${(result.courtTotalCents / total) * 100}%`;
    $('barShuttle').style.width = `${(result.shuttleTotalCents / total) * 100}%`;
    $('barMisc').style.width = `${(result.miscTotalCents / total) * 100}%`;
    $('legendCourt').textContent = Calc.formatMoney(result.courtTotal);
    $('legendShuttle').textContent = Calc.formatMoney(result.shuttleTotal);
    $('legendMisc').textContent = Calc.formatMoney(result.miscTotal);

    $('transferCountBadge').textContent = `${result.transfers.length} 笔转账`;
    const transferEl = $('transferPreview');
    if (result.transfers.length > 0) {
      transferEl.innerHTML = `<div class="transfer-list">${result.transfers
        .map(
          (t) => `
          <div class="transfer-row">
            <div class="transfer-names">
              <span>${escapeHtml(t.fromName)}</span>
              <span class="transfer-arrow">→</span>
              <span>${escapeHtml(t.toName)}</span>
            </div>
            <div class="transfer-amount num">${Calc.formatMoney(t.amount)}</div>
          </div>
        `
        )
        .join('')}</div>`;
    } else if (result.totalCostCents > 0 && result.playerResults.length > 0) {
      transferEl.innerHTML =
        '<div class="info-box" style="margin-top:0;">✅ 账目已全部结清，无需额外转账</div>';
    } else {
      transferEl.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);text-align:center;padding:8px 0;">录入球友与费用后自动生成最优转账方案</div>';
    }

    // 步骤3 个人分摊明细
    const summaryEl = $('resultPlayerSummary');
    if (result.playerResults.length === 0) {
      summaryEl.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);text-align:center;padding:8px 0;">请先在第 1 步添加参与球友</div>';
    } else {
      summaryEl.innerHTML = result.playerResults
        .map((pr) => {
          const color = Store.pickColor(pr.name);
          const tags = getPlayerShortTags(pr, state.draft.splitByTime);
          let netHtml = '';
          if (pr.paidCents > 0) {
            if (pr.netCents > 0) {
              netHtml = `<div class="player-net num net-receive">已垫¥${pr.paid.toFixed(2)} · 应收¥${pr.net.toFixed(2)}</div>`;
            } else if (pr.netCents < 0) {
              netHtml = `<div class="player-net num net-owe">已垫¥${pr.paid.toFixed(2)} · 需转¥${(-pr.net).toFixed(2)}</div>`;
            } else {
              netHtml = `<div class="player-net num net-zero">已垫¥${pr.paid.toFixed(2)} · 已结清</div>`;
            }
          }
          return `
            <div class="result-player-row">
              <div class="result-player-left">
                <div class="avatar" style="background:${color};width:28px;height:28px;font-size:12px;">${escapeHtml(
            (pr.name || '?').slice(0, 1)
          )}</div>
                <div>
                  <div style="font-weight:700;font-size:14px;">${escapeHtml(pr.name)}</div>
                  ${tags ? `<div class="result-player-meta">${escapeHtml(tags)}</div>` : ''}
                </div>
              </div>
              <div class="player-amount-box">
                <div class="player-should-pay num">${Calc.formatMoney(pr.shouldPay)}</div>
                ${netHtml}
              </div>
            </div>
          `;
        })
        .join('');
    }

    // 取整结余提示
    const roundInfoEl = $('roundingInfo');
    if (result.roundingDeltaCents !== 0) {
      const msg =
        result.roundingDeltaCents > 0
          ? `💡 当前取整结余 +${Calc.formatMoney(result.roundingDelta)}，归集至主要垫付人（可作群费）`
          : `💡 当前取整差额 ${Calc.formatMoney(result.roundingDelta)}`;
      roundInfoEl.innerHTML = `<div class="info-box">${msg}</div>`;
    } else {
      roundInfoEl.innerHTML = '';
    }

    // 底部悬浮栏
    $('stickyTotal').textContent = Calc.formatMoney(result.totalCost);
    $('stickyMeta').textContent = `${result.playerResults.length}人 · 人均${Calc.formatMoney(
      result.averagePerPerson
    )}`;

    if (currentStep === 3) {
      updateInlineBillText(result);
    }

    return result;
  }

  function updateInlineBillText(result) {
    const r = result || Calc.calculateSession(state.draft);
    const compact = $('inlineCompactText').checked;
    $('inlineBillTextArea').value = Calc.formatWeChatBill(state.draft, r, { compact });
  }

  function updateInlineQrHint() {
    const hasWx = Boolean(state.settings.wechatQrDataUrl);
    const hasAli = Boolean(state.settings.alipayQrDataUrl);
    const parts = [];
    if (hasWx) parts.push('微信');
    if (hasAli) parts.push('支付宝');
    $('inlinePosterQrHint').textContent =
      parts.length > 0 ? `已上传：${parts.join(' + ')}收款码` : '尚未上传收款码，可在下方快速贴图';
  }

  async function refreshInlinePoster(result) {
    const r = result || Calc.calculateSession(state.draft);
    updateInlineQrHint();
    const res = await Poster.renderPoster(state.draft, r, {
      theme: state.settings.posterTheme || 'court',
      includeQr: Boolean(state.settings.includeQrInPoster),
      wechatQrDataUrl: state.settings.wechatQrDataUrl,
      alipayQrDataUrl: state.settings.alipayQrDataUrl,
    });
    inlinePosterDataUrl = res.dataUrl;
    $('inlinePosterImg').src = res.dataUrl;
  }

  function renderStep3ShareArea(result) {
    $('inlineTogglePosterQr').checked = Boolean(state.settings.includeQrInPoster);
    document.querySelectorAll('#inlineThemePills .theme-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === (state.settings.posterTheme || 'court'));
    });
    updateInlineBillText(result);
    updateInlineQrHint();
    if (inlineShareTab === 'poster') {
      refreshInlinePoster(result);
    }
  }

  function renderCalcFull() {
    renderSessionMeta();
    renderPlayers();
    renderCourts();
    renderShuttles();
    renderMiscs();
    applyExpenseCategoryFilter();
    const res = recalcAndUpdateNumbers();
    goToStep(currentStep, false);
    if (currentStep === 3) {
      renderStep3ShareArea(res);
    }
  }

  // ---------- 存入历史 ----------
  function saveSessionToHistory(sessionObj) {
    const s = sessionObj || state.draft;
    const result = Calc.calculateSession(s);
    if (result.playerResults.length === 0) {
      showToast('请先添加至少 1 位参与球友');
      return false;
    }

    const deepSession = JSON.parse(JSON.stringify(s));
    const recordId = deepSession.historyId || Store.uid('hist');
    deepSession.historyId = recordId;

    const record = {
      id: recordId,
      savedAt: new Date().toISOString(),
      session: deepSession,
      result,
    };

    const existingIdx = state.history.findIndex((h) => h.id === recordId);
    if (existingIdx >= 0) {
      state.history[existingIdx] = record;
    } else {
      state.history.unshift(record);
    }

    if (s === state.draft) {
      state.draft.historyId = recordId;
      $('editingBadge').textContent = '已存历史';
    }

    persist();
    showToast(existingIdx >= 0 ? '已更新历史账单' : '已保存到历史账单');
    return true;
  }

  // ---------- Tab 2: 历史账单渲染 ----------
  function renderHistory() {
    const history = state.history || [];
    const totalSessions = history.length;
    const totalSpend = history.reduce((sum, h) => sum + (h.result ? h.result.totalCost : 0), 0);
    const totalShuttles = history.reduce((sum, h) => sum + (h.result ? h.result.totalShuttleCount || 0 : 0), 0);

    $('historyStats').innerHTML = `
      <div class="stat-card">
        <div class="stat-num num">${totalSessions}</div>
        <div class="stat-label">累计场次</div>
      </div>
      <div class="stat-card">
        <div class="stat-num num">¥${totalSpend.toFixed(0)}</div>
        <div class="stat-label">累计费用</div>
      </div>
      <div class="stat-card">
        <div class="stat-num num">${totalShuttles}</div>
        <div class="stat-label">累计用球(颗)</div>
      </div>
    `;

    const container = $('historyList');
    if (history.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">🏸</div>
          <div style="font-weight:700;color:var(--text-body);margin-bottom:4px;">还没有保存过历史账单</div>
          <div style="font-size:12px;">在「结算分享」页点击“存历史”，即可在这里追踪每位球友的收款状态。</div>
        </div>
      `;
      return;
    }

    container.innerHTML = history
      .map((item) => {
        const s = item.session;
        const r = Calc.calculateSession(s);
        const settledCount = s.participants.filter((p) => p.settled).length;
        const totalPlayers = s.participants.length;
        return `
          <div class="history-card" data-history-id="${escapeHtml(item.id)}">
            <div class="history-head">
              <div>
                <div class="history-title">${escapeHtml(s.title || '羽毛球活动')}</div>
                <div class="history-meta">${escapeHtml(s.date || '')}${s.venue ? ` · ${escapeHtml(s.venue)}` : ''} · ${totalPlayers}人</div>
              </div>
              <div>
                <div class="history-total num">${Calc.formatMoney(r.totalCost)}</div>
                <div class="history-meta" style="text-align:right;">收款 ${settledCount}/${totalPlayers}</div>
              </div>
            </div>

            <div class="history-players">
              ${r.playerResults
                .map((pr) => {
                  const pObj = s.participants.find((x) => x.id === pr.id);
                  const isSettled = Boolean(pObj && pObj.settled);
                  return `
                    <button type="button" class="settle-pill ${isSettled ? 'settled' : ''}" data-action="toggle-history-settled" data-player-id="${escapeHtml(
                    pr.id
                  )}" title="点击切换已收款状态">
                      ${isSettled ? '✓' : '○'} ${escapeHtml(pr.name)} ¥${pr.shouldPay.toFixed(1)}
                    </button>
                  `;
                })
                .join('')}
            </div>

            <div class="history-actions">
              <button type="button" class="btn btn-primary btn-xs" data-action="history-bill">分享账单</button>
              <button type="button" class="btn btn-soft btn-xs" data-action="history-reuse">复用开新局</button>
              <button type="button" class="btn btn-outline btn-xs" data-action="history-edit">编辑</button>
              <button type="button" class="btn btn-danger-soft btn-xs" data-action="history-delete" style="margin-left:auto;">删除</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ---------- Tab 3: 球友与设置渲染 ----------
  function renderQrBoxes() {
    const s = state.settings;
    $('wechatQrBox').innerHTML = s.wechatQrDataUrl
      ? `<img class="qr-preview" src="${s.wechatQrDataUrl}" alt="微信收款码" />`
      : '<div class="qr-placeholder"><span>📷</span><span>未上传</span></div>';
    $('alipayQrBox').innerHTML = s.alipayQrDataUrl
      ? `<img class="qr-preview" src="${s.alipayQrDataUrl}" alt="支付宝收款码" />`
      : '<div class="qr-placeholder"><span>📷</span><span>未上传</span></div>';
  }

  function renderSettings() {
    const rosterContainer = $('rosterSettingsList');
    const roster = state.roster || [];
    if (roster.length === 0) {
      rosterContainer.innerHTML =
        '<div style="font-size:12px;color:var(--text-light);padding:6px 0;">暂无常用球友，点击右上角添加</div>';
    } else {
      rosterContainer.innerHTML = roster
        .map((r) => {
          const tagInfo = TAG_META[r.tag] || TAG_META.male;
          const color = r.color || Store.pickColor(r.name);
          return `
            <div class="roster-row" data-roster-id="${escapeHtml(r.id)}">
              <div class="roster-row-info">
                <div class="avatar" style="background:${color};">${escapeHtml((r.name || '?').slice(0, 1))}</div>
                <div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span style="font-weight:700;">${escapeHtml(r.name)}</span>
                    <span class="tag-pill ${tagInfo.cls}" style="cursor:default;">${tagInfo.label}</span>
                  </div>
                  <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">默认规则：${escapeHtml(
                    getRuleDesc(r.defaultRuleType, r.defaultRuleValue)
                  )}</div>
                </div>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-outline btn-xs" data-action="edit-roster">编辑</button>
                <button type="button" class="btn btn-danger-soft btn-xs" data-action="delete-roster">删除</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    renderQrBoxes();

    const s = state.settings;
    $('setDefaultVenue').value = s.defaultVenue || '';
    $('setCourtHourly').value = s.defaultCourtHourly === '' || s.defaultCourtHourly == null ? '' : s.defaultCourtHourly;
    $('setDuration').value = s.defaultDuration ?? 2;
    $('setShuttleName').value = s.defaultShuttleName || '';
    $('setShuttlePrice').value = s.defaultShuttleTubePrice ?? 130;
    $('setShuttlePerTube').value = s.defaultShuttlePerTube ?? 12;
    $('setFemaleDiscount').value = s.femaleDiscountValue ?? 10;
  }

  // ---------- 历史账单分享弹窗 ----------
  function openBillModal(sessionObj) {
    const s = sessionObj || state.draft;
    const r = Calc.calculateSession(s);
    if (r.playerResults.length === 0) {
      showToast('该记录无参与球友');
      return;
    }
    activeBillContext = { session: s, result: r };

    $('togglePosterQr').checked = Boolean(state.settings.includeQrInPoster);
    document.querySelectorAll('#posterThemePills .theme-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === (state.settings.posterTheme || 'court'));
    });

    updateModalBillText();
    updateModalQrHint();
    $('billModal').classList.add('open');

    if (!$('billPosterPane').classList.contains('hidden')) {
      refreshModalPoster();
    }
  }

  function updateModalBillText() {
    if (!activeBillContext) return;
    const compact = $('toggleCompactText').checked;
    $('billTextArea').value = Calc.formatWeChatBill(activeBillContext.session, activeBillContext.result, {
      compact,
    });
  }

  function updateModalQrHint() {
    const hasWx = Boolean(state.settings.wechatQrDataUrl);
    const hasAli = Boolean(state.settings.alipayQrDataUrl);
    const parts = [];
    if (hasWx) parts.push('微信');
    if (hasAli) parts.push('支付宝');
    $('posterQrHint').textContent =
      parts.length > 0 ? `已上传：${parts.join(' + ')}收款码` : '尚未上传收款码，可在下方快速贴图';
  }

  async function refreshModalPoster() {
    if (!activeBillContext) return;
    updateModalQrHint();
    const res = await Poster.renderPoster(activeBillContext.session, activeBillContext.result, {
      theme: state.settings.posterTheme || 'court',
      includeQr: Boolean(state.settings.includeQrInPoster),
      wechatQrDataUrl: state.settings.wechatQrDataUrl,
      alipayQrDataUrl: state.settings.alipayQrDataUrl,
    });
    modalPosterDataUrl = res.dataUrl;
    $('posterPreviewImg').src = res.dataUrl;
  }

  async function copyTextSafe(text, fallbackTextareaId) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}

    try {
      const ta = $(fallbackTextareaId);
      if (ta) {
        ta.focus();
        ta.select();
        return document.execCommand('copy');
      }
    } catch (_) {}
    return false;
  }

  // ---------- 常用球友 Modal ----------
  function openRosterModal(rosterItem) {
    const isEdit = Boolean(rosterItem);
    $('rosterModalTitle').textContent = isEdit ? '编辑常用球友' : '新增常用球友';
    $('rosterEditId').value = isEdit ? rosterItem.id : '';
    $('rosterName').value = isEdit ? rosterItem.name : '';
    $('rosterTag').value = isEdit ? rosterItem.tag || 'male' : 'male';
    $('rosterRuleType').value = isEdit ? rosterItem.defaultRuleType || 'normal' : 'normal';
    $('rosterRuleValue').value = isEdit ? rosterItem.defaultRuleValue ?? 0 : 0;
    syncRosterRuleValueField();
    $('rosterModal').classList.add('open');
  }

  function syncRosterRuleValueField() {
    const rt = $('rosterRuleType').value;
    const field = $('rosterRuleValueField');
    const label = $('rosterRuleValueLabel');
    if (rt === 'normal' || rt === 'free') {
      field.classList.add('hidden');
    } else {
      field.classList.remove('hidden');
      if (rt === 'discount_amount') label.textContent = '减免金额 (元)';
      else if (rt === 'discount_percent') label.textContent = '折扣 (如填 8 表示 8 折)';
      else if (rt === 'fixed') label.textContent = '固定一口价 (元)';
    }
  }

  // ---------- 自定义规则下拉菜单 ----------
  function closeRuleDropdown() {
    const menu = $('ruleDropdownMenu');
    if (!menu) return;
    menu.classList.remove('open', 'flip-up');
    menu.setAttribute('aria-hidden', 'true');
    openRulePlayerId = null;
    document.querySelectorAll('.rule-picker-btn.open').forEach((b) => {
      b.classList.remove('open');
      b.setAttribute('aria-expanded', 'false');
    });
  }

  function openRuleDropdown(playerId, anchorBtn) {
    const menu = $('ruleDropdownMenu');
    if (!menu || !anchorBtn) return;

    if (openRulePlayerId === playerId && menu.classList.contains('open')) {
      closeRuleDropdown();
      return;
    }

    const player = state.draft.participants.find((x) => x.id === playerId);
    if (!player) return;

    closeRuleDropdown();
    openRulePlayerId = playerId;
    anchorBtn.classList.add('open');
    anchorBtn.setAttribute('aria-expanded', 'true');

    const currentRule = player.ruleType || 'normal';
    menu.innerHTML = RULE_OPTIONS.map((opt) => {
      const selected = opt.value === currentRule;
      return `
        <button type="button" class="dropdown-option ${selected ? 'selected' : ''}" role="option" aria-selected="${
        selected ? 'true' : 'false'
      }" data-rule-value="${opt.value}">
          <span class="dropdown-option-main">
            <span class="dropdown-option-icon">${opt.icon}</span>
            <span>
              <div class="dropdown-option-title">${escapeHtml(opt.label)}</div>
              <div class="dropdown-option-desc">${escapeHtml(opt.desc)}</div>
            </span>
          </span>
          ${selected ? '<span class="dropdown-option-check">✓</span>' : ''}
        </button>
      `;
    }).join('');

    menu.style.visibility = 'hidden';
    menu.classList.add('open');
    menu.setAttribute('aria-hidden', 'false');

    const rect = anchorBtn.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = rect.left;
    if (left + menuRect.width > vw - 12) {
      left = Math.max(12, vw - menuRect.width - 12);
    }

    const spaceBelow = vh - rect.bottom - 126; // 留出底部操作条与导航栏空间
    let top;
    if (spaceBelow < menuRect.height && rect.top > menuRect.height + 70) {
      top = rect.top - menuRect.height - 6;
      menu.classList.add('flip-up');
    } else {
      top = rect.bottom + 6;
      menu.classList.remove('flip-up');
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = 'visible';
  }

  function applyPlayerRule(playerId, ruleType) {
    const p = state.draft.participants.find((x) => x.id === playerId);
    if (!p) return;
    p.ruleType = ruleType;
    if (p.ruleType === 'discount_amount' && !p.ruleValue) {
      p.ruleValue = state.settings.femaleDiscountValue || 10;
    } else if (p.ruleType === 'discount_percent' && (!p.ruleValue || p.ruleValue >= 10)) {
      p.ruleValue = 8;
    } else if (p.ruleType === 'fixed' && !p.ruleValue) {
      p.ruleValue = 30;
    } else if (p.ruleType === 'normal' || p.ruleType === 'free') {
      p.ruleValue = 0;
    }
    closeRuleDropdown();
    persist();
    renderPlayers();
    recalcAndUpdateNumbers();
  }

  // ---------- 二维码上传处理 ----------
  async function handleQrUpload(file, type, refreshTarget = 'none') {
    if (!file) return;
    try {
      const dataUrl = await Store.compressImageFile(file, 440);
      if (type === 'wechat') state.settings.wechatQrDataUrl = dataUrl;
      else state.settings.alipayQrDataUrl = dataUrl;
      state.settings.includeQrInPoster = true;
      persist();
      renderQrBoxes();
      showToast(type === 'wechat' ? '已保存微信收款码' : '已保存支付宝收款码');
      if (refreshTarget === 'inline') {
        $('inlineTogglePosterQr').checked = true;
        refreshInlinePoster();
      } else if (refreshTarget === 'modal') {
        $('togglePosterQr').checked = true;
        refreshModalPoster();
      }
    } catch (err) {
      showToast(err.message || '图片处理失败');
    }
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    // 底部导航
    document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 顶部三步向导点击跳转
    $('wizardStepper').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-step]');
      if (!btn) return;
      goToStep(Number(btn.dataset.step));
    });

    // 底部悬浮步进按钮
    $('btnPrevStep').addEventListener('click', () => {
      if (currentStep > 1) goToStep(currentStep - 1);
    });

    $('btnNextStep').addEventListener('click', async () => {
      if (currentStep === 1) {
        if (!state.draft.participants || state.draft.participants.length === 0) {
          showToast('请先添加至少 1 位参与球友');
          return;
        }
        goToStep(2);
      } else if (currentStep === 2) {
        goToStep(3);
      } else {
        // 第 3 步主按钮：根据当前选中的分享方式直接复制或下载
        if (inlineShareTab === 'poster') {
          if (!inlinePosterDataUrl) await refreshInlinePoster();
          const title = (state.draft.title || '羽毛球账单').replace(/[\\/:*?"<>|]/g, '');
          const date = state.draft.date || Store.todayStr();
          Poster.downloadPoster(inlinePosterDataUrl, `${title}_${date}.png`);
          showToast('已开始下载高清账单图片');
        } else {
          const ok = await copyTextSafe($('inlineBillTextArea').value, 'inlineBillTextArea');
          showToast(ok ? '✅ 已复制微信文字账单，快去群里粘贴吧' : '复制失败，请长按文本框手动复制');
        }
      }
    });

    $('btnSaveHistory').addEventListener('click', () => saveSessionToHistory(state.draft));

    // 顶部操作：新建一场 / 示例
    $('btnNewSession').addEventListener('click', () => {
      state.draft = Store.createEmptySession(state.settings);
      metaExpanded = true;
      currentStep = 1;
      persist();
      renderCalcFull();
      showToast('已创建新的空白场次');
    });

    $('btnLoadSample').addEventListener('click', () => {
      state.draft = Store.createSampleSession(state.settings);
      metaExpanded = false;
      currentStep = 1;
      persist();
      renderCalcFull();
      showToast('已载入多规则示例场次');
    });

    // 活动信息折叠条
    $('metaSummaryToggle').addEventListener('click', () => {
      metaExpanded = !metaExpanded;
      $('metaExpandBody').classList.toggle('hidden', !metaExpanded);
      $('metaToggleText').textContent = metaExpanded ? '收起 ▴' : '修改 ▾';
    });

    // 场次信息编辑
    $('sessionTitle').addEventListener('input', (e) => {
      state.draft.title = e.target.value;
      updateMetaSummaryLine();
      persist();
    });
    $('sessionDate').addEventListener('change', (e) => {
      state.draft.date = e.target.value;
      updateMetaSummaryLine();
      persist();
    });
    $('sessionVenue').addEventListener('input', (e) => {
      state.draft.venue = e.target.value;
      updateMetaSummaryLine();
      persist();
    });
    $('toggleSplitByTime').addEventListener('change', (e) => {
      state.draft.splitByTime = e.target.checked;
      persist();
      renderPlayers();
      recalcAndUpdateNumbers();
    });

    // 第 3 步取整方式切换
    $('roundingSegmented').addEventListener('click', (e) => {
      const btn = e.target.closest('.segmented-btn');
      if (!btn) return;
      state.draft.roundingMode = btn.dataset.mode;
      persist();
      renderSessionMeta();
      const res = recalcAndUpdateNumbers();
      if (currentStep === 3 && inlineShareTab === 'poster') {
        refreshInlinePoster(res);
      }
    });

    // 第 3 步“调整规则”跳回第 1 步
    $('btnJumpEditPlayers').addEventListener('click', () => goToStep(1));

    // 第 2 步费用分类筛选
    $('expenseCategoryTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      expenseCategory = btn.dataset.cat;
      applyExpenseCategoryFilter();
    });

    // 添加费用项
    $('btnAddCourt').addEventListener('click', () => {
      const idx = (state.draft.courts || []).length + 1;
      const defaultPayer = state.draft.participants[0] ? state.draft.participants[0].id : '';
      const defaultHourly = state.settings.defaultCourtHourly;
      const hasHourly = defaultHourly !== '' && defaultHourly != null && Number(defaultHourly) > 0;
      const hrs = state.settings.defaultDuration || 2;
      state.draft.courts.push({
        id: Store.uid('c'),
        name: `${idx}号场`,
        mode: 'hourly',
        hours: hrs,
        unitPrice: hasHourly ? Number(defaultHourly) : '',
        amount: hasHourly ? Calc.round2(hrs * Number(defaultHourly)) : '',
        payerId: defaultPayer,
      });
      persist();
      renderCourts();
      recalcAndUpdateNumbers();
    });

    $('btnAddShuttle').addEventListener('click', () => {
      const defaultPayer = state.draft.participants[0] ? state.draft.participants[0].id : '';
      state.draft.shuttles.push({
        id: Store.uid('sh'),
        name: state.settings.defaultShuttleName || '亚狮龙5号',
        tubePrice: state.settings.defaultShuttleTubePrice || 130,
        perTube: state.settings.defaultShuttlePerTube || 12,
        usedCount: 6,
        payerId: defaultPayer,
      });
      persist();
      renderShuttles();
      recalcAndUpdateNumbers();
    });

    $('btnAddMisc').addEventListener('click', () => {
      const defaultPayer = state.draft.participants[0] ? state.draft.participants[0].id : '';
      state.draft.miscs.push({
        id: Store.uid('m'),
        name: '矿泉水',
        amount: 20,
        payerId: defaultPayer,
        splitScope: 'all',
        participantIds: [],
      });
      persist();
      renderMiscs();
      recalcAndUpdateNumbers();
    });

    // 场地费事件委托
    $('courtList').addEventListener('input', (e) => {
      const itemEl = e.target.closest('[data-court-id]');
      if (!itemEl) return;
      const item = state.draft.courts.find((c) => c.id === itemEl.dataset.courtId);
      if (!item) return;
      const field = e.target.dataset.field;
      if (!field) return;
      item[field] = field === 'name' || field === 'payerId' ? e.target.value : Number(e.target.value || 0);
      if (field === 'hours' || field === 'unitPrice') {
        item.amount = Calc.round2((item.hours || 0) * (item.unitPrice || 0));
      }
      persist();
      recalcAndUpdateNumbers();
    });

    $('courtList').addEventListener('change', (e) => {
      if (e.target.dataset.field === 'payerId') {
        const itemEl = e.target.closest('[data-court-id]');
        const item = itemEl && state.draft.courts.find((c) => c.id === itemEl.dataset.courtId);
        if (item) {
          item.payerId = e.target.value;
          persist();
          recalcAndUpdateNumbers();
        }
      }
    });

    $('courtList').addEventListener('click', (e) => {
      const itemEl = e.target.closest('[data-court-id]');
      if (!itemEl) return;
      const id = itemEl.dataset.courtId;
      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;

      if (actionBtn.dataset.action === 'remove-court') {
        state.draft.courts = state.draft.courts.filter((c) => c.id !== id);
        persist();
        renderCourts();
        recalcAndUpdateNumbers();
      } else if (actionBtn.dataset.action === 'court-mode') {
        const item = state.draft.courts.find((c) => c.id === id);
        if (item) {
          item.mode = actionBtn.dataset.mode;
          if (item.mode === 'fixed' && !item.amount && item.unitPrice) {
            item.amount = Calc.round2((item.hours || 2) * Number(item.unitPrice));
          }
          persist();
          renderCourts();
          recalcAndUpdateNumbers();
        }
      }
    });

    // 羽毛球费事件委托
    $('shuttleList').addEventListener('input', (e) => {
      const itemEl = e.target.closest('[data-shuttle-id]');
      if (!itemEl) return;
      const item = state.draft.shuttles.find((s) => s.id === itemEl.dataset.shuttleId);
      if (!item) return;
      const field = e.target.dataset.field;
      if (!field) return;
      item[field] = field === 'name' || field === 'payerId' ? e.target.value : Number(e.target.value || 0);
      persist();
      recalcAndUpdateNumbers();
    });

    $('shuttleList').addEventListener('change', (e) => {
      if (e.target.dataset.field === 'payerId') {
        const itemEl = e.target.closest('[data-shuttle-id]');
        const item = itemEl && state.draft.shuttles.find((s) => s.id === itemEl.dataset.shuttleId);
        if (item) {
          item.payerId = e.target.value;
          persist();
          recalcAndUpdateNumbers();
        }
      }
    });

    $('shuttleList').addEventListener('click', (e) => {
      const itemEl = e.target.closest('[data-shuttle-id]');
      if (!itemEl) return;
      const id = itemEl.dataset.shuttleId;
      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;

      if (actionBtn.dataset.action === 'remove-shuttle') {
        state.draft.shuttles = state.draft.shuttles.filter((s) => s.id !== id);
        persist();
        renderShuttles();
        recalcAndUpdateNumbers();
      } else if (actionBtn.dataset.action === 'shuttle-step') {
        const item = state.draft.shuttles.find((s) => s.id === id);
        if (item) {
          const delta = Number(actionBtn.dataset.delta || 0);
          item.usedCount = Math.max(0, Number(item.usedCount || 0) + delta);
          persist();
          renderShuttles();
          recalcAndUpdateNumbers();
        }
      }
    });

    // 杂费事件委托
    $('miscList').addEventListener('input', (e) => {
      const itemEl = e.target.closest('[data-misc-id]');
      if (!itemEl) return;
      const item = state.draft.miscs.find((m) => m.id === itemEl.dataset.miscId);
      if (!item) return;
      const field = e.target.dataset.field;
      if (!field) return;
      item[field] = field === 'name' || field === 'payerId' ? e.target.value : Number(e.target.value || 0);
      persist();
      recalcAndUpdateNumbers();
    });

    $('miscList').addEventListener('change', (e) => {
      if (e.target.dataset.field === 'payerId') {
        const itemEl = e.target.closest('[data-misc-id]');
        const item = itemEl && state.draft.miscs.find((m) => m.id === itemEl.dataset.miscId);
        if (item) {
          item.payerId = e.target.value;
          persist();
          recalcAndUpdateNumbers();
        }
      }
    });

    $('miscList').addEventListener('click', (e) => {
      const itemEl = e.target.closest('[data-misc-id]');
      if (!itemEl) return;
      const id = itemEl.dataset.miscId;
      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;

      const item = state.draft.miscs.find((m) => m.id === id);
      if (!item) return;

      if (actionBtn.dataset.action === 'remove-misc') {
        state.draft.miscs = state.draft.miscs.filter((m) => m.id !== id);
        persist();
        renderMiscs();
        recalcAndUpdateNumbers();
      } else if (actionBtn.dataset.action === 'misc-scope') {
        item.splitScope = actionBtn.dataset.scope;
        if (item.splitScope === 'selected' && (!item.participantIds || item.participantIds.length === 0)) {
          item.participantIds = state.draft.participants.map((p) => p.id);
        }
        persist();
        renderMiscs();
        recalcAndUpdateNumbers();
      } else if (actionBtn.dataset.action === 'toggle-misc-target') {
        const pid = actionBtn.dataset.playerId;
        const set = new Set(item.participantIds || []);
        if (set.has(pid)) set.delete(pid);
        else set.add(pid);
        item.participantIds = Array.from(set);
        persist();
        renderMiscs();
        recalcAndUpdateNumbers();
      }
    });

    // 常用球友快捷点选
    $('quickRosterStrip').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="quick-roster"]');
      if (!btn) return;
      const r = state.roster.find((x) => x.id === btn.dataset.rosterId);
      if (!r) return;

      const existingIdx = state.draft.participants.findIndex((p) => p.name === r.name);
      if (existingIdx >= 0) {
        state.draft.participants.splice(existingIdx, 1);
      } else {
        state.draft.participants.push({
          id: Store.uid('p'),
          name: r.name,
          tag: r.tag || 'male',
          hours: state.draft.defaultDuration || state.settings.defaultDuration || 2,
          ruleType: r.defaultRuleType || 'normal',
          ruleValue: r.defaultRuleValue || 0,
          note: '',
          settled: false,
        });
      }
      persist();
      renderPlayers();
      recalcAndUpdateNumbers();
    });

    // 球友列表事件委托
    $('playerList').addEventListener('input', (e) => {
      const card = e.target.closest('[data-player-id]');
      if (!card) return;
      const p = state.draft.participants.find((x) => x.id === card.dataset.playerId);
      if (!p) return;
      const field = e.target.dataset.field;
      if (!field) return;

      if (field === 'name') {
        p.name = e.target.value;
        const avatarEl = card.querySelector('.avatar');
        if (avatarEl) {
          avatarEl.textContent = (p.name || '?').slice(0, 1);
          avatarEl.style.background = Store.pickColor(p.name);
        }
        syncPayerDropdownLabels();
        renderQuickRosterStrip();
      } else if (field === 'hours' || field === 'ruleValue') {
        p[field] = Number(e.target.value || 0);
      }
      persist();
      recalcAndUpdateNumbers();
    });

    // 自定义规则下拉菜单交互
    $('ruleDropdownMenu').addEventListener('click', (e) => {
      const optBtn = e.target.closest('[data-rule-value]');
      if (!optBtn || !openRulePlayerId) return;
      applyPlayerRule(openRulePlayerId, optBtn.dataset.ruleValue);
    });

    document.addEventListener('click', (e) => {
      if (!openRulePlayerId) return;
      if (e.target.closest('#ruleDropdownMenu') || e.target.closest('[data-action="open-rule-menu"]')) {
        return;
      }
      closeRuleDropdown();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && openRulePlayerId) closeRuleDropdown();
    });

    window.addEventListener('scroll', () => {
      if (openRulePlayerId) closeRuleDropdown();
    }, { passive: true });

    $('playerList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-player-id]');
      if (!card) return;
      const pid = card.dataset.playerId;
      const p = state.draft.participants.find((x) => x.id === pid);
      if (!p) return;
      const btn = e.target.closest('[data-action]');
      if (!btn) return;

      const action = btn.dataset.action;
      if (action === 'open-rule-menu') {
        openRuleDropdown(pid, btn);
      } else if (action === 'cycle-tag') {
        const curIdx = TAG_ORDER.indexOf(p.tag || 'male');
        p.tag = TAG_ORDER[(curIdx + 1) % TAG_ORDER.length];
        persist();
        renderPlayers();
        recalcAndUpdateNumbers();
      } else if (action === 'player-hour-step') {
        const delta = Number(btn.dataset.delta || 0);
        p.hours = Math.max(0, Calc.round2(Number(p.hours || 0) + delta));
        persist();
        renderPlayers();
        recalcAndUpdateNumbers();
      } else if (action === 'remove-player') {
        state.draft.participants = state.draft.participants.filter((x) => x.id !== pid);
        persist();
        renderPlayers();
        recalcAndUpdateNumbers();
      }
    });

    // 添加球友 / 女生统一减免 / 微信接龙
    $('btnAddPlayer').addEventListener('click', () => {
      const n = state.draft.participants.length + 1;
      state.draft.participants.push({
        id: Store.uid('p'),
        name: `球友${n}`,
        tag: 'male',
        hours: state.draft.defaultDuration || state.settings.defaultDuration || 2,
        ruleType: 'normal',
        ruleValue: 0,
        note: '',
        settled: false,
      });
      persist();
      renderPlayers();
      recalcAndUpdateNumbers();
    });

    $('btnFemaleDiscount').addEventListener('click', () => {
      const discount = Number(state.settings.femaleDiscountValue || 10);
      const females = state.draft.participants.filter((p) => p.tag === 'female');
      if (females.length === 0) {
        showToast('请先点击球友旁的“男”标签切换为“女”');
        return;
      }
      females.forEach((p) => {
        p.ruleType = 'discount_amount';
        p.ruleValue = discount;
      });
      persist();
      renderPlayers();
      recalcAndUpdateNumbers();
      showToast(`已为 ${females.length} 位女生统一设置减免 ¥${discount}`);
    });

    $('btnOpenRelay').addEventListener('click', () => {
      $('relayInput').value = '';
      $('relayModal').classList.add('open');
    });
    $('btnCloseRelay').addEventListener('click', () => $('relayModal').classList.remove('open'));
    $('relayModal').addEventListener('click', (e) => {
      if (e.target === $('relayModal')) $('relayModal').classList.remove('open');
    });

    function importRelay(replaceMode) {
      const text = $('relayInput').value;
      const defaultDur = state.draft.defaultDuration || state.settings.defaultDuration || 2;
      const parsed = Calc.parseRelayText(text, defaultDur);
      if (parsed.length === 0) {
        showToast('未识别到有效球友名单，请检查粘贴内容');
        return;
      }

      const rosterMap = new Map(state.roster.map((r) => [r.name, r]));
      const hasVariedHours = parsed.some((item) => item.hours !== defaultDur);

      const newPlayers = parsed.map((item) => {
        const matched = rosterMap.get(item.name);
        return {
          id: Store.uid('p'),
          name: item.name,
          tag: item.tag !== 'male' ? item.tag : matched ? matched.tag : 'male',
          hours: item.hours,
          ruleType: matched ? matched.defaultRuleType : 'normal',
          ruleValue: matched ? matched.defaultRuleValue : 0,
          note: '',
          settled: false,
        };
      });

      if (replaceMode) {
        state.draft.participants = newPlayers;
      } else {
        state.draft.participants = state.draft.participants.concat(newPlayers);
      }

      if (hasVariedHours) {
        state.draft.splitByTime = true;
      }

      persist();
      $('relayModal').classList.remove('open');
      renderCalcFull();
      showToast(`已成功导入 ${newPlayers.length} 位球友`);
    }

    $('btnRelayAppend').addEventListener('click', () => importRelay(false));
    $('btnRelayReplace').addEventListener('click', () => importRelay(true));

    // 第 3 步内嵌分享面板事件
    $('inlineShareTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-inline-tab]');
      if (!btn) return;
      inlineShareTab = btn.dataset.inlineTab;
      document.querySelectorAll('#inlineShareTabs .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      $('inlineTextPane').classList.toggle('hidden', inlineShareTab !== 'text');
      $('inlinePosterPane').classList.toggle('hidden', inlineShareTab !== 'poster');
      updateStickyBarButtons();
      if (inlineShareTab === 'poster') {
        refreshInlinePoster();
      }
    });

    $('inlineCompactText').addEventListener('change', () => updateInlineBillText());
    $('btnInlineCopyText').addEventListener('click', async () => {
      const ok = await copyTextSafe($('inlineBillTextArea').value, 'inlineBillTextArea');
      showToast(ok ? '✅ 已复制微信文字账单，快去群里粘贴吧' : '复制失败，请长按文本框手动复制');
    });

    $('inlineThemePills').addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-pill');
      if (!btn) return;
      state.settings.posterTheme = btn.dataset.theme;
      persist();
      document.querySelectorAll('#inlineThemePills .theme-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      refreshInlinePoster();
    });

    $('inlineTogglePosterQr').addEventListener('change', (e) => {
      state.settings.includeQrInPoster = e.target.checked;
      persist();
      refreshInlinePoster();
    });

    $('inlineWechatQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'wechat', 'inline');
      e.target.value = '';
    });
    $('inlineAlipayQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'alipay', 'inline');
      e.target.value = '';
    });

    $('btnInlineDownloadPoster').addEventListener('click', async () => {
      if (!inlinePosterDataUrl) await refreshInlinePoster();
      const title = (state.draft.title || '羽毛球账单').replace(/[\\/:*?"<>|]/g, '');
      const date = state.draft.date || Store.todayStr();
      Poster.downloadPoster(inlinePosterDataUrl, `${title}_${date}.png`);
      showToast('已开始下载高清账单图片');
    });

    // 历史账单分享 Modal 事件
    $('btnCloseBill').addEventListener('click', () => $('billModal').classList.remove('open'));
    $('billModal').addEventListener('click', (e) => {
      if (e.target === $('billModal')) $('billModal').classList.remove('open');
    });

    $('billModeTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bill-tab]');
      if (!btn) return;
      const mode = btn.dataset.billTab;
      document.querySelectorAll('#billModeTabs .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      $('billTextPane').classList.toggle('hidden', mode !== 'text');
      $('billPosterPane').classList.toggle('hidden', mode !== 'poster');
      if (mode === 'poster') {
        refreshModalPoster();
      }
    });

    $('toggleCompactText').addEventListener('change', updateModalBillText);
    $('btnCopyBillText').addEventListener('click', async () => {
      const ok = await copyTextSafe($('billTextArea').value, 'billTextArea');
      showToast(ok ? '✅ 已复制微信文字账单，快去群里粘贴吧' : '复制失败，请长按文本框手动复制');
    });

    $('posterThemePills').addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-pill');
      if (!btn) return;
      state.settings.posterTheme = btn.dataset.theme;
      persist();
      document.querySelectorAll('#posterThemePills .theme-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      refreshModalPoster();
    });

    $('togglePosterQr').addEventListener('change', (e) => {
      state.settings.includeQrInPoster = e.target.checked;
      persist();
      refreshModalPoster();
    });

    $('quickWechatQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'wechat', 'modal');
      e.target.value = '';
    });
    $('quickAlipayQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'alipay', 'modal');
      e.target.value = '';
    });

    $('btnDownloadPoster').addEventListener('click', () => {
      if (!modalPosterDataUrl || !activeBillContext) return;
      const title = (activeBillContext.session.title || '羽毛球账单').replace(/[\\/:*?"<>|]/g, '');
      const date = activeBillContext.session.date || Store.todayStr();
      Poster.downloadPoster(modalPosterDataUrl, `${title}_${date}.png`);
      showToast('已开始下载高清账单图片');
    });

    // 历史账单事件委托
    $('historyList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-history-id]');
      if (!card) return;
      const hid = card.dataset.historyId;
      const item = state.history.find((h) => h.id === hid);
      if (!item) return;

      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === 'toggle-history-settled') {
        const pid = btn.dataset.playerId;
        const p = item.session.participants.find((x) => x.id === pid);
        if (p) {
          p.settled = !p.settled;
          persist();
          renderHistory();
        }
      } else if (action === 'history-bill') {
        openBillModal(item.session);
      } else if (action === 'history-reuse') {
        const cloned = JSON.parse(JSON.stringify(item.session));
        cloned.id = Store.uid('sess');
        cloned.historyId = null;
        cloned.date = Store.todayStr();
        cloned.participants.forEach((p, idx) => {
          p.settled = idx === 0;
        });
        state.draft = cloned;
        currentStep = 1;
        persist();
        switchTab('calc');
        showToast('已复用上次球友和费用模板，开始新一场！');
      } else if (action === 'history-edit') {
        const cloned = JSON.parse(JSON.stringify(item.session));
        cloned.historyId = item.id;
        state.draft = cloned;
        currentStep = 1;
        persist();
        switchTab('calc');
        showToast('已载入该历史记录，修改后在第 3 步点“存历史”即可更新');
      } else if (action === 'history-delete') {
        if (confirm(`确定删除历史账单「${item.session.title || '羽毛球活动'}」吗？`)) {
          state.history = state.history.filter((h) => h.id !== hid);
          if (state.draft.historyId === hid) state.draft.historyId = null;
          persist();
          renderHistory();
          showToast('已删除该历史账单');
        }
      }
    });

    // 设置页：常用球友 CRUD
    $('btnAddRoster').addEventListener('click', () => openRosterModal(null));
    $('btnCloseRoster').addEventListener('click', () => $('rosterModal').classList.remove('open'));
    $('rosterModal').addEventListener('click', (e) => {
      if (e.target === $('rosterModal')) $('rosterModal').classList.remove('open');
    });
    $('rosterRuleType').addEventListener('change', syncRosterRuleValueField);

    $('btnSubmitRoster').addEventListener('click', () => {
      const name = $('rosterName').value.trim();
      if (!name) {
        showToast('请输入球友昵称');
        return;
      }
      const editId = $('rosterEditId').value;
      const tag = $('rosterTag').value;
      const defaultRuleType = $('rosterRuleType').value;
      const defaultRuleValue =
        defaultRuleType === 'normal' || defaultRuleType === 'free'
          ? 0
          : Number($('rosterRuleValue').value || 0);

      if (editId) {
        const target = state.roster.find((r) => r.id === editId);
        if (target) {
          target.name = name;
          target.tag = tag;
          target.defaultRuleType = defaultRuleType;
          target.defaultRuleValue = defaultRuleValue;
          target.color = Store.pickColor(name);
        }
      } else {
        state.roster.push({
          id: Store.uid('r'),
          name,
          tag,
          defaultRuleType,
          defaultRuleValue,
          color: Store.pickColor(name),
        });
      }
      persist();
      $('rosterModal').classList.remove('open');
      renderSettings();
      showToast(editId ? '已更新常用球友' : '已添加常用球友');
    });

    $('rosterSettingsList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-roster-id]');
      if (!row) return;
      const rid = row.dataset.rosterId;
      const item = state.roster.find((r) => r.id === rid);
      if (!item) return;

      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'edit-roster') {
        openRosterModal(item);
      } else if (btn.dataset.action === 'delete-roster') {
        state.roster = state.roster.filter((r) => r.id !== rid);
        persist();
        renderSettings();
        showToast('已删除常用球友');
      }
    });

    // 设置页：收款码上传与清除
    $('inputWechatQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'wechat', 'none');
      e.target.value = '';
    });
    $('inputAlipayQr').addEventListener('change', (e) => {
      handleQrUpload(e.target.files[0], 'alipay', 'none');
      e.target.value = '';
    });
    $('btnClearWechatQr').addEventListener('click', () => {
      state.settings.wechatQrDataUrl = '';
      persist();
      renderQrBoxes();
      showToast('已清除微信收款码');
    });
    $('btnClearAlipayQr').addEventListener('click', () => {
      state.settings.alipayQrDataUrl = '';
      persist();
      renderQrBoxes();
      showToast('已清除支付宝收款码');
    });

    // 设置页：保存默认参数
    $('btnSaveSettings').addEventListener('click', () => {
      state.settings.defaultVenue = $('setDefaultVenue').value.trim();
      const rawCourt = $('setCourtHourly').value.trim();
      state.settings.defaultCourtHourly = rawCourt === '' ? '' : Math.max(0, Number(rawCourt));
      state.settings.defaultDuration = Math.max(0.5, Number($('setDuration').value || 2));
      state.settings.defaultShuttleName = $('setShuttleName').value.trim() || '亚狮龙5号';
      state.settings.defaultShuttleTubePrice = Math.max(0, Number($('setShuttlePrice').value || 130));
      state.settings.defaultShuttlePerTube = Math.max(1, Number($('setShuttlePerTube').value || 12));
      state.settings.femaleDiscountValue = Math.max(0, Number($('setFemaleDiscount').value || 10));
      persist();
      showToast('默认参数已保存');
    });

    // 数据导出 / 导入 / 重置
    $('btnExportData').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `羽账备份_${Store.todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('已导出本地数据备份');
    });

    $('inputImportData').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || typeof parsed !== 'object') throw new Error('格式无效');
          state = {
            settings: Object.assign(Store.defaultSettings(), parsed.settings || {}),
            roster: Array.isArray(parsed.roster) ? parsed.roster : Store.defaultRoster(),
            history: Array.isArray(parsed.history) ? parsed.history : [],
            draft: parsed.draft || Store.createSampleSession(Store.defaultSettings()),
          };
          persist();
          renderSettings();
          showToast('数据恢复成功！');
        } catch (err) {
          showToast('导入失败：JSON 文件格式无效');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btnResetAll').addEventListener('click', () => {
      if (confirm('确定清空所有历史账单、常用球友和收款码并恢复默认设置吗？')) {
        localStorage.removeItem(Store.STORAGE_KEY);
        state = Store.loadState();
        persist();
        renderSettings();
        showToast('已恢复出厂默认数据');
      }
    });
  }

  // ---------- 初始化 ----------
  function init() {
    bindEvents();
    renderCalcFull();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
