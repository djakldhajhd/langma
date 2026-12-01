const auth = require('../../utils/auth');
const api = require('../../utils/api');
Page({
  data: { categories: [], active: '', devices: [], categoryName: '', categorySubtitle: '', user: null, loading: false, error: '' },
  // 页面显示时刷新需要恢复或重新读取的状态。
  onShow() {
    this.setData({ user: auth.currentUser() });
    return this.loadCategories();
  },
  // 从点击的分类按钮读取标识并切换列表。
  chooseCategory(e) { this.showCategory(e.currentTarget.dataset.id); },
  // 读取首页分类和首屏商品，忽略已过时的响应。
  async loadCategories() {
    const requestId = (this.categoryRequestId || 0) + 1;
    this.categoryRequestId = requestId;
    this.setData({ loading: true, error: '' });
    try {
        const data = await api.call('getHomeData', { categoryId: this.data.active });
      if (requestId !== this.categoryRequestId) return;
      const categories = Array.isArray(data.categories) ? data.categories : [];
      const category = categories.find(item => item.id === data.active) || categories[0];
      this.setData({ categories, active: category ? category.id : '', categoryName: category ? category.name : '', categorySubtitle: category ? category.subtitle : '', devices: (data.goods || []).map(api.normalizeGoods) });
    } catch (e) {
      if (requestId !== this.categoryRequestId) return;
      this.setData({ error: e.message || '加载失败' }); my.showToast({ content: this.data.error });
    } finally { if (requestId === this.categoryRequestId) this.setData({ loading: false }); }
  },
  // 查询指定分类的商品并在请求仍有效时切换界面。
  async showCategory(id) {
    const requestId = (this.categoryRequestId || 0) + 1;
    this.categoryRequestId = requestId;
    this.setData({ loading: true, error: '' });
    try {
      const category = this.data.categories.find(item => item.id === id);
      if (!category) return;
      const data = await api.call('getGoodsList', { categoryId: category.id });
      if (requestId !== this.categoryRequestId) return;
      this.setData({ active: category.id, categoryName: category.name, categorySubtitle: category.subtitle, devices: (data.list || data.goods || []).map(api.normalizeGoods) });
    } catch (e) {
      if (requestId !== this.categoryRequestId) return;
      this.setData({ error: e.message || '加载失败' }); my.showToast({ content: this.data.error });
    }
    finally { if (requestId === this.categoryRequestId) this.setData({ loading: false }); }
  },
  // 使用商品标识打开对应的商品详情。
  rent(e) { my.navigateTo({ url: '/subpackages/rental/pages/productDetail/productDetail?id=' + e.currentTarget.dataset.id }); },
  // 打开顾客登录页面。
  openLogin() { my.navigateTo({ url: '/subpackages/rental/pages/login/login' }); },
  // 检查登录状态后打开顾客订单。
  openOrders() { my.navigateTo({ url: '/subpackages/rental/pages/myOrder/myOrder' }); },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); }
});
