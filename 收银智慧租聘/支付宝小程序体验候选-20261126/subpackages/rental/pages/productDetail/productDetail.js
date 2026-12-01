const rental = require('../../../../utils/rental');
const api = require('../../../../utils/api');
const { availablePeriods } = require('../../../../utils/catalog');
Page({
  data: { device: null, periods: rental.periods, period: 1, quantity: 1, current: 0, autoplay: true, bill: {}, loading: false },
  // 打开详情页并按路由中的商品标识读取云端数据。
  onLoad(query) {
    this.pageActive = true;
    return this.loadRemote(query.id);
  },
  // 从云端读取商品与可选租期，忽略已过时的结果。
  async loadRemote(id) {
    const requestId = (this.loadRequestId || 0) + 1;
    this.loadRequestId = requestId;
    this.setData({ loading: true });
    try {
      const data = await api.call('getGoodsDetail', { goodsId: id });
      if (!this.pageActive || requestId !== this.loadRequestId) return;
      const device = api.normalizeGoods(data.goods);
      const periods = availablePeriods(device);
      this.setData({ device, periods, periodPriceText: device.periodPriceText, depositPrice: device.depositText });
      if (periods.length) await this.recalculate(periods[0], 1);
    } catch (e) { if (this.pageActive && requestId === this.loadRequestId) my.alert({ title: e.message || '商品加载失败', success: () => my.navigateBack() }); }
    finally { if (this.pageActive && requestId === this.loadRequestId) this.setData({ loading: false }); }
  },
  // 标记页面已离开并使当前请求序号失效。
  deactivate() { this.pageActive = false; this.loadRequestId = (this.loadRequestId || 0) + 1; this.quoteRequestId = (this.quoteRequestId || 0) + 1; },
  // 页面隐藏时让进行中的界面更新失效。
  onHide() { this.deactivate(); this.wasPlaying = this.data.autoplay; this.setData({ autoplay: false }); },
  // 页面卸载时使未完成的请求无法再写入界面。
  onUnload() { this.deactivate(); },
  // 恢复轮播设置并允许当前页面继续接收报价。
  onShow() { this.pageActive = true; if (this.wasPlaying !== undefined) this.setData({ autoplay: this.wasPlaying }); },
  // 记录当前商品轮播图的位置。
  slideChange(e) { this.setData({ current: e.detail.current }); },
  // 切换商品轮播图的自动播放状态。
  toggleAutoplay() { this.setData({ autoplay: !this.data.autoplay }); },
  // 打开当前商品图库并定位到用户选择的图片。
  previewImage(e) { my.previewImage({ urls: this.data.device.gallery, current: Number(e.currentTarget.dataset.index) }); },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); },
  // 更新用户选择的期数并请求云端报价。
  selectPeriod(e) { this.recalculate(Number(e.currentTarget.dataset.period), this.data.quantity); },
  // 尝试增加租赁数量并刷新报价。
  increase() { this.recalculate(this.data.period, this.data.quantity + 1); },
  // 尝试减少租赁数量并刷新报价。
  decrease() { this.recalculate(this.data.period, this.data.quantity - 1); },
  // 调用云端报价并仅应用最后一次有效请求的结果。
  async recalculate(period, quantity) {
    const requestId = (this.quoteRequestId || 0) + 1;
    this.quoteRequestId = requestId;
    try {
      const bill = api.normalizeBill(await api.call('quoteRental', { goodsId: this.data.device.id, startDate: rental.today(), period, quantity, requestedProvider: 'standard' }));
      if (this.pageActive === false || requestId !== this.quoteRequestId) return;
      this.setData({ period, quantity, bill, periodPriceText: rental.money(bill.periodPrice) });
    }
    catch (e) { if (this.pageActive && requestId === this.quoteRequestId) my.showToast({ content: e.message }); }
  },
  // 带上商品、期数和数量打开下单页，价格由下单页重新请求。
  rent() {
    // 仅传商品ID及选择项，下单页重新取商品与计算费用。
    my.navigateTo({ url: '/subpackages/rental/pages/orderCreate/orderCreate?id=' + this.data.device.id + '&period=' + this.data.period + '&quantity=' + this.data.quantity });
  },
  // 返回小程序首页。
  goHome() { my.reLaunch({ url: '/pages/index/index' }); }
});
