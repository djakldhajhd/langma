const auth = require('../../../../utils/auth');
const api = require('../../../../utils/api');
const payment = require('../../../../utils/payment');
const rental = require('../../../../utils/rental');

// 将退款处理状态转换为顾客可读的文字。
function refundStatusText(value) {
  return { processing: '退款确认中', success: '退款成功', failed: '退款失败' }[value] || '处理中';
}

// 将交易状态转换为顾客可读的文字。
function paymentStatusText(value) {
  return { creating: '交易确认中', created: '待支付', paid: '支付成功', closed: '交易已关闭', cancelled: '已取消', failed: '支付失败' }[value] || '待确认';
}

Page({
  data: { orderId: '', order: null, payment: null, payments: [], activePayment: null, customerRefundRequest: null, refundReason: '', refund: { totalText: '0.00', processingText: '0.00', failedCount: 0, list: [] }, events: [], settings: {}, loading: false, busy: false, error: '' },
  // 接收路由参数并初始化当前页面。
  onLoad(query) {
    const orderId = query.id || query.orderId || '';
    this.pageActive = true;
    this.setData({ orderId });
    if (!auth.ensureLogin('/subpackages/rental/pages/orderDetail/orderDetail?id=' + encodeURIComponent(orderId))) return Promise.resolve();
    return this.load();
  },
  // 页面显示时刷新需要恢复或重新读取的状态。
  onShow() { this.pageActive = true; this.setData({ busy: false }); if (this.data.order) this.load(); },
  // 标记页面已离开并使当前请求序号失效。
  deactivate() { this.pageActive = false; this.loadRequestId = (this.loadRequestId || 0) + 1; this.actionRequestId = (this.actionRequestId || 0) + 1; },
  // 页面隐藏时让进行中的界面更新失效。
  onHide() { this.deactivate(); },
  // 页面卸载时使未完成的请求无法再写入界面。
  onUnload() { this.deactivate(); },
  // 读取当前顾客订单的支付、退款与操作状态并刷新详情。
  async load() {
    const requestId = (this.loadRequestId || 0) + 1;
    this.loadRequestId = requestId;
    this.setData({ loading: true, error: '' });
    try {
      const detail = api.normalizeOrderDetail(await api.call('getOrderDetail', { orderId: this.data.orderId }));
      if (!this.pageActive || requestId !== this.loadRequestId) return;
      const order = Object.assign({}, detail.order, {
        statusText: rental.statusText(detail.order.status),
        addressText: rental.addressText(detail.order.address),
        depositPlanText: detail.order.depositPlan && detail.order.depositPlan.provider === 'standard' ? '标准押金' : '押金方案'
      });
      if (order.billingMode === 'manual_installment') {
        Object.assign(order, detail.installmentSummary || {});
        order.ownershipText = order.ownership === 'customer' ? '设备归您所有' : '设备归商家所有';
        order.depositRefundStatusText = { not_due: '尚未到退押条件', pending: '待退押', processing: '退押确认中', success: '押金已退还', failed: '退押失败，等待商家处理' }[order.depositRefundStatus] || '退押状态待确认';
        order.initialText = rental.money(order.initialAmount);
        order.paidRentText = rental.money(order.paidRentAmount);
        order.remainingRentText = rental.money(order.remainingRentAmount);
        order.installments = (order.installments || []).map(bill => Object.assign({}, bill, {
          amountText: rental.money(bill.amount), dueAtText: rental.dateTime(bill.dueAt), statusText: bill.status === 'paid' ? '已付' : '未付'
        }));
      }
      const paymentView = detail.payment && Object.assign({}, detail.payment, { statusText: paymentStatusText(detail.payment.status) });
      const refund = Object.assign({}, detail.refund, {
        list: (detail.refund.list || []).map(item => Object.assign({}, item, { statusText: refundStatusText(item.status) }))
      });
      const events = detail.events.map(item => Object.assign({}, item, { title: rental.eventText(item) }));
      const payments = (detail.payments || []).map(item => Object.assign({}, item, {
        amountText: rental.money(item.amount), statusText: paymentStatusText(item.status),
        purposeText: { initial: '首付', installment: '本期期款', payoff: '提前付清' }[item.purpose] || '付款', paidAtText: item.paidAt ? rental.dateTime(item.paidAt) : ''
      }));
      for (const item of payments) {
        if (this.paymentRequestIds && this.paymentRequestIds[item.purpose] === item.requestId && ['paid', 'closed'].includes(item.status)) delete this.paymentRequestIds[item.purpose];
      }
      const activePayment = payments.find(item => item.paymentId === order.activePaymentId && ['creating', 'created'].includes(item.status)) || null;
      this.setData({ order, payment: paymentView, payments, activePayment, customerRefundRequest: detail.customerRefundRequest, refund, events, settings: detail.settings });
    } catch (e) {
      if (this.pageActive && requestId === this.loadRequestId) this.setData({ error: e.message || '订单详情加载失败' });
    } finally {
      if (this.pageActive && requestId === this.loadRequestId) this.setData({ loading: false });
    }
  },
  // 打开取消确认对话框并返回用户选择。
  confirmCancel() {
    return new Promise(resolve => my.confirm({
      title: '取消待支付订单？',
      content: this.data.order && this.data.order.billingMode === 'manual_installment' ? '服务端确认交易关闭后才能取消。待确认期间库存继续保留，请勿重复支付。' : '取消后预占库存将释放，订单不可继续支付。',
      confirmButtonText: '确认取消',
      success: result => resolve(!!result.confirm),
      fail: () => resolve(false)
    }));
  },
  // 请求云端取消允许取消的订单并刷新结果。
  async cancel() {
    if (!this.pageActive || this.data.busy || !this.data.order || !['pending_pay', 'cancelling'].includes(this.data.order.status)) return;
    const actionRequestId = (this.actionRequestId || 0) + 1;
    this.actionRequestId = actionRequestId;
    if (this.data.order.status !== 'cancelling' && !await this.confirmCancel()) return;
    if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
    this.setData({ busy: true });
    try {
      if (!this.cancelRequestId) this.cancelRequestId = rental.requestId('CANCEL');
      const cancelled = await api.call('cancelOrder', { orderId: this.data.order.id, requestId: this.cancelRequestId });
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      if (this.pageActive && actionRequestId === this.actionRequestId && cancelled && cancelled.status) {
        this.setData({ order: Object.assign({}, this.data.order, { status: cancelled.status, statusText: rental.statusText(cancelled.status) }) });
      }
      await this.load();
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      if (cancelled && cancelled.status === 'cancelling') my.showToast({ type: 'none', content: '取消确认中，库存继续保留，请稍后查询' });
      else { this.cancelRequestId = ''; my.showToast({ content: '订单已取消' }); }
    } catch (e) {
      if (this.pageActive && actionRequestId === this.actionRequestId) my.alert({ title: e.message || '取消订单失败' });
    } finally {
      if (this.pageActive && actionRequestId === this.actionRequestId) this.setData({ busy: false });
    }
  },
  // 发起当前订单允许的支付操作并同步显示状态。
  pay() { return this.submitPayment(this.data.order && this.data.order.status === 'pending_pay' ? 'initial' : 'installment'); },
  // 确认顾客选择后发起剩余期款的提前付清。
  payoff() { return this.submitPayment('payoff'); },
  // 根据订单记录恢复待确认的付款流程。
  resumePayment() { return this.data.activePayment ? this.submitPayment(this.data.activePayment.purpose) : Promise.resolve(); },
  // 提交选定的支付用途并用请求标识控制重试。
  async submitPayment(purpose) {
    const order = this.data.order;
    if (!this.pageActive || this.data.busy || !order) return;
    const manual = order.billingMode === 'manual_installment';
    const active = this.data.activePayment;
    const resume = manual && order.activePaymentId && active && active.paymentId === order.activePaymentId && active.purpose === purpose;
    if (manual && order.activePaymentId) {
      if (resume ? !order.canResumePayment : purpose === 'installment' ? !order.canSwitchInstallment : purpose === 'payoff' ? !order.canSwitchPayoff : true) return;
    } else if (manual ? (purpose === 'initial' ? order.status !== 'pending_pay' : purpose === 'installment' ? !order.canPayInstallment : !order.canPayoff) : order.status !== 'pending_pay') return;
    const actionRequestId = (this.actionRequestId || 0) + 1;
    this.actionRequestId = actionRequestId;
    this.setData({ busy: true });
    try {
      if (purpose === 'payoff' && !resume) {
        const confirmed = await new Promise(resolve => my.confirm({ title: '提前付清全部剩余期款？', content: '本次支付 ¥' + rental.money(order.remainingRentAmount) + '，不抵扣押金。到账后设备归您所有，押金另行原路退还。', confirmButtonText: '确认付清', cancelButtonText: '暂不付清', success: result => resolve(!!result.confirm), fail: () => resolve(false) }));
        if (!confirmed || !this.pageActive || actionRequestId !== this.actionRequestId) return;
      }
      this.paymentRequestIds = this.paymentRequestIds || {};
      if (!resume && !this.paymentRequestIds[purpose]) this.paymentRequestIds[purpose] = rental.requestId(purpose.toUpperCase());
      const options = resume ? { purpose, ...(active.requestId ? { requestId: active.requestId } : {}) } : { purpose, requestId: this.paymentRequestIds[purpose] };
      const result = await payment.payOrder(order.id, manual ? options : {});
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      if (!result.paid && !result.cancelled) my.showToast({ type: 'none', content: '支付结果确认中，请稍后刷新' });
      if (result.paid || result.paymentStatus === 'trade_closed') delete this.paymentRequestIds[purpose];
      await this.load();
    } catch (e) {
      if (this.pageActive && actionRequestId === this.actionRequestId) my.alert({ title: e.message || '支付失败' });
    } finally {
      if (this.pageActive && actionRequestId === this.actionRequestId) this.setData({ busy: false });
    }
  },
  // 主动查询支付宝交易状态并刷新详情。
  async queryPayment() {
    const order = this.data.order;
    if (!this.pageActive || this.data.busy || !order || !order.activePaymentId) return;
    const actionRequestId = (this.actionRequestId || 0) + 1;
    this.actionRequestId = actionRequestId;
    this.setData({ busy: true });
    try {
      await api.call('queryPayment', { orderId: order.id, paymentId: order.activePaymentId });
      if (this.pageActive && actionRequestId === this.actionRequestId) await this.load();
    } catch (e) { if (this.pageActive && actionRequestId === this.actionRequestId) my.alert({ title: e.message || '支付查询失败，请稍后重试' }); }
    finally { if (this.pageActive && actionRequestId === this.actionRequestId) this.setData({ busy: false }); }
  },
  // 更新顾客录入的退款原因。
  changeRefundReason(e) { this.setData({ refundReason: e.detail.value }); },
  // 提交顾客退款申请并显示云端结果。
  async requestRefund() {
    const order = this.data.order;
    const current = this.data.customerRefundRequest || order && order.customerRefundRequest;
    if (this.data.busy || !order || order.status !== 'pending_confirm' ||
        current && (current.status === 'pending' || current.status === 'approved')) return;
    const reason = (this.data.refundReason || '').trim();
    if (reason.length > 200) {
      my.alert({ title: '申请原因不能超过200个字符' });
      return;
    }
    const actionRequestId = (this.actionRequestId || 0) + 1;
    this.actionRequestId = actionRequestId;
    this.setData({ busy: true });
    try {
      if (!this.refundRequestId) this.refundRequestId = rental.requestId('CUSTOMER_REFUND');
      const result = await api.call('requestOrderRefund', {
        orderId: order.id, requestId: this.refundRequestId, reason
      });
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      this.setData({ customerRefundRequest: result.request });
      await this.load();
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      this.refundRequestId = '';
      my.showToast({ content: '退款申请已提交' });
    } catch (e) {
      if (this.pageActive && actionRequestId === this.actionRequestId) {
        my.alert({ title: e.message || '退款申请提交失败' });
      }
    } finally {
      if (this.pageActive && actionRequestId === this.actionRequestId) this.setData({ busy: false });
    }
  },
  // 重新读取订单详情并刷新当前界面。
  retry() { this.load(); },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); }
});
