// 取得或创建支持调用云函数的支付宝云客户端。
function getCloudClient() {
  const app = typeof getApp === 'function' ? getApp() : null;
  if (app && typeof app.getCloud === 'function') {
    const client = app.getCloud();
    if (client && typeof client.callFunction === 'function') return client;
  }
  if (app && app.globalData && app.globalData.cloud && typeof app.globalData.cloud.callFunction === 'function') return app.globalData.cloud;
  if (typeof my !== 'undefined' && my.cloud && typeof my.cloud.createCloudContext === 'function') {
    const env = app && app.globalData ? app.globalData.cloudEnv : 'prod';
    const client = my.cloud.createCloudContext({ env });
    if (client && typeof client.init === 'function') client.init();
    if (app && app.globalData) app.globalData.cloud = client;
    if (client && typeof client.callFunction === 'function') return client;
  }
  if (typeof my !== 'undefined' && my.cloud && typeof my.cloud.callFunction === 'function') return my.cloud;
  if (typeof cloud !== 'undefined' && typeof cloud.callFunction === 'function') return cloud;
  return null;
}

// 等待客户端初始化完成并允许失败后重试。
function getCloudReady() {
  const app = typeof getApp === 'function' ? getApp() : null;
  if (app && typeof app.getCloudReady === 'function') return app.getCloudReady();
  const client = getCloudClient();
  if (!client) return Promise.reject(new Error('尚未初始化支付宝云开发'));
  if (client.__ready || typeof client.init !== 'function') return Promise.resolve(client);
  if (client.__initPromise) return client.__initPromise;
  const initPromise = new Promise((resolve, reject) => {
    let settled = false;
    // 标记云客户端已经初始化，让等待中的调用继续执行。
    const ok = () => {
      if (settled) return;
      settled = true;
      client.__ready = true;
      resolve(client);
    };
    // 报告云客户端初始化失败并保留后续重试机会。
    const fail = err => {
      if (settled) return;
      settled = true;
      reject(err || new Error('云开发初始化失败'));
    };
    const result = client.init({ success: ok, fail });
    if (result && typeof result.then === 'function') result.then(ok).catch(fail);
  });
  client.__initPromise = initPromise;
  initPromise.catch(() => {
    if (client.__initPromise === initPromise) client.__initPromise = null;
  });
  return initPromise;
}

// 尝试将网关返回的 JSON 字符串解析为对象。
function parseResult(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch (e) { return value; }
  }
  return value;
}

// 兼容支付宝 SDK 的不同响应包装并取出业务结果。
function unwrapResponse(res) {
  let result = parseResult(res);
  for (let i = 0; i < 5; i += 1) {
    if (result && result.result !== undefined) {
      result = parseResult(result.result);
      continue;
    }
    if (result && result.data && result.data.code !== undefined) {
      result = parseResult(result.data);
      continue;
    }
    break;
  }
  return result;
}

// 在开发日志中记录云调用返回的错误信息。
function logCloud(label, name, value) {
  if (typeof console === 'undefined' || !console.error) return;
  try { console.error(label, name, JSON.stringify(value)); }
  catch (e) { console.error(label, name, value); }
}

// 统一调用云函数并将业务错误转换为客户端异常。
function call(name, data) {
  return getCloudReady().then(client => new Promise((resolve, reject) => {
    let settled = false;
    // 让同一次 SDK 请求的回调与 Promise 最多结算一次。
    const done = fn => value => { if (!settled) { settled = true; fn(value); } };
    // 解开云端结果，业务失败时把错误码和提示传给页面。
    const ok = done(res => {
      const result = unwrapResponse(res);
      if (!result || result.code !== 0) {
        logCloud('[cloud response]', name, res);
        const error = new Error((result && (result.message || result.errorMessage || result.error)) || '服务请求失败');
        error.code = result && result.code;
        reject(error);
        return;
      }
      resolve(result.data);
    });
    // 将 SDK 网络失败转换为页面可处理的异常。
    const fail = done(err => {
      logCloud('[cloud fail]', name, err);
      reject(new Error((err && (err.errorMessage || err.message)) || '网络连接失败'));
    });
    const promise = client.callFunction({ name, data: data || {}, success: ok, fail });
    if (promise && typeof promise.then === 'function') promise.then(ok).catch(fail);
  }));
}

// 统一云端报价字段并格式化本次应支付金额。
function normalizeBill(data) {
  const currentPaymentAmount = data.billingMode === 'manual_installment' ? data.initialAmount : data.totalAmount;
  return Object.assign({}, data, {
    start: data.startDate,
    end: data.endDate,
    rent: data.rentAmount,
    deposit: data.payableDepositAmount,
    total: data.totalAmount,
    initialAmount: data.initialAmount,
    totalAmount: data.totalAmount,
    currentPaymentAmount,
    currentPaymentText: Number.isSafeInteger(currentPaymentAmount) ? (currentPaymentAmount / 100).toFixed(2) : '',
    payableDepositText: data.payableDepositText || data.depositText
  });
}

// 兼容不同商品价格字段并填充展示文本。
function normalizeGoods(data) {
  const periodPriceText = data.periodPriceText || data.periodText ||
    (Number.isSafeInteger(data.periodPrice) && data.periodPrice > 0 ? (data.periodPrice / 100).toFixed(2) : '0.00');
  return Object.assign({}, data, {
    periodPriceText
  });
}

// 对齐订单详情、支付记录和退款事件的返回结构。
function normalizeOrderDetail(data) {
  const value = data || {};
  return {
    order: value.order || null,
    payment: value.payment || null,
    payments: Array.isArray(value.payments) ? value.payments : [],
    installmentSummary: value.installmentSummary || (value.order && value.order.billingMode === 'manual_installment' ? value.order : null),
    customerRefundRequest: value.order && value.order.customerRefundRequest || null,
    refund: value.refund || { totalAmount: 0, totalText: '0.00', processingAmount: 0, processingText: '0.00', failedCount: 0, list: [] },
    events: Array.isArray(value.events) ? value.events : [],
    settings: value.settings || {}
  };
}

module.exports = { call, normalizeBill, normalizeGoods, normalizeOrderDetail };
