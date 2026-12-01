const api = require('./api');

// 调用支付宝收银台并标准化其客户端结果。
function tradePay(tradeNO) {
  return new Promise((resolve, reject) => my.tradePay({
    tradeNO,
    success: result => resolve(String(result.resultCode || '')),
    fail: error => reject(new Error(error && error.errorMessage || '支付未完成'))
  }));
}

// 创建或复用订单交易，支付后由云端主动查单确认到账。
async function payOrder(orderId, options = {}) {
  const created = await api.call('createPayment', Object.assign({ orderId }, options.purpose ? { purpose: options.purpose } : {}, options.requestId ? { requestId: options.requestId } : {}));
  if (!created || !created.tradeNO) throw new Error('支付交易创建失败');
  let resultCode;
  try { resultCode = await tradePay(created.tradeNO); }
  catch (error) { if (!created.paymentId) throw error; }
  if (created.paymentId) {
    const queried = await api.call('queryPayment', { orderId, paymentId: created.paymentId });
    return Object.assign({ cancelled: resultCode === '6001' }, queried);
  }
  if (resultCode === '6001') return { paid: false, cancelled: true, paymentStatus: 'cancelled' };
  if (!['9000', '8000', '6002', '6004'].includes(resultCode)) {
    return { paid: false, cancelled: false, paymentStatus: 'failed' };
  }
  const queried = await api.call('queryPayment', { orderId });
  return Object.assign({ cancelled: false }, queried);
}

module.exports = { payOrder };
