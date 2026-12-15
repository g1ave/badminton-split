const assert = require('assert');
const calc = require('../js/calculator.js');

function test(name, fn) {
  try {
    fn();
    console.log(`✅ ${name}`);
  } catch (err) {
    console.error(`❌ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

test('1. 基础均摊 + 羽毛球按颗精确计费 + 最大余数分账零误差', () => {
  const res = calc.calculateSession({
    title: '周三羽毛球',
    splitByTime: false,
    roundingMode: 'cent',
    courts: [{ id: 'c1', name: '1号场', mode: 'hourly', hours: 2, unitPrice: 80, payerId: 'p1' }],
    shuttles: [{ id: 's1', name: '亚狮龙5号', tubePrice: 130, perTube: 12, usedCount: 8, payerId: 'p1' }],
    miscs: [],
    participants: [
      { id: 'p1', name: '小明', hours: 2, ruleType: 'normal' },
      { id: 'p2', name: '小红', hours: 2, ruleType: 'normal' },
      { id: 'p3', name: '小刚', hours: 2, ruleType: 'normal' },
    ],
  });

  // 场地 160 + 球费 130 * 8 / 12 = 86.67 => 246.67
  assert.strictEqual(res.courtTotalCents, 16000);
  assert.strictEqual(res.shuttleTotalCents, 8667);
  assert.strictEqual(res.totalCostCents, 24667);
  const sumShouldPay = res.playerResults.reduce((s, p) => s + p.shouldPayCents, 0);
  assert.strictEqual(sumShouldPay, 24667, '总应付之和必须严格等于总费用');
  assert.strictEqual(res.transfers.length, 2);
});

test('2. 按参与时长分摊（迟到/早退）', () => {
  const res = calc.calculateSession({
    splitByTime: true,
    roundingMode: 'cent',
    courts: [{ id: 'c1', name: '1号场', mode: 'fixed', amount: 200, payerId: 'p1' }],
    shuttles: [],
    miscs: [],
    participants: [
      { id: 'p1', name: '全场A', hours: 2, ruleType: 'normal' },
      { id: 'p2', name: '全场B', hours: 2, ruleType: 'normal' },
      { id: 'p3', name: '半场C', hours: 1, ruleType: 'normal' },
    ],
  });

  // 权重 2:2:1 => 80, 80, 40
  assert.strictEqual(res.playerResults[0].shouldPay, 80);
  assert.strictEqual(res.playerResults[1].shouldPay, 80);
  assert.strictEqual(res.playerResults[2].shouldPay, 40);
});

test('3. 女生固定减免 ¥10，且严格保持差额 ¥10 并总和平衡', () => {
  const res = calc.calculateSession({
    splitByTime: false,
    courts: [{ id: 'c1', mode: 'fixed', amount: 200, payerId: 'p1' }],
    shuttles: [],
    miscs: [],
    participants: [
      { id: 'p1', name: '男1', tag: 'male', ruleType: 'normal' },
      { id: 'p2', name: '男2', tag: 'male', ruleType: 'normal' },
      { id: 'p3', name: '女1', tag: 'female', ruleType: 'discount_amount', ruleValue: 10 },
      { id: 'p4', name: '女2', tag: 'female', ruleType: 'discount_amount', ruleValue: 10 },
    ],
  });

  assert.strictEqual(res.playerResults[0].shouldPay, 55);
  assert.strictEqual(res.playerResults[1].shouldPay, 55);
  assert.strictEqual(res.playerResults[2].shouldPay, 45);
  assert.strictEqual(res.playerResults[3].shouldPay, 45);
});

test('4. 混合规则：按时长 + 折扣 + 减免 + 一口价 + 免单', () => {
  const res = calc.calculateSession({
    splitByTime: true,
    courts: [{ id: 'c1', mode: 'fixed', amount: 270, payerId: 'p1' }],
    shuttles: [],
    miscs: [],
    participants: [
      { id: 'p1', name: '普通2h', hours: 2, ruleType: 'normal' },
      { id: 'p2', name: '普通1h', hours: 1, ruleType: 'normal' },
      { id: 'p3', name: '女生2h减10', hours: 2, ruleType: 'discount_amount', ruleValue: 10 },
      { id: 'p4', name: '新手一口价30', hours: 2, ruleType: 'fixed', ruleValue: 30 },
      { id: 'p5', name: '寿星免单', hours: 2, ruleType: 'free' },
    ],
  });

  // 总270 - 一口价30 = 240
  // 剩余权重 2 + 1 + 2 = 5, sumD = 10 => u = (240 + 10) / 5 = 50/h
  // p1=100, p2=50, p3=90, p4=30, p5=0 => sum = 270
  assert.strictEqual(res.playerResults[0].shouldPay, 100);
  assert.strictEqual(res.playerResults[1].shouldPay, 50);
  assert.strictEqual(res.playerResults[2].shouldPay, 90);
  assert.strictEqual(res.playerResults[3].shouldPay, 30);
  assert.strictEqual(res.playerResults[4].shouldPay, 0);
});

test('5. 减免额超过应付额时自动钳位至 0 而不出现负数', () => {
  const res = calc.calculateSession({
    splitByTime: false,
    courts: [{ id: 'c1', mode: 'fixed', amount: 15, payerId: 'p1' }],
    shuttles: [],
    miscs: [],
    participants: [
      { id: 'p1', name: '男1', ruleType: 'normal' },
      { id: 'p2', name: '女1', ruleType: 'discount_amount', ruleValue: 20 },
    ],
  });

  assert.strictEqual(res.playerResults[0].shouldPay, 15);
  assert.strictEqual(res.playerResults[1].shouldPay, 0);
});

test('6. 多人垫付最优转账结算（A订场 + B带球）', () => {
  const res = calc.calculateSession({
    splitByTime: false,
    courts: [{ id: 'c1', mode: 'fixed', amount: 160, payerId: 'p1' }],
    shuttles: [{ id: 's1', tubePrice: 120, perTube: 12, usedCount: 9, payerId: 'p2' }], // 90
    miscs: [],
    participants: [
      { id: 'p1', name: 'A', ruleType: 'normal' },
      { id: 'p2', name: 'B', ruleType: 'normal' },
      { id: 'p3', name: 'C', ruleType: 'normal' },
      { id: 'p4', name: 'D', ruleType: 'normal' },
    ],
  });

  // Total 250 => 62.5 each
  // Nets: A=+97.5, B=+27.5, C=-62.5, D=-62.5
  assert.strictEqual(res.transfers.length, 3);
  const netCheck = { p1: 9750, p2: 2750, p3: -6250, p4: -6250 };
  for (const t of res.transfers) {
    netCheck[t.fromId] += t.cents;
    netCheck[t.toId] -= t.cents;
  }
  assert.deepStrictEqual(netCheck, { p1: 0, p2: 0, p3: 0, p4: 0 });
});

test('7. 指定人分摊杂费（只有2人买了饮料）', () => {
  const res = calc.calculateSession({
    splitByTime: false,
    courts: [{ id: 'c1', mode: 'fixed', amount: 100, payerId: 'p1' }],
    shuttles: [],
    miscs: [
      { id: 'm1', name: '电解质水', amount: 20, payerId: 'p2', splitScope: 'selected', participantIds: ['p2', 'p3'] },
    ],
    participants: [
      { id: 'p1', name: 'A', ruleType: 'normal' },
      { id: 'p2', name: 'B', ruleType: 'normal' },
      { id: 'p3', name: 'C', ruleType: 'normal' },
      { id: 'p4', name: 'D', ruleType: 'normal' },
    ],
  });

  // 场地每人25，饮料 p2,p3 各10 => p1=25, p2=35, p3=35, p4=25
  assert.strictEqual(res.playerResults[0].shouldPay, 25);
  assert.strictEqual(res.playerResults[1].shouldPay, 35);
  assert.strictEqual(res.playerResults[2].shouldPay, 35);
  assert.strictEqual(res.playerResults[3].shouldPay, 25);
  assert.strictEqual(res.totalCost, 120);
});

test('8. 向上取整到元（凑整结余归主要垫付人/群费）', () => {
  const res = calc.calculateSession({
    splitByTime: false,
    roundingMode: 'ceil_yuan',
    courts: [{ id: 'c1', mode: 'fixed', amount: 100, payerId: 'p1' }],
    shuttles: [],
    miscs: [],
    participants: [
      { id: 'p1', name: 'A', ruleType: 'normal' },
      { id: 'p2', name: 'B', ruleType: 'normal' },
      { id: 'p3', name: 'C', ruleType: 'normal' },
    ],
  });

  // 33.34 -> 34 each => collected 102, delta = +2
  assert.strictEqual(res.playerResults[0].shouldPay, 34);
  assert.strictEqual(res.playerResults[1].shouldPay, 34);
  assert.strictEqual(res.playerResults[2].shouldPay, 34);
  assert.strictEqual(res.roundingDelta, 2);
  // B -> A 34, C -> A 34
  assert.strictEqual(res.transfers.length, 2);
  assert.strictEqual(res.transfers[0].amount, 34);
  assert.strictEqual(res.transfers[1].amount, 34);
});

test('9. 微信接龙名单解析', () => {
  const text = `
#接龙
周三晚羽毛球 19:00-21:00
1. 小明
2. 小红 女
3. 阿强 1.5h
4. 老王 半场 新手
5、Lisa (妹子) 1小时
  `;
  const list = calc.parseRelayText(text, 2);
  assert.strictEqual(list.length, 5);
  assert.deepStrictEqual(list[0], { name: '小明', tag: 'male', hours: 2, ruleType: 'normal', ruleValue: 0 });
  assert.deepStrictEqual(list[1], { name: '小红', tag: 'female', hours: 2, ruleType: 'normal', ruleValue: 0 });
  assert.deepStrictEqual(list[2], { name: '阿强', tag: 'male', hours: 1.5, ruleType: 'normal', ruleValue: 0 });
  assert.deepStrictEqual(list[3], { name: '老王', tag: 'beginner', hours: 1, ruleType: 'normal', ruleValue: 0 });
  assert.deepStrictEqual(list[4], { name: 'Lisa', tag: 'female', hours: 1, ruleType: 'normal', ruleValue: 0 });
});

test('10. 微信文字账单输出格式检查', () => {
  const session = {
    title: '周五晚羽毛球',
    date: '2026-12-15',
    venue: '奥体羽毛球馆',
    splitByTime: true,
    courts: [{ id: 'c1', name: '3号场', mode: 'hourly', hours: 2, unitPrice: 80, payerId: 'p1' }],
    shuttles: [{ id: 's1', name: '威克多比赛3号', tubePrice: 120, perTube: 12, usedCount: 6, payerId: 'p2' }],
    miscs: [],
    participants: [
      { id: 'p1', name: '小明', tag: 'male', hours: 2, ruleType: 'normal' },
      { id: 'p2', name: '小红', tag: 'female', hours: 2, ruleType: 'discount_amount', ruleValue: 10 },
    ],
  };
  const res = calc.calculateSession(session);
  const text = calc.formatWeChatBill(session, res);
  assert.ok(text.includes('周五晚羽毛球'));
  assert.ok(text.includes('奥体羽毛球馆'));
  assert.ok(text.includes('转账结算方案'));
  assert.ok(text.includes('小红 → 小明'));
});

if (!process.exitCode) {
  console.log('\n🎉 全部 10 项核心计算测试通过！');
}
