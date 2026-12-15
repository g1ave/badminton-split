/**
 * 羽账 (Badminton Split) - 本地存储、常用球友、历史账单与图片压缩模块
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'yuzhang_badminton_v1';

  const AVATAR_COLORS = [
    '#0d9488',
    '#2563eb',
    '#db2777',
    '#ea580c',
    '#7c3aed',
    '#059669',
    '#d97706',
    '#4f46e5',
  ];

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function pickColor(seed) {
    let hash = 0;
    const str = String(seed || '');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) % 997;
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  function defaultSettings() {
    return {
      defaultVenue: '羽毛球馆',
      defaultCourtHourly: 80,
      defaultShuttleName: '亚狮龙5号',
      defaultShuttleTubePrice: 130,
      defaultShuttlePerTube: 12,
      defaultDuration: 2,
      roundingMode: 'cent',
      femaleDiscountValue: 10,
      wechatQrDataUrl: '',
      alipayQrDataUrl: '',
      includeQrInPoster: true,
      posterTheme: 'court',
    };
  }

  function defaultRoster() {
    return [
      { id: 'r_1', name: '小明', tag: 'male', defaultRuleType: 'normal', defaultRuleValue: 0, color: '#0d9488' },
      { id: 'r_2', name: '小红', tag: 'female', defaultRuleType: 'discount_amount', defaultRuleValue: 10, color: '#db2777' },
      { id: 'r_3', name: '阿强', tag: 'male', defaultRuleType: 'normal', defaultRuleValue: 0, color: '#2563eb' },
      { id: 'r_4', name: '小琳', tag: 'female', defaultRuleType: 'discount_amount', defaultRuleValue: 10, color: '#7c3aed' },
      { id: 'r_5', name: '老王', tag: 'beginner', defaultRuleType: 'fixed', defaultRuleValue: 30, color: '#ea580c' },
    ];
  }

  function createSampleSession(settings) {
    const s = settings || defaultSettings();
    const p1 = uid('p');
    const p2 = uid('p');
    const p3 = uid('p');
    const p4 = uid('p');

    return {
      id: uid('sess'),
      historyId: null,
      title: '周三晚羽毛球局',
      date: todayStr(),
      venue: s.defaultVenue || '奥体羽毛球馆',
      defaultDuration: s.defaultDuration || 2,
      splitByTime: true,
      roundingMode: s.roundingMode || 'cent',
      courts: [
        {
          id: uid('c'),
          name: '1号场',
          mode: 'hourly',
          hours: 2,
          unitPrice: s.defaultCourtHourly || 80,
          amount: (s.defaultCourtHourly || 80) * 2,
          payerId: p1,
        },
      ],
      shuttles: [
        {
          id: uid('sh'),
          name: s.defaultShuttleName || '亚狮龙5号',
          tubePrice: s.defaultShuttleTubePrice || 130,
          perTube: s.defaultShuttlePerTube || 12,
          usedCount: 6,
          payerId: p2,
        },
      ],
      miscs: [
        {
          id: uid('m'),
          name: '运动饮料',
          amount: 20,
          payerId: p1,
          splitScope: 'all',
          participantIds: [],
        },
      ],
      participants: [
        { id: p1, name: '小明', tag: 'male', hours: 2, ruleType: 'normal', ruleValue: 0, note: '订场', settled: true },
        { id: p2, name: '小红', tag: 'female', hours: 2, ruleType: 'discount_amount', ruleValue: 10, note: '带球', settled: false },
        { id: p3, name: '阿强', tag: 'male', hours: 1.5, ruleType: 'normal', ruleValue: 0, note: '晚到半小时', settled: false },
        { id: p4, name: '老王', tag: 'beginner', hours: 2, ruleType: 'fixed', ruleValue: 30, note: '新手体验价', settled: false },
      ],
    };
  }

  function createEmptySession(settings) {
    const s = settings || defaultSettings();
    const p1 = uid('p');
    return {
      id: uid('sess'),
      historyId: null,
      title: '羽毛球活动',
      date: todayStr(),
      venue: s.defaultVenue || '',
      defaultDuration: s.defaultDuration || 2,
      splitByTime: false,
      roundingMode: s.roundingMode || 'cent',
      courts: [
        {
          id: uid('c'),
          name: '1号场',
          mode: 'hourly',
          hours: s.defaultDuration || 2,
          unitPrice: s.defaultCourtHourly || 80,
          amount: (s.defaultDuration || 2) * (s.defaultCourtHourly || 80),
          payerId: p1,
        },
      ],
      shuttles: [
        {
          id: uid('sh'),
          name: s.defaultShuttleName || '亚狮龙5号',
          tubePrice: s.defaultShuttleTubePrice || 130,
          perTube: s.defaultShuttlePerTube || 12,
          usedCount: 0,
          payerId: p1,
        },
      ],
      miscs: [],
      participants: [
        { id: p1, name: '我', tag: 'male', hours: s.defaultDuration || 2, ruleType: 'normal', ruleValue: 0, note: '', settled: true },
      ],
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const settings = Object.assign(defaultSettings(), parsed.settings || {});
        const roster = Array.isArray(parsed.roster) ? parsed.roster : defaultRoster();
        const history = Array.isArray(parsed.history) ? parsed.history : [];
        const draft = parsed.draft && typeof parsed.draft === 'object' ? parsed.draft : createSampleSession(settings);
        return { settings, roster, history, draft };
      }
    } catch (e) {
      console.warn('读取本地存储失败，将使用默认数据:', e);
    }

    const settings = defaultSettings();
    return {
      settings,
      roster: defaultRoster(),
      history: [],
      draft: createSampleSession(settings),
    };
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error('保存本地存储失败:', e);
      return false;
    }
  }

  /**
   * 压缩上传的收款码图片，避免撑爆 localStorage
   */
  function compressImageFile(file, maxSize = 440) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('请选择图片文件'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('解析图片失败'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxSize || h > maxSize) {
            const scale = Math.min(maxSize / w, maxSize / h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          // 收款码优先高清晰度 JPEG，体积小且二维码边缘清晰
          const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  root.BadmintonStorage = {
    STORAGE_KEY,
    uid,
    todayStr,
    pickColor,
    defaultSettings,
    defaultRoster,
    createSampleSession,
    createEmptySession,
    loadState,
    saveState,
    compressImageFile,
  };
})(typeof self !== 'undefined' ? self : this);
