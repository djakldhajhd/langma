const rental = require('../../../../utils/rental');
const auth = require('../../../../utils/auth');
const api = require('../../../../utils/api');
const payment = require('../../../../utils/payment');
const tabs = rental.orderStatuses;
Page({
  data: { tabs, active: '', activeLabel: '', all: [], visible: [], busy: false, loading: false, error: '' },
  // 页面显示时刷新需要恢复或重新读取的状态。
  onShow() { this.pageActive = true; this.setData({ busy: false }); if (auth.ensureLogin('/subpackages/rental/pages/myOrder/myOrder')) this.reload(); },
  // 下拉刷新时重新加载列表数据。
  onPullDownRefresh() { this.reload().then(() => my.stopPullDownRefresh()); },
  // 重新读取当前筛选条件下的云端订单。
  async reload() {
    const requestId = (this.reloadRequestId || 0) + 1;
    this.reloadRequestId = requestId;
    this.setData({ loading: true, error: '' });
    try {
      const list = (await api.call('getOrderList', { status: this.data.active })).list;
      if (requestId !== this.reloadRequestId) return;
      this.setData({ all: list.map(item => Object.assign({}, item, {
        leaseText: item.period ? item.period + ' 期 · ' + item.days + ' 天 · ' + (item.quantity || 1) + ' 台' : item.days + ' 天',
        statusText: rental.statusText(item.status),
        refundText: rental.refundText(item.refund),
        ...(item.billingMode === 'manual_installment' ? {
          initialText: rental.money(item.initialAmount), remainingRentText: rental.money(item.remainingRentAmount),
          nextDueAtText: rental.dateTime(item.nextDueAt),
          ownershipText: item.ownership === 'customer' ? '设备归您所有' : '设备归商家所有',
          depositRefundStatusText: { not_due: '尚未到退押条件', pending: '待退押', processing: '退押确认中', success: '押金已退还', failed: '退押失败，等待商家处理' }[item.depositRefundStatus] || '退押状态待确认'
        } : {})
      })) });
      this.applyFilter();
    } catch (e) { if (requestId === this.reloadRequestId) this.setData({ error: e.message || '加载失败' }); }
    finally { if (requestId === this.reloadRequestId) this.setData({ loading: false }); }
  },
  // 标记页面已离开并使当前请求序号失效。
  deactivate() { this.pageActive = false; this.reloadRequestId = (this.reloadRequestId || 0) + 1; this.actionRequestId = (this.actionRequestId || 0) + 1; },
  // 页面隐藏时让进行中的界面更新失效。
  onHide() { this.deactivate(); },
  // 页面卸载时使未完成的请求无法再写入界面。
  onUnload() { this.deactivate(); },
  // 应用用户选择的订单状态并重新查询。
  filter(e) {
    const active = e.currentTarget.dataset.value;
    this.setData({ active, activeLabel: active ? tabs.find(t => t.value === active).label : '' });
    return this.reload();
  },
  // 从已加载订单更新当前筛选下的显示列表。
  applyFilter() { this.setData({ visible: this.data.all.filter(item => !this.data.active || item.status === this.data.active) }); },
  // 返回首页继续浏览可租商品。
  browse() { my.reLaunch({ url: '/pages/index/index' }); },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); },
  // 使用订单标识打开对应详情页。
  openDetail(e) { my.navigateTo({ url: '/subpackages/rental/pages/orderDetail/orderDetail?id=' + encodeURIComponent(e.currentTarget.dataset.id) }); },
  // 发起当前订单允许的支付操作并同步显示状态。
  async pay(e) {
    if (!this.pageActive || this.data.busy) return;
    const order = this.data.all.find(item => item.id === e.currentTarget.dataset.id);
    if (!order) return;
    const manual = order.billingMode === 'manual_installment';
    const purpose = e.currentTarget.dataset.purpose || 'initial';
    if (manual && (purpose === 'initial' ? order.status !== 'pending_pay' : purpose === 'installment' ? !order.canPayInstallment : purpose !== 'payoff' || !order.canPayoff)) return;
    const actionRequestId = (this.actionRequestId || 0) + 1;
    this.actionRequestId = actionRequestId;
    this.setData({ busy: true });
    try {
      if (purpose === 'payoff') {
        const confirmed = await new Promise(resolve => my.confirm({ title: '提前付清全部剩余期款？', content: '本次支付 ¥' + rental.money(order.remainingRentAmount) + '，不抵扣押金。到账后设备归您所有，押金另行原路退还。', confirmButtonText: '确认付清', cancelButtonText: '暂不付清', success: result => resolve(!!result.confirm), fail: () => resolve(false) }));
        if (!confirmed || !this.pageActive || actionRequestId !== this.actionRequestId) return;
      }
      const key = order.id + ':' + purpose;
      this.paymentRequestIds = this.paymentRequestIds || {};
      if (manual && this.paymentRequestIds[key]) {
        const detail = api.normalizeOrderDetail(await api.call('getOrderDetail', { orderId: order.id }));
        if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
        if (detail.order && detail.order.id === order.id && detail.payments.some(item => item.purpose === purpose && item.requestId === this.paymentRequestIds[key] && ['paid', 'closed'].includes(item.status))) delete this.paymentRequestIds[key];
      }
      if (!this.paymentRequestIds[key]) this.paymentRequestIds[key] = rental.requestId(purpose.toUpperCase());
      const result = await payment.payOrder(order.id, manual ? { purpose, requestId: this.paymentRequestIds[key] } : {});
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      if (!result.paid && !result.cancelled) my.showToast({ type: 'none', content: '支付结果确认中，请稍后刷新' });
      if (result.paid || result.paymentStatus === 'trade_closed') delete this.paymentRequestIds[key];
      if (!this.pageActive || actionRequestId !== this.actionRequestId) return;
      await this.reload();
    }
    catch (err) { if (this.pageActive && actionRequestId === this.actionRequestId) my.alert({ title: err.message || '支付失败' }); }
    finally { if (this.pageActive && actionRequestId === this.actionRequestId) this.setData({ busy: false }); }
  }
});
