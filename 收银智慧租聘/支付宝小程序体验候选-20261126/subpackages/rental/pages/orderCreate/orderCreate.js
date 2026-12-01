const rental = require('../../../../utils/rental');
const auth = require('../../../../utils/auth');
const api = require('../../../../utils/api');
const payment = require('../../../../utils/payment');
const { availablePeriods } = require('../../../../utils/catalog');
Page({
  data: { device: null, start: '', end: '', periods: rental.periods, period: 1, quantity: 1, sn: '', contactName: '', contactPhone: '', addressDetail: '', remark: '', bill: {}, submitting: false },
  // 接收商品、期数和数量后从云端加载下单数据。
  onLoad(query) {
    this.pageActive = true;
    return this.loadRemote(query);
  },
  // 从云端读取商品与可选租期，忽略已过时的结果。
  async loadRemote(query) {
    const requestId = (this.loadRequestId || 0) + 1;
    this.loadRequestId = requestId;
    try {
      const detail = await api.call('getGoodsDetail', { goodsId: query.id });
      if (!this.pageActive || requestId !== this.loadRequestId) return;
      const device = api.normalizeGoods(detail.goods);
      const today = rental.today();
      const periods = availablePeriods(device);
      if (!periods.length) throw new Error('商品暂无可用方案');
      const period = periods.includes(Number(query.period)) ? Number(query.period) : periods[0];
      const requested = Number(query.quantity);
      const quantity = Number.isInteger(requested) && requested >= 1 && requested <= device.stock ? requested : 1;
      this.setData({ device, periods, periodPriceText: device.periodPriceText, period, quantity, start: today });
      await this.recalculate({ period, quantity, start: today });
    } catch (e) { if (this.pageActive && requestId === this.loadRequestId) my.alert({ title: e.message || '商品加载失败', success: () => my.navigateBack() }); }
  },
  // 标记页面已离开并使当前请求序号失效。
  deactivate() { this.pageActive = false; this.loadRequestId = (this.loadRequestId || 0) + 1; this.quoteRequestId = (this.quoteRequestId || 0) + 1; this.submitRequestId = (this.submitRequestId || 0) + 1; },
  // 页面隐藏时让进行中的界面更新失效。
  onHide() { this.deactivate(); },
  // 页面卸载时使未完成的请求无法再写入界面。
  onUnload() { this.deactivate(); },
  // 页面显示时刷新需要恢复或重新读取的状态。
  onShow() { this.pageActive = true; },
  // 打开日期选择器并在日期变更后重新报价。
  chooseStart() {
    if (this.data.submitting) return;
    my.datePicker({ format: 'yyyy-MM-dd', currentDate: this.data.start, startDate: rental.today(),
      success: res => {
        if (!res.date) return;
        this.recalculate({ start: res.date });
      }
    });
  },
  // 更新用户选择的期数并请求云端报价。
  selectPeriod(e) { this.recalculate({ period: Number(e.currentTarget.dataset.period) }); },
  // 尝试增加租赁数量并刷新报价。
  increase() { this.recalculate({ quantity: this.data.quantity + 1 }); },
  // 尝试减少租赁数量并刷新报价。
  decrease() { this.recalculate({ quantity: this.data.quantity - 1 }); },
  // 调用云端报价并仅应用最后一次有效请求的结果。
  recalculate(changes) {
    if (this.data.submitting) return;
    const requestId = (this.quoteRequestId || 0) + 1;
    this.quoteRequestId = requestId;
    const next = Object.assign({}, this.data, changes);
    try {
      return api.call('quoteRental', { goodsId: next.device.id, startDate: next.start, period: next.period, quantity: next.quantity, requestedProvider: 'standard' })
        .then(data => {
          if (this.pageActive === false || requestId !== this.quoteRequestId) return;
          const bill = api.normalizeBill(data);
          this.setData(Object.assign({}, changes, { bill, end: bill.end, periodPriceText: rental.money(bill.periodPrice) }));
        })
        .catch(e => { if (this.pageActive && requestId === this.quoteRequestId) my.alert({ title: e.message || '报价失败' }); });
    } catch (e) { my.alert({ title: e.message }); }
  },
  // 更新用户输入的设备序列号。
  inputSN(e) { this.setData({ sn: e.detail.value }); },
  // 更新下单表单中的联系人姓名。
  inputContactName(e) { this.setData({ contactName: e.detail.value }); },
  // 更新下单表单中的联系人手机号。
  inputContactPhone(e) { this.setData({ contactPhone: e.detail.value }); },
  // 更新下单表单中的详细交付地址。
  inputAddressDetail(e) { this.setData({ addressDetail: e.detail.value }); },
  // 更新下单表单中的订单备注。
  inputRemark(e) { this.setData({ remark: e.detail.value }); },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); },
  // 通过扫码读取设备序列号并检验允许的格式。
  scan() {
    my.scan({ type: 'qr', success: res => {
      const sn = String(res.code || res.qrCode || res.barCode || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(sn)) { my.alert({ title: '请扫描有效的设备 SN 码' }); return; }
      this.setData({ sn });
    }, fail: res => { if (String(res.error) !== '10') my.alert({ title: '扫码未完成', content: '可在真机扫码，或手动输入设备 SN 码。' }); } });
  },
  // 校验下单字段，创建正式订单并发起支付。
  async submit() {
    if (this.data.submitting) return;
    if (!auth.ensureLogin('/subpackages/rental/pages/orderCreate/orderCreate?id=' + this.data.device.id + '&period=' + this.data.period + '&quantity=' + this.data.quantity)) return;
    const submitRequestId = (this.submitRequestId || 0) + 1;
    this.submitRequestId = submitRequestId;
    this.setData({ submitting: true });
    let created = false;
    try {
      const d = this.data;
      if (d.sn.trim() && !/^[A-Za-z0-9_-]{1,64}$/.test(d.sn.trim())) throw new Error('SN码仅支持字母、数字、下划线和短横线');
      if (!d.contactName.trim()) throw new Error('请填写联系人姓名');
      if (!/^1[3-9]\d{9}$/.test(d.contactPhone.trim())) throw new Error('请填写有效手机号');
      if (!d.addressDetail.trim()) throw new Error('请填写收货地址');
      if (!this.createRequestId) this.createRequestId = rental.requestId('CREATE');
      const order = await api.call('createOrder', {
        goodsId: d.device.id, startDate: d.start, period: d.period, quantity: d.quantity, requestId: this.createRequestId, requestedProvider: 'standard',
        sn: d.sn.trim(), contact: { name: d.contactName.trim(), phone: d.contactPhone.trim() },
        address: { province: '', city: '', district: '', detail: d.addressDetail.trim() },
        remark: d.remark.trim()
      });
      if (!this.pageActive || submitRequestId !== this.submitRequestId) return;
      created = true;
      if (!this.paymentRequestId) this.paymentRequestId = rental.requestId('INITIAL');
      const result = await payment.payOrder(order.id, order.billingMode === 'manual_installment' ? { purpose: 'initial', requestId: this.paymentRequestId } : {});
      if (!this.pageActive || submitRequestId !== this.submitRequestId) return;
      if (!result.paid && !result.cancelled) my.showToast({ type: 'none', content: '支付结果确认中，请在订单页刷新' });
    } catch (e) { if (this.pageActive && submitRequestId === this.submitRequestId) my.alert({ title: e.message || '订单提交失败' }); }
    finally {
      if (this.pageActive && submitRequestId === this.submitRequestId) {
        this.setData({ submitting: false });
        if (created) my.redirectTo({ url: '/subpackages/rental/pages/myOrder/myOrder' });
      }
    }
  }
});
