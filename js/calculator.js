/**
 * 羽账 (Badminton Split) - 核心费用分摊与结算计算引擎
 * 纯函数模块，支持浏览器全局变量 (window.BadmintonCalc) 和 Node CommonJS 导出
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BadmintonCalc = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function toCents(amount) {
    return Math.round(toNum(amount, 0) * 100);
  }

  function fromCents(cents) {
    return Math.round(cents) / 100;
  }

  function round2(n) {
    return Math.round((toNum(n, 0) + Number.EPSILON) * 100) / 100;
  }

  /**
   * 计算单项场地费（分）
   */
  function calcCourtItemCents(item) {
    if (!item) return 0;
    if (item.mode === 'fixed') {
      return Math.max(0, toCents(item.amount));
    }
    const hours = Math.max(0, toNum(item.hours, 0));
    const unitPrice = Math.max(0, toNum(item.unitPrice, 0));
    return Math.max(0, toCents(hours * unitPrice));
  }

  /**
   * 计算单项羽毛球费（分）与单颗均价
   */
  function calcShuttleItem(item) {
    if (!item) return { cents: 0, unitPrice: 0 };
    const tubePrice = Math.max(0, toNum(item.tubePrice, 0));
    const perTube = Math.max(1, toNum(item.perTube, 12));
    const usedCount = Math.max(0, toNum(item.usedCount, 0));
    const unitPrice = tubePrice / perTube;
    const cents = Math.max(0, Math.round((tubePrice * usedCount / perTube) * 100));
    return {
      cents,
      unitPrice: round2(unitPrice),
      amount: fromCents(cents),
    };
  }

  /**
   * 计算单项杂费（分）
   */
  function calcMiscItemCents(item) {
    if (!item) return 0;
    return Math.max(0, toCents(item.amount));
  }

  /**
   * 使用最大余数法将 totalCents 按浮点份额精确分配到每个参与者（总和严格相等）
   * @param {number[]} rawCentsList - 浮点分数组
   * @param {number} totalCents - 目标整数总分
   * @returns {number[]} 整数分数组
   */
  function allocateExactCents(rawCentsList, totalCents) {
    const n = rawCentsList.length;
    if (n === 0) return [];
    const target = Math.round(totalCents);
    const floors = rawCentsList.map((v) => Math.max(0, Math.floor(v + 1e-9)));
    let currentSum = floors.reduce((a, b) => a + b, 0);
    let diff = target - currentSum;

    if (diff > 0) {
      const remainders = rawCentsList.map((v, idx) => ({
        idx,
        rem: Math.max(0, v) - floors[idx],
      }));
      remainders.sort((a, b) => b.rem - a.rem || a.idx - b.idx);
      for (let i = 0; i < diff; i++) {
        floors[remainders[i % n].idx] += 1;
      }
    } else if (diff < 0) {
      // 防御性处理：若因浮点误差超分，从余数最小且大于0的项扣回
      const remainders = rawCentsList.map((v, idx) => ({
        idx,
        rem: Math.max(0, v) - floors[idx],
      }));
      remainders.sort((a, b) => a.rem - b.rem || a.idx - b.idx);
      let remaining = -diff;
      for (let i = 0; i < remainders.length && remaining > 0; i++) {
        const idx = remainders[i].idx;
        if (floors[idx] > 0) {
          floors[idx] -= 1;
          remaining -= 1;
        }
      }
    }

    return floors;
  }

  /**
   * 求解多人垫付最优转账方案（最少转账笔数启发式：先精确配对，再贪心最大对最大）
   * @param {Array<{id: string, name: string, netCents: number}>} balances
   * @returns {Array<{fromId: string, fromName: string, toId: string, toName: string, cents: number, amount: number}>}
   */
  function computeOptimalTransfers(balances) {
    const debtors = [];
    const creditors = [];

    for (const b of balances) {
      const net = Math.round(b.netCents);
      if (net < 0) {
        debtors.push({ id: b.id, name: b.name, amount: -net });
      } else if (net > 0) {
        creditors.push({ id: b.id, name: b.name, amount: net });
      }
    }

    const transfers = [];

    // 第一轮：精确等额直接配对（优先减少拆单）
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    for (const d of debtors) {
      if (d.amount <= 0) continue;
      const exactCreditor = creditors.find((c) => c.amount === d.amount);
      if (exactCreditor) {
        transfers.push({
          fromId: d.id,
          fromName: d.name,
          toId: exactCreditor.id,
          toName: exactCreditor.name,
          cents: d.amount,
          amount: fromCents(d.amount),
        });
        exactCreditor.amount = 0;
        d.amount = 0;
      }
    }

    // 第二轮：最大债务人对最大债权人贪心结算
    const remDebtors = debtors.filter((d) => d.amount > 0);
    const remCreditors = creditors.filter((c) => c.amount > 0);

    let guard = 0;
    while (remDebtors.length > 0 && remCreditors.length > 0 && guard < 500) {
      guard++;
      remDebtors.sort((a, b) => b.amount - a.amount);
      remCreditors.sort((a, b) => b.amount - a.amount);

      const d = remDebtors[0];
      const c = remCreditors[0];
      const pay = Math.min(d.amount, c.amount);

      if (pay > 0) {
        transfers.push({
          fromId: d.id,
          fromName: d.name,
          toId: c.id,
          toName: c.name,
          cents: pay,
          amount: fromCents(pay),
        });
        d.amount -= pay;
        c.amount -= pay;
      }

      if (d.amount <= 0) remDebtors.shift();
      if (c.amount <= 0) remCreditors.shift();
    }

    return transfers;
  }

  /**
   * 核心场次分摊计算
   * @param {Object} session
   */
  function calculateSession(session) {
    const warnings = [];
    const participants = Array.isArray(session.participants) ? session.participants : [];
    const courts = Array.isArray(session.courts) ? session.courts : [];
    const shuttles = Array.isArray(session.shuttles) ? session.shuttles : [];
    const miscs = Array.isArray(session.miscs) ? session.miscs : [];

    const splitByTime = Boolean(session.splitByTime);
    const roundingMode = session.roundingMode || 'cent'; // 'cent' | 'jiao' | 'ceil_yuan'
    const defaultDuration = Math.max(0.5, toNum(session.defaultDuration, 2));

    const participantMap = new Map();
    participants.forEach((p) => {
      participantMap.set(p.id, p);
    });

    // 默认垫付人（若费用未指定垫付人或垫付人已被删除，则归到首位参与者）
    const fallbackPayerId = participants.length > 0 ? participants[0].id : null;

    function resolvePayerId(payerId) {
      if (payerId && participantMap.has(payerId)) return payerId;
      return fallbackPayerId;
    }

    // 1. 汇总各类费用
    const paidByMap = new Map();
    participants.forEach((p) => paidByMap.set(p.id, 0));

    let courtTotalCents = 0;
    const courtDetails = courts.map((item) => {
      const cents = calcCourtItemCents(item);
      const payerId = resolvePayerId(item.payerId);
      courtTotalCents += cents;
      if (payerId && paidByMap.has(payerId)) {
        paidByMap.set(payerId, paidByMap.get(payerId) + cents);
      }
      return {
        ...item,
        cents,
        amount: fromCents(cents),
        payerId,
        payerName: payerId ? participantMap.get(payerId).name : '',
      };
    });

    let shuttleTotalCents = 0;
    let totalShuttleCount = 0;
    const shuttleDetails = shuttles.map((item) => {
      const res = calcShuttleItem(item);
      const payerId = resolvePayerId(item.payerId);
      shuttleTotalCents += res.cents;
      totalShuttleCount += Math.max(0, toNum(item.usedCount, 0));
      if (payerId && paidByMap.has(payerId)) {
        paidByMap.set(payerId, paidByMap.get(payerId) + res.cents);
      }
      return {
        ...item,
        cents: res.cents,
        amount: res.amount,
        unitPrice: res.unitPrice,
        payerId,
        payerName: payerId ? participantMap.get(payerId).name : '',
      };
    });

    let miscTotalCents = 0;
    let sharedMiscCents = 0;
    let targetedMiscCents = 0;
    const targetedMiscPerPerson = new Map();
    participants.forEach((p) => targetedMiscPerPerson.set(p.id, 0));

    const miscDetails = miscs.map((item) => {
      const cents = calcMiscItemCents(item);
      const payerId = resolvePayerId(item.payerId);
      miscTotalCents += cents;
      if (payerId && paidByMap.has(payerId)) {
        paidByMap.set(payerId, paidByMap.get(payerId) + cents);
      }

      const scope = item.splitScope === 'selected' ? 'selected' : 'all';
      const validTargets =
        scope === 'selected' && Array.isArray(item.participantIds)
          ? item.participantIds.filter((id) => participantMap.has(id))
          : [];

      if (scope === 'selected' && validTargets.length > 0) {
        targetedMiscCents += cents;
        const rawParts = validTargets.map(() => cents / validTargets.length);
        const exactParts = allocateExactCents(rawParts, cents);
        validTargets.forEach((id, idx) => {
          targetedMiscPerPerson.set(id, (targetedMiscPerPerson.get(id) || 0) + exactParts[idx]);
        });
      } else {
        sharedMiscCents += cents;
      }

      return {
        ...item,
        cents,
        amount: fromCents(cents),
        payerId,
        payerName: payerId ? participantMap.get(payerId).name : '',
        effectiveScope: scope === 'selected' && validTargets.length > 0 ? 'selected' : 'all',
        validTargets,
      };
    });

    const totalCostCents = courtTotalCents + shuttleTotalCents + miscTotalCents;
    const sharedPoolCents = courtTotalCents + shuttleTotalCents + sharedMiscCents;

    if (participants.length === 0) {
      return {
        totalCostCents,
        totalCost: fromCents(totalCostCents),
        courtTotalCents,
        courtTotal: fromCents(courtTotalCents),
        shuttleTotalCents,
        shuttleTotal: fromCents(shuttleTotalCents),
        totalShuttleCount,
        miscTotalCents,
        miscTotal: fromCents(miscTotalCents),
        sharedPoolCents,
        targetedMiscCents,
        averagePerPerson: 0,
        baseUnitRate: 0,
        roundingDeltaCents: 0,
        roundingDelta: 0,
        unallocatedCents: sharedPoolCents,
        unallocated: fromCents(sharedPoolCents),
        courtDetails,
        shuttleDetails,
        miscDetails,
        playerResults: [],
        transfers: [],
        payerCount: 0,
        warnings: totalCostCents > 0 ? ['请至少添加 1 位参与球友'] : [],
      };
    }

    // 2. 分离固定价/免单 与 参与公共池浮动的球友
    const sharedCentsByPlayer = new Map();
    participants.forEach((p) => sharedCentsByPlayer.set(p.id, 0));

    let fixedTotalCents = 0;
    const variablePlayers = [];

    for (const p of participants) {
      const ruleType = p.ruleType || 'normal';
      const ruleValue = toNum(p.ruleValue, 0);
      const hours = Math.max(0, toNum(p.hours, defaultDuration));

      if (ruleType === 'free') {
        sharedCentsByPlayer.set(p.id, 0);
      } else if (ruleType === 'fixed') {
        const fixCents = Math.max(0, toCents(ruleValue));
        sharedCentsByPlayer.set(p.id, fixCents);
        fixedTotalCents += fixCents;
      } else {
        const baseWeight = splitByTime ? hours : 1;
        let effectiveWeight = baseWeight;
        let discountCents = 0;

        if (ruleType === 'discount_percent') {
          // ruleValue 支持 0.8 (8折) 或 80 (80%) 或 8 (8折) 的友好归一，内部约定 0~1，若 >1 且 <=10 按折算，>10 按百分数
          let rate = ruleValue;
          if (rate > 10) rate = rate / 100;
          else if (rate > 1) rate = rate / 10;
          rate = Math.max(0, Math.min(2, rate));
          effectiveWeight = baseWeight * rate;
        } else if (ruleType === 'discount_amount') {
          discountCents = Math.max(0, toCents(ruleValue));
        }

        variablePlayers.push({
          id: p.id,
          name: p.name,
          hours,
          baseWeight,
          effectiveWeight,
          discountCents,
        });
      }
    }

    let remainingPoolCents = sharedPoolCents - fixedTotalCents;
    let unallocatedCents = 0;
    let baseUnitRateCents = 0;

    if (remainingPoolCents < 0) {
      warnings.push(
        `一口价合计 ¥${fromCents(fixedTotalCents).toFixed(2)} 已超过公共分摊费用 ¥${fromCents(sharedPoolCents).toFixed(2)}，其余球友公共费用为 ¥0.00`
      );
      remainingPoolCents = 0;
    }

    if (remainingPoolCents > 0) {
      // 迭代求解 sum(max(0, u * effWeight_i - discount_i)) = remainingPoolCents
      let active = variablePlayers.filter((vp) => vp.effectiveWeight > 0);

      if (active.length === 0) {
        unallocatedCents = remainingPoolCents;
        warnings.push(
          `当前没有可承担剩余费用（¥${fromCents(remainingPoolCents).toFixed(2)}）的球友，请检查参与时长或免单/一口价设置`
        );
      } else {
        let u = 0;
        let changed = true;
        while (changed && active.length > 0) {
          changed = false;
          const sumW = active.reduce((acc, item) => acc + item.effectiveWeight, 0);
          const sumD = active.reduce((acc, item) => acc + item.discountCents, 0);
          u = (remainingPoolCents + sumD) / sumW;

          const nextActive = [];
          for (const item of active) {
            if (u * item.effectiveWeight - item.discountCents < -1e-6) {
              changed = true;
            } else {
              nextActive.push(item);
            }
          }
          active = nextActive;
        }

        baseUnitRateCents = u;

        if (active.length === 0) {
          unallocatedCents = remainingPoolCents;
          warnings.push('所有参与球友的减免额均高于应付额，请调小减免金额');
        } else {
          const activeSet = new Set(active.map((a) => a.id));
          const rawShares = variablePlayers.map((vp) => {
            if (!activeSet.has(vp.id)) return 0;
            return Math.max(0, u * vp.effectiveWeight - vp.discountCents);
          });
          const allocated = allocateExactCents(rawShares, remainingPoolCents);
          variablePlayers.forEach((vp, idx) => {
            sharedCentsByPlayer.set(vp.id, allocated[idx]);
          });
        }
      }
    }

    // 3. 合并指定人杂费 + 应用取整策略
    let totalCollectedCents = 0;
    const playerResults = participants.map((p) => {
      const sharedCents = sharedCentsByPlayer.get(p.id) || 0;
      const targetedCents = targetedMiscPerPerson.get(p.id) || 0;
      const exactShouldPayCents = sharedCents + targetedCents;

      let finalShouldPayCents = exactShouldPayCents;
      if (roundingMode === 'jiao') {
        finalShouldPayCents = Math.round(exactShouldPayCents / 10) * 10;
      } else if (roundingMode === 'ceil_yuan') {
        finalShouldPayCents = exactShouldPayCents > 0 ? Math.ceil(exactShouldPayCents / 100) * 100 : 0;
      }

      totalCollectedCents += finalShouldPayCents;

      const paidCents = paidByMap.get(p.id) || 0;
      const netCents = paidCents - finalShouldPayCents;

      return {
        id: p.id,
        name: p.name,
        tag: p.tag || 'male',
        hours: Math.max(0, toNum(p.hours, defaultDuration)),
        ruleType: p.ruleType || 'normal',
        ruleValue: toNum(p.ruleValue, 0),
        note: p.note || '',
        settled: Boolean(p.settled),
        sharedCents,
        sharedAmount: fromCents(sharedCents),
        targetedMiscCents: targetedCents,
        targetedMiscAmount: fromCents(targetedCents),
        exactShouldPayCents,
        shouldPayCents: finalShouldPayCents,
        shouldPay: fromCents(finalShouldPayCents),
        paidCents,
        paid: fromCents(paidCents),
        netCents,
        net: fromCents(netCents),
      };
    });

    const roundingDeltaCents = totalCollectedCents - (totalCostCents - unallocatedCents);

    // 4. 计算最优转账方案
    // 若存在取整差额（如向上取整到元多出的结余），将该差额归集到首位主要垫付人（或首位参与者）以便转账平衡
    const transferBalances = playerResults.map((pr) => ({
      id: pr.id,
      name: pr.name,
      netCents: pr.netCents,
    }));

    if (roundingDeltaCents !== 0 && transferBalances.length > 0) {
      // 找到垫付金额最多的人作为结余归属人
      let mainPayerIdx = 0;
      let maxPaid = -1;
      playerResults.forEach((pr, idx) => {
        if (pr.paidCents > maxPaid) {
          maxPaid = pr.paidCents;
          mainPayerIdx = idx;
        }
      });
      transferBalances[mainPayerIdx].netCents += roundingDeltaCents;
    }

    const transfers = computeOptimalTransfers(transferBalances);

    const activePayers = playerResults.filter((pr) => pr.paidCents > 0);
    const averagePerPerson = participants.length > 0 ? round2(fromCents(totalCostCents) / participants.length) : 0;

    return {
      totalCostCents,
      totalCost: fromCents(totalCostCents),
      totalCollectedCents,
      totalCollected: fromCents(totalCollectedCents),
      courtTotalCents,
      courtTotal: fromCents(courtTotalCents),
      shuttleTotalCents,
      shuttleTotal: fromCents(shuttleTotalCents),
      totalShuttleCount,
      miscTotalCents,
      miscTotal: fromCents(miscTotalCents),
      sharedPoolCents,
      targetedMiscCents,
      averagePerPerson,
      baseUnitRate: fromCents(baseUnitRateCents),
      roundingMode,
      roundingDeltaCents,
      roundingDelta: fromCents(roundingDeltaCents),
      unallocatedCents,
      unallocated: fromCents(unallocatedCents),
      courtDetails,
      shuttleDetails,
      miscDetails,
      playerResults,
      transfers,
      payerCount: activePayers.length,
      mainPayerName: activePayers.length === 1 ? activePayers[0].name : '',
      warnings,
    };
  }

  /**
   * 解析微信接龙文本，批量提取球友名单、时长与性别/优惠标记
   * 示例:
   *   1. 小明
   *   2. 小红 女
   *   3. 阿强 1.5h
   *   4. 老王 1小时 新手
   */
  function parseRelayText(text, defaultDuration = 2) {
    if (!text || typeof text !== 'string') return [];
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const numberedPattern = /^(\d+[\.\、\)\s]+|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/;
    const firstNumberedIdx = lines.findIndex((l) => numberedPattern.test(l));
    const effectiveLines = firstNumberedIdx > 0 ? lines.slice(firstNumberedIdx) : lines;

    const parsed = [];
    for (const rawLine of effectiveLines) {
      // 跳过常见接龙标题行
      if (/^#接龙|^例[:：]|^时间[:：]|^地点[:：]|^球馆[:：]|^费用[:：]/.test(rawLine)) {
        continue;
      }
      // 去掉开头序号如 "1." "1、" "1)" "①" "- "
      let line = rawLine.replace(/^(\d+[\.\、\)\s]+|[①②③④⑤⑥⑦⑧⑨⑩\-\*•]+\s*)/, '').trim();
      if (!line) continue;

      let hours = defaultDuration;
      let tag = 'male';
      let ruleType = 'normal';
      let ruleValue = 0;

      // 提取时长: 如 1.5h / 1.5小时 / 2H / 半场
      const hourMatch = line.match(/(\d+(?:\.\d+)?)\s*(?:h|H|小时|个?钟)/);
      if (hourMatch) {
        hours = Math.max(0.5, Number(hourMatch[1]));
        line = line.replace(hourMatch[0], ' ').trim();
      } else if (/半场|半程/.test(line)) {
        hours = Math.max(0.5, round2(defaultDuration / 2));
        line = line.replace(/半场|半程/, ' ').trim();
      }

      // 提取性别/角色标记
      if (/(?:^|[\s(（【])(?:女|女生|妹子|mm|MM)(?:$|[\s)）】])/.test(line)) {
        tag = 'female';
        line = line.replace(/[\s(（【]*(?:女生|妹子|女|mm|MM)[\s)）】]*/g, ' ').trim();
      } else if (/(?:^|[\s(（【])(?:新手|萌新)(?:$|[\s)）】])/.test(line)) {
        tag = 'beginner';
        line = line.replace(/[\s(（【]*(?:新手|萌新)[\s)）】]*/g, ' ').trim();
      } else if (/(?:^|[\s(（【])(?:嘉宾|体验)(?:$|[\s)）】])/.test(line)) {
        tag = 'guest';
        line = line.replace(/[\s(（【]*(?:嘉宾|体验)[\s)）】]*/g, ' ').trim();
      }

      // 清理多余括号与空白
      const name = line.replace(/^[\(\（\[\【\s]+|[\)\）\]\】\s]+$/g, '').trim();
      if (!name) continue;

      parsed.push({
        name: name.slice(0, 16),
        tag,
        hours,
        ruleType,
        ruleValue,
      });
    }
    return parsed;
  }

  /**
   * 格式化金额显示
   */
  function formatMoney(amount) {
    return `¥${toNum(amount, 0).toFixed(2)}`;
  }

  /**
   * 生成可直接发微信群的文字账单
   */
  function formatWeChatBill(session, result, options = {}) {
    const compact = Boolean(options.compact);
    const title = session.title || '羽毛球活动账单';
    const date = session.date || '';
    const venue = session.venue || '';
    const lines = [];

    lines.push(`🏸 ${title}${date ? `（${date}）` : ''}`);
    if (venue) lines.push(`📍 球馆：${venue}`);
    lines.push(
      `💰 总费用：${formatMoney(result.totalCost)}（共 ${result.playerResults.length} 人${
        result.playerResults.length > 0 ? ` · 人均 ${formatMoney(result.averagePerPerson)}` : ''
      }）`
    );

    if (!compact) {
      lines.push('─────────────────');
      lines.push('📋 费用明细');
      result.courtDetails.forEach((c) => {
        if (c.cents <= 0) return;
        const desc =
          c.mode === 'fixed'
            ? `${c.name || '场地'}`
            : `${c.name || '场地'}(${c.hours}h×¥${c.unitPrice})`;
        const payerTag = c.payerName ? ` [${c.payerName}垫付]` : '';
        lines.push(`• 场地：${desc} ${formatMoney(c.amount)}${payerTag}`);
      });
      result.shuttleDetails.forEach((s) => {
        if (s.cents <= 0) return;
        const payerTag = s.payerName ? ` [${s.payerName}垫付]` : '';
        lines.push(
          `• 用球：${s.name || '羽毛球'}(${s.usedCount}颗 · ¥${s.tubePrice}/${s.perTube}颗) ${formatMoney(
            s.amount
          )}${payerTag}`
        );
      });
      result.miscDetails.forEach((m) => {
        if (m.cents <= 0) return;
        const payerTag = m.payerName ? ` [${m.payerName}垫付]` : '';
        const scopeTag =
          m.effectiveScope === 'selected' ? ` (${m.validTargets.length}人分摊)` : '';
        lines.push(`• 杂费：${m.name || '其他'}${scopeTag} ${formatMoney(m.amount)}${payerTag}`);
      });
    }

    lines.push('─────────────────');
    lines.push('👥 个人应付明细');
    result.playerResults.forEach((p) => {
      const tags = [];
      if (session.splitByTime) tags.push(`${p.hours}h`);
      if (p.tag === 'female') tags.push('女');
      else if (p.tag === 'beginner') tags.push('新手');
      else if (p.tag === 'guest') tags.push('嘉宾');

      if (p.ruleType === 'free') tags.push('免单');
      else if (p.ruleType === 'fixed') tags.push(`一口价`);
      else if (p.ruleType === 'discount_amount' && p.ruleValue > 0) tags.push(`减¥${p.ruleValue}`);
      else if (p.ruleType === 'discount_percent' && p.ruleValue > 0) {
        const fold = p.ruleValue <= 1 ? round2(p.ruleValue * 10) : p.ruleValue;
        tags.push(`${fold}折`);
      }

      const tagStr = tags.length > 0 ? ` (${tags.join('·')})` : '';
      let extra = '';
      if (!compact && p.paidCents > 0) {
        if (p.netCents > 0) {
          extra = `（已垫${formatMoney(p.paid)}，应收${formatMoney(p.net)}）`;
        } else if (p.netCents < 0) {
          extra = `（已垫${formatMoney(p.paid)}，还需转${formatMoney(-p.net)}）`;
        } else {
          extra = `（已垫${formatMoney(p.paid)}，刚好结清）`;
        }
      }
      lines.push(`• ${p.name}${tagStr}：${formatMoney(p.shouldPay)}${extra}`);
    });

    if (result.roundingDeltaCents !== 0) {
      const deltaLabel =
        result.roundingDeltaCents > 0
          ? `凑整结余 +${formatMoney(result.roundingDelta)}（归入群费/主要垫付人）`
          : `取整差额 ${formatMoney(result.roundingDelta)}`;
      lines.push(`ℹ️ ${deltaLabel}`);
    }

    if (result.transfers.length > 0) {
      lines.push('─────────────────');
      lines.push(`💸 转账结算方案（最优 ${result.transfers.length} 笔）`);
      result.transfers.forEach((t) => {
        lines.push(`👉 ${t.fromName} → ${t.toName}：${formatMoney(t.amount)}`);
      });
    } else if (result.totalCostCents > 0) {
      lines.push('─────────────────');
      lines.push('✅ 费用已全部结清，无需额外转账');
    }

    return lines.join('\n');
  }

  return {
    toCents,
    fromCents,
    round2,
    calcCourtItemCents,
    calcShuttleItem,
    calcMiscItemCents,
    allocateExactCents,
    computeOptimalTransfers,
    calculateSession,
    parseRelayText,
    formatMoney,
    formatWeChatBill,
  };
});
