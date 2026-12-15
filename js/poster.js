/**
 * 羽账 (Badminton Split) - 高清账单长图 Canvas 2D 渲染器
 * 纯前端零依赖生成 2x Retina PNG 账单卡片，支持附带微信/支付宝收款码
 */
(function (root) {
  'use strict';

  const THEMES = {
    court: {
      pageBg: '#e8f1ee',
      cardBg: '#ffffff',
      headerStart: '#0f766e',
      headerEnd: '#115e59',
      headerText: '#ffffff',
      headerSub: 'rgba(255, 255, 255, 0.82)',
      pillBg: 'rgba(255, 255, 255, 0.16)',
      pillText: '#ffffff',
      accent: '#0d9488',
      accentSoft: '#f0fdfa',
      accentBorder: '#ccfbf1',
      titleColor: '#0f172a',
      textColor: '#334155',
      mutedColor: '#64748b',
      borderColor: '#e2e8f0',
      dangerColor: '#dc2626',
      successColor: '#059669',
      transferBg: '#fff7ed',
      transferBorder: '#fed7aa',
      transferAmount: '#ea580c',
      courtLine: 'rgba(255, 255, 255, 0.11)',
    },
    minimal: {
      pageBg: '#f1f5f9',
      cardBg: '#ffffff',
      headerStart: '#ffffff',
      headerEnd: '#f8fafc',
      headerText: '#0f172a',
      headerSub: '#64748b',
      pillBg: '#f1f5f9',
      pillText: '#334155',
      accent: '#0f766e',
      accentSoft: '#f8fafc',
      accentBorder: '#e2e8f0',
      titleColor: '#0f172a',
      textColor: '#334155',
      mutedColor: '#64748b',
      borderColor: '#e2e8f0',
      dangerColor: '#dc2626',
      successColor: '#059669',
      transferBg: '#f8fafc',
      transferBorder: '#cbd5e1',
      transferAmount: '#0f766e',
      courtLine: 'rgba(15, 118, 110, 0.06)',
    },
    night: {
      pageBg: '#e2e8f0',
      cardBg: '#ffffff',
      headerStart: '#0f172a',
      headerEnd: '#1e293b',
      headerText: '#f8fafc',
      headerSub: '#94a3b8',
      pillBg: 'rgba(163, 230, 53, 0.16)',
      pillText: '#bef264',
      accent: '#0f172a',
      accentSoft: '#f8fafc',
      accentBorder: '#e2e8f0',
      titleColor: '#0f172a',
      textColor: '#334155',
      mutedColor: '#64748b',
      borderColor: '#e2e8f0',
      dangerColor: '#e11d48',
      successColor: '#059669',
      transferBg: '#f0fdf4',
      transferBorder: '#bbf7d0',
      transferAmount: '#15803d',
      courtLine: 'rgba(163, 230, 53, 0.12)',
    },
  };

  const FONT_STACK =
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", sans-serif';

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function topRoundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function truncate(ctx, text, maxWidth) {
    const str = String(text || '');
    if (ctx.measureText(str).width <= maxWidth) return str;
    let out = str;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + '…';
  }

  function formatMoney(v) {
    return `¥${Number(v || 0).toFixed(2)}`;
  }

  function getRuleBadge(p, splitByTime) {
    const parts = [];
    if (splitByTime) parts.push(`${p.hours}h`);
    if (p.tag === 'female') parts.push('女');
    else if (p.tag === 'beginner') parts.push('新手');
    else if (p.tag === 'guest') parts.push('嘉宾');

    if (p.ruleType === 'free') parts.push('免单');
    else if (p.ruleType === 'fixed') parts.push('一口价');
    else if (p.ruleType === 'discount_amount' && p.ruleValue > 0) parts.push(`减¥${p.ruleValue}`);
    else if (p.ruleType === 'discount_percent' && p.ruleValue > 0) {
      const fold = p.ruleValue <= 1 ? Math.round(p.ruleValue * 100) / 10 : p.ruleValue;
      parts.push(`${fold}折`);
    }
    return parts.join(' · ');
  }

  /**
   * 渲染高清账单长图，返回 { dataUrl, width, height }
   */
  async function renderPoster(session, result, options = {}) {
    const themeKey = THEMES[options.theme] ? options.theme : 'court';
    const theme = THEMES[themeKey];
    const includeQr = Boolean(options.includeQr);

    const qrItems = [];
    if (includeQr) {
      if (options.wechatQrDataUrl) {
        const img = await loadImage(options.wechatQrDataUrl);
        if (img) qrItems.push({ label: '微信扫码付款', color: '#07c160', img });
      }
      if (options.alipayQrDataUrl) {
        const img = await loadImage(options.alipayQrDataUrl);
        if (img) qrItems.push({ label: '支付宝扫码付款', color: '#1677ff', img });
      }
    }

    // 整理费用明细行
    const expenseLines = [];
    result.courtDetails.forEach((c) => {
      if (c.cents <= 0) return;
      const sub = c.mode === 'fixed' ? '场地总价' : `${c.hours}h × ¥${c.unitPrice}/h`;
      expenseLines.push({
        icon: '场',
        iconBg: '#e0f2fe',
        iconColor: '#0369a1',
        title: c.name || '场地费',
        sub: `${sub}${c.payerName ? ` · ${c.payerName}垫付` : ''}`,
        amount: formatMoney(c.amount),
      });
    });
    result.shuttleDetails.forEach((s) => {
      if (s.cents <= 0) return;
      expenseLines.push({
        icon: '球',
        iconBg: '#ecfccb',
        iconColor: '#4d7c0f',
        title: s.name || '羽毛球',
        sub: `${s.usedCount}颗 (¥${s.tubePrice}/${s.perTube}颗)${s.payerName ? ` · ${s.payerName}垫付` : ''}`,
        amount: formatMoney(s.amount),
      });
    });
    result.miscDetails.forEach((m) => {
      if (m.cents <= 0) return;
      const scope = m.effectiveScope === 'selected' ? `指定${m.validTargets.length}人` : '全体分摊';
      expenseLines.push({
        icon: '杂',
        iconBg: '#fef3c7',
        iconColor: '#b45309',
        title: m.name || '其他杂费',
        sub: `${scope}${m.payerName ? ` · ${m.payerName}垫付` : ''}`,
        amount: formatMoney(m.amount),
      });
    });

    // 版式尺寸定义（逻辑像素）
    const W = 750;
    const PAD_OUTER = 28;
    const CARD_X = PAD_OUTER;
    const CARD_W = W - PAD_OUTER * 2; // 694
    const INNER_PAD = 32;
    const CONTENT_X = CARD_X + INNER_PAD;
    const CONTENT_W = CARD_W - INNER_PAD * 2; // 630

    const HEADER_H = 248;
    const SECTION_TITLE_H = 44;
    const EXPENSE_ROW_H = 58;
    const PLAYER_ROW_H = 66;
    const TRANSFER_ROW_H = 56;

    // 预计算卡片总高度
    let cursorY = PAD_OUTER + HEADER_H + 26;

    // 费用明细区
    if (expenseLines.length > 0) {
      cursorY += SECTION_TITLE_H + expenseLines.length * EXPENSE_ROW_H + 22;
    }

    // 个人分摊区
    cursorY += SECTION_TITLE_H + Math.max(1, result.playerResults.length) * PLAYER_ROW_H + 16;
    if (result.roundingDeltaCents !== 0) {
      cursorY += 42;
    }
    cursorY += 16;

    // 转账结算区
    cursorY += SECTION_TITLE_H;
    if (result.transfers.length > 0) {
      cursorY += result.transfers.length * TRANSFER_ROW_H + 18;
    } else {
      cursorY += 54;
    }

    // 收款码区
    const QR_SECTION_H = qrItems.length > 0 ? SECTION_TITLE_H + 244 + 16 : 0;
    cursorY += QR_SECTION_H;

    // 底部落款
    const FOOTER_H = 68;
    const CARD_H = cursorY - PAD_OUTER + FOOTER_H;
    const TOTAL_H = PAD_OUTER + CARD_H + PAD_OUTER;

    // 创建 2x 高清 Canvas
    const SCALE = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = TOTAL_H * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';

    // 1. 整体背景
    ctx.fillStyle = theme.pageBg;
    ctx.fillRect(0, 0, W, TOTAL_H);

    // 2. 主卡片阴影与白色底座
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRectPath(ctx, CARD_X, PAD_OUTER, CARD_W, CARD_H, 24);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.restore();

    // 3. 顶部主题头图
    ctx.save();
    topRoundRectPath(ctx, CARD_X, PAD_OUTER, CARD_W, HEADER_H, 24);
    const grad = ctx.createLinearGradient(CARD_X, PAD_OUTER, CARD_X + CARD_W, PAD_OUTER + HEADER_H);
    grad.addColorStop(0, theme.headerStart);
    grad.addColorStop(1, theme.headerEnd);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.clip();

    // 羽毛球场装饰几何线条
    ctx.strokeStyle = theme.courtLine;
    ctx.lineWidth = 2;
    ctx.strokeRect(CARD_X + CARD_W - 220, PAD_OUTER - 20, 200, HEADER_H + 40);
    ctx.beginPath();
    ctx.moveTo(CARD_X + CARD_W - 190, PAD_OUTER - 20);
    ctx.lineTo(CARD_X + CARD_W - 190, PAD_OUTER + HEADER_H + 20);
    ctx.moveTo(CARD_X + CARD_W - 220, PAD_OUTER + HEADER_H / 2);
    ctx.lineTo(CARD_X + CARD_W, PAD_OUTER + HEADER_H / 2);
    ctx.stroke();

    // 装饰圆形光晕
    ctx.beginPath();
    ctx.arc(CARD_X + CARD_W - 50, PAD_OUTER + 40, 110, 0, Math.PI * 2);
    ctx.fillStyle = theme.courtLine;
    ctx.fill();
    ctx.restore();

    // minimal 主题顶部色条
    if (themeKey === 'minimal') {
      ctx.save();
      topRoundRectPath(ctx, CARD_X, PAD_OUTER, CARD_W, 8, 24);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.restore();
    }

    // 头部文字
    let y = PAD_OUTER + 44;
    ctx.fillStyle = theme.headerSub;
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    const metaText = [session.date || '', session.venue || ''].filter(Boolean).join('  ·  ') || '羽毛球活动费用结算';
    ctx.fillText(truncate(ctx, `🏸 ${metaText}`, CONTENT_W - 120), CONTENT_X, y);

    // 右上角标签
    const modeTag = session.splitByTime ? '按时长分摊' : '均摊模式';
    ctx.font = `600 16px ${FONT_STACK}`;
    const tagW = ctx.measureText(modeTag).width + 24;
    roundRectPath(ctx, CARD_X + CARD_W - INNER_PAD - tagW, y - 15, tagW, 30, 15);
    ctx.fillStyle = theme.pillBg;
    ctx.fill();
    ctx.fillStyle = theme.pillText;
    ctx.textAlign = 'center';
    ctx.fillText(modeTag, CARD_X + CARD_W - INNER_PAD - tagW / 2, y);

    // 主标题
    y += 42;
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.headerText;
    ctx.font = `700 32px ${FONT_STACK}`;
    ctx.fillText(truncate(ctx, session.title || '羽毛球活动账单', CONTENT_W), CONTENT_X, y);

    // 金额大字 + 右侧统计胶囊
    y += 66;
    ctx.fillStyle = theme.headerSub;
    ctx.font = `500 16px ${FONT_STACK}`;
    ctx.fillText('总费用 (RMB)', CONTENT_X, y - 28);

    ctx.fillStyle = theme.headerText;
    ctx.font = `800 50px ${FONT_STACK}`;
    ctx.fillText(formatMoney(result.totalCost), CONTENT_X, y + 14);

    // 右下角 3 项指标胶囊
    const stats = [
      { k: '人数', v: `${result.playerResults.length}人` },
      { k: '人均', v: `¥${result.averagePerPerson.toFixed(1)}` },
      { k: '用球', v: `${result.totalShuttleCount}颗` },
    ];
    let statX = CARD_X + CARD_W - INNER_PAD;
    for (let i = stats.length - 1; i >= 0; i--) {
      const boxW = 92;
      statX -= boxW;
      roundRectPath(ctx, statX, y - 26, boxW, 60, 14);
      ctx.fillStyle = theme.pillBg;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = theme.headerSub;
      ctx.font = `500 14px ${FONT_STACK}`;
      ctx.fillText(stats[i].k, statX + boxW / 2, y - 8);

      ctx.fillStyle = theme.pillText;
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText(stats[i].v, statX + boxW / 2, y + 16);
      statX -= 10;
    }

    // 票据两侧半圆缺口与虚线分割
    const notchY = PAD_OUTER + HEADER_H;
    ctx.fillStyle = theme.pageBg;
    ctx.beginPath();
    ctx.arc(CARD_X, notchY, 13, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(CARD_X + CARD_W, notchY, 13, Math.PI / 2, -Math.PI / 2);
    ctx.fill();

    if (themeKey === 'minimal') {
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = theme.borderColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(CARD_X + 20, notchY);
      ctx.lineTo(CARD_X + CARD_W - 20, notchY);
      ctx.stroke();
      ctx.restore();
    }

    let cy = notchY + 26;

    // 辅助函数：绘制小节标题
    function drawSectionHeader(title, rightNote) {
      ctx.textAlign = 'left';
      // 左侧竖条
      roundRectPath(ctx, CONTENT_X, cy + 11, 5, 20, 3);
      ctx.fillStyle = theme.accent;
      ctx.fill();

      ctx.fillStyle = theme.titleColor;
      ctx.font = `700 22px ${FONT_STACK}`;
      ctx.fillText(title, CONTENT_X + 15, cy + 21);

      if (rightNote) {
        ctx.textAlign = 'right';
        ctx.fillStyle = theme.mutedColor;
        ctx.font = `500 16px ${FONT_STACK}`;
        ctx.fillText(rightNote, CONTENT_X + CONTENT_W, cy + 21);
      }
      cy += SECTION_TITLE_H;
    }

    // 4. 费用明细区
    if (expenseLines.length > 0) {
      drawSectionHeader('费用明细', `共 ${expenseLines.length} 项`);
      expenseLines.forEach((item, idx) => {
        const rowMid = cy + EXPENSE_ROW_H / 2;
        if (idx > 0) {
          ctx.strokeStyle = '#f1f5f9';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(CONTENT_X, cy);
          ctx.lineTo(CONTENT_X + CONTENT_W, cy);
          ctx.stroke();
        }

        // 图标徽章
        roundRectPath(ctx, CONTENT_X, rowMid - 17, 34, 34, 10);
        ctx.fillStyle = item.iconBg;
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.fillStyle = item.iconColor;
        ctx.font = `700 16px ${FONT_STACK}`;
        ctx.fillText(item.icon, CONTENT_X + 17, rowMid);

        // 名称与描述
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.titleColor;
        ctx.font = `600 19px ${FONT_STACK}`;
        ctx.fillText(truncate(ctx, item.title, 370), CONTENT_X + 46, rowMid - 9);

        ctx.fillStyle = theme.mutedColor;
        ctx.font = `400 15px ${FONT_STACK}`;
        ctx.fillText(truncate(ctx, item.sub, 390), CONTENT_X + 46, rowMid + 13);

        // 金额
        ctx.textAlign = 'right';
        ctx.fillStyle = theme.titleColor;
        ctx.font = `700 20px ${FONT_STACK}`;
        ctx.fillText(item.amount, CONTENT_X + CONTENT_W, rowMid);

        cy += EXPENSE_ROW_H;
      });
      cy += 22;
    }

    // 5. 个人分摊明细区
    const roundLabelMap = { cent: '精确到分', jiao: '四舍五入到角', ceil_yuan: '向上取整到元' };
    drawSectionHeader('个人分摊明细', roundLabelMap[result.roundingMode] || '精确到分');

    if (result.playerResults.length === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = theme.mutedColor;
      ctx.font = `500 18px ${FONT_STACK}`;
      ctx.fillText('暂无参与球友', CONTENT_X + CONTENT_W / 2, cy + PLAYER_ROW_H / 2);
      cy += PLAYER_ROW_H;
    } else {
      result.playerResults.forEach((p, idx) => {
        const rowMid = cy + PLAYER_ROW_H / 2;

        // 交替浅色底纹
        if (idx % 2 === 0) {
          roundRectPath(ctx, CONTENT_X - 8, cy + 4, CONTENT_W + 16, PLAYER_ROW_H - 8, 12);
          ctx.fillStyle = '#f8fafc';
          ctx.fill();
        }

        // 姓名首字头像圆
        const avatarColor = root.BadmintonStorage ? root.BadmintonStorage.pickColor(p.name) : '#0d9488';
        ctx.beginPath();
        ctx.arc(CONTENT_X + 18, rowMid, 18, 0, Math.PI * 2);
        ctx.fillStyle = avatarColor;
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 16px ${FONT_STACK}`;
        ctx.fillText((p.name || '?').slice(0, 1), CONTENT_X + 18, rowMid + 1);

        // 姓名 + 标签
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.titleColor;
        ctx.font = `700 20px ${FONT_STACK}`;
        const badge = getRuleBadge(p, session.splitByTime);
        if (badge) {
          ctx.fillText(truncate(ctx, p.name, 260), CONTENT_X + 48, rowMid - 10);
          ctx.fillStyle = theme.mutedColor;
          ctx.font = `500 15px ${FONT_STACK}`;
          ctx.fillText(truncate(ctx, badge, 310), CONTENT_X + 48, rowMid + 13);
        } else {
          ctx.fillText(truncate(ctx, p.name, 300), CONTENT_X + 48, rowMid);
        }

        // 右侧金额与垫付状态
        ctx.textAlign = 'right';
        if (p.paidCents > 0) {
          ctx.fillStyle = theme.titleColor;
          ctx.font = `700 22px ${FONT_STACK}`;
          ctx.fillText(formatMoney(p.shouldPay), CONTENT_X + CONTENT_W, rowMid - 10);

          const netText =
            p.netCents > 0
              ? `已垫${formatMoney(p.paid)} · 应收${formatMoney(p.net)}`
              : p.netCents < 0
                ? `已垫${formatMoney(p.paid)} · 需转${formatMoney(-p.net)}`
                : `已垫${formatMoney(p.paid)} · 已结清`;
          ctx.fillStyle = p.netCents > 0 ? theme.successColor : p.netCents < 0 ? theme.dangerColor : theme.mutedColor;
          ctx.font = `600 14px ${FONT_STACK}`;
          ctx.fillText(netText, CONTENT_X + CONTENT_W, rowMid + 14);
        } else {
          ctx.fillStyle = theme.titleColor;
          ctx.font = `700 22px ${FONT_STACK}`;
          ctx.fillText(formatMoney(p.shouldPay), CONTENT_X + CONTENT_W, rowMid);
        }

        cy += PLAYER_ROW_H;
      });
    }

    if (result.roundingDeltaCents !== 0) {
      cy += 8;
      roundRectPath(ctx, CONTENT_X, cy, CONTENT_W, 34, 8);
      ctx.fillStyle = theme.accentSoft;
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = theme.accent;
      ctx.font = `500 15px ${FONT_STACK}`;
      const deltaMsg =
        result.roundingDeltaCents > 0
          ? `💡 凑整结余 +${formatMoney(result.roundingDelta)}，归入群费 / 主要垫付人`
          : `💡 取整差额 ${formatMoney(result.roundingDelta)}`;
      ctx.fillText(deltaMsg, CONTENT_X + 14, cy + 17);
      cy += 34;
    }

    cy += 32;

    // 6. 转账结算区
    const transferSubtitle =
      result.transfers.length > 0 ? `最优 ${result.transfers.length} 笔结清` : '无需转账';
    drawSectionHeader('转账结算方案', transferSubtitle);

    if (result.transfers.length > 0) {
      result.transfers.forEach((t) => {
        roundRectPath(ctx, CONTENT_X, cy + 4, CONTENT_W, TRANSFER_ROW_H - 8, 12);
        ctx.fillStyle = theme.transferBg;
        ctx.fill();
        ctx.strokeStyle = theme.transferBorder;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const mid = cy + TRANSFER_ROW_H / 2;
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.titleColor;
        ctx.font = `700 20px ${FONT_STACK}`;
        ctx.fillText(truncate(ctx, `${t.fromName}  →  ${t.toName}`, 420), CONTENT_X + 18, mid);

        ctx.textAlign = 'right';
        ctx.fillStyle = theme.transferAmount;
        ctx.font = `800 23px ${FONT_STACK}`;
        ctx.fillText(formatMoney(t.amount), CONTENT_X + CONTENT_W - 18, mid);

        cy += TRANSFER_ROW_H;
      });
      cy += 18;
    } else {
      roundRectPath(ctx, CONTENT_X, cy + 4, CONTENT_W, 44, 10);
      ctx.fillStyle = '#f0fdf4';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#15803d';
      ctx.font = `600 17px ${FONT_STACK}`;
      ctx.fillText('✅ 账目已全部平衡结清', CONTENT_X + CONTENT_W / 2, cy + 26);
      cy += 54;
    }

    // 7. 收款码区（如开启且已上传）
    if (qrItems.length > 0) {
      drawSectionHeader('扫码转账', '长按识别或扫码付款');
      const boxW = qrItems.length === 1 ? 260 : 292;
      const boxH = 228;
      const gap = 28;
      const totalQrW = qrItems.length * boxW + (qrItems.length - 1) * gap;
      let startX = CONTENT_X + (CONTENT_W - totalQrW) / 2;

      qrItems.forEach((qr) => {
        roundRectPath(ctx, startX, cy + 6, boxW, boxH, 16);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = theme.borderColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // 绘制二维码图片（居中裁剪适配正方形区域）
        const qrSize = 166;
        const qrX = startX + (boxW - qrSize) / 2;
        const qrY = cy + 20;

        ctx.save();
        roundRectPath(ctx, qrX, qrY, qrSize, qrSize, 10);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.clip();

        const iw = qr.img.naturalWidth || qr.img.width;
        const ih = qr.img.naturalHeight || qr.img.height;
        const scale = Math.min(qrSize / iw, qrSize / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(qr.img, qrX + (qrSize - dw) / 2, qrY + (qrSize - dh) / 2, dw, dh);
        ctx.restore();

        // 底部标识文字
        ctx.textAlign = 'center';
        ctx.fillStyle = qr.color;
        ctx.font = `700 16px ${FONT_STACK}`;
        ctx.fillText(qr.label, startX + boxW / 2, qrY + qrSize + 24);

        startX += boxW + gap;
      });
      cy += 244 + 16;
    }

    // 8. 底部落款
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CONTENT_X, cy + 4);
    ctx.lineTo(CONTENT_X + CONTENT_W, cy + 4);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 15px ${FONT_STACK}`;
    ctx.fillText('由「羽账」生成 · 愿每场羽毛球都打得尽兴 🏸', W / 2, cy + 38);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: W,
      height: TOTAL_H,
    };
  }

  function downloadPoster(dataUrl, filename) {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename || `羽账_${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  root.BadmintonPoster = {
    renderPoster,
    downloadPoster,
  };
})(typeof self !== 'undefined' ? self : this);
