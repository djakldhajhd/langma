// 金额统一使用整数分，防止浮点数计算误差。
const periods = [1, 3, 6, 12];
const orderStatuses = [
  { value: '', label: '全部' },
  { value: 'pending_pay', label: '待支付' },
  { value: 'pending_confirm', label: '待确认' },
  { value: 'pending_delivery', label: '待交付' },
  { value: 'renting', label: '租赁中' },
  { value: 'pending_inspection', label: '待验收' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
  { value: 'cancelled_refunded', label: '已取消并退款' },
  { value: 'cancelling', label: '取消确认中' }
];
// 将整数分格式化为两位小数的金额文本。
function money(value) { return (value / 100).toFixed(2); }
// 将时间转换为上海时区的租赁状态展示文本。
function dateTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '首付到账后确定';
  return new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}
// 将订单状态转换为顾客端状态标签。
function statusText(value) {
  const status = orderStatuses.find(item => item.value === value);
  return status ? status.label : '处理中';
}
// 生成订单状态变更或关键事件的时间线文案。
function eventText(event) {
  if (event && event.fromStatus && event.toStatus) return statusText(event.fromStatus) + ' → ' + statusText(event.toStatus);
  const labels = { created: '订单已创建', paid: '支付成功', cancelled: '订单已取消', expired: '订单已超时取消', refund_success: '退款完成', late_payment: '支付待人工处理' };
  return labels[event && event.type] || event && event.note || '订单状态更新';
}
// 按处理中、失败、完成的优先顺序显示退款摘要。
function refundText(refund) {
  if (!refund) return '';
  if (refund.processingAmount) return '退款处理中 ¥' + refund.processingText;
  if (refund.failedCount) return '退款失败 ' + refund.failedCount + ' 笔';
  if (refund.totalAmount) return '已退款 ¥' + refund.totalText;
  return '';
}
// 为需要重试的下单或支付动作生成请求标识。
function requestId(prefix) {
  return (prefix || 'REQ') + '-' + Date.now() + '-' + Math.floor(Math.random() * 1000000000);
}
// 把订单地址字段拼成可阅读的文本。
function addressText(address) {
  if (!address) return '';
  return [address.province, address.city, address.district, address.detail].filter(Boolean).join(' ');
}
// 取得当前环境使用的起租日期字符串。
function today() {
  const d = new Date();
  // 把日期中的单数字段补为两位。
  const pad = n => ('0' + n).slice(-2);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
module.exports = { periods, orderStatuses, money, dateTime, statusText, eventText, refundText, requestId, addressText, today };
